//! 아웃바운드 전용 릴레이 연결. 로컬 E2EE WebSocket에 불투명 frame만 전달한다.
//! 여러 데몬이 한 릴레이를 같이 쓴다. 방 ID는 E2EE 신원 공개키의 SHA-256이고 연결마다 그 키로 서명한다.
//! 릴레이 URL이나 인증 헤더를 오류 로그에 남기지 않는다.
use std::{net::SocketAddr, sync::Arc, time::Duration};
use futures_util::{SinkExt, StreamExt};
use tokio::{sync::watch, task::{JoinHandle, JoinSet}};
use tokio_tungstenite::{connect_async_with_config, tungstenite::{client::IntoClientRequest, protocol::WebSocketConfig, Message}};
use ed25519_dalek::{Signer, SigningKey};
use sha2::{Digest, Sha256};

pub struct Settings {
    base: String,
    /// 이전 단일 방 릴레이의 공용 비밀. 아직 갱신하지 않은 릴레이에도 붙도록 설정돼 있으면 함께 보낸다.
    token: Option<String>,
    room: String,
    identity: SigningKey,
}

/// `relay/worker.mjs`의 서명 대상과 같아야 한다. E2EE handshake 서명과 접두어로 구분한다.
const SIGNATURE_LABEL: &str = "grove-relay-v1";

fn hex(bytes: &[u8]) -> String { bytes.iter().map(|b| format!("{b:02x}")).collect() }

impl Settings {
    pub fn load(dir: &std::path::Path, identity: &SigningKey) -> Result<Option<Arc<Self>>, std::io::Error> {
        // 파일이 없는 설치는 로컬 모드다. 잘못된 설정은 조용히 무시하지 않는다.
        let bytes = match std::fs::read(dir.join("relay.json")) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Input { url: String, token: Option<String> }
        let input: Input = serde_json::from_slice(&bytes).map_err(|_| std::io::Error::other("relay.json 형식 오류"))?;
        let base = Self::validate_url(&input.url).ok_or_else(|| std::io::Error::other("릴레이 URL은 경로 없는 wss:// 주소여야 합니다(로컬 시험 스택만 ws://127.0.0.1 허용)"))?;
        if input.token.as_ref().is_some_and(|t| t.len() != 64 || !t.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))) {
            return Err(std::io::Error::other("릴레이 인증 비밀은 32-byte hex여야 합니다"));
        }
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            if std::fs::metadata(dir.join("relay.json"))?.permissions().mode() & 0o077 != 0 {
                return Err(std::io::Error::other("relay.json 권한은 0600이어야 합니다"));
            }
        }
        Ok(Some(Arc::new(Self::new(base, input.token, identity.clone()))))
    }

    fn new(base: String, token: Option<String>, identity: SigningKey) -> Self {
        let room = hex(&Sha256::digest(identity.verifying_key().as_bytes()));
        Self { base, token, room, identity }
    }

    /// 경로·시각·일회 nonce에 대한 신원 키 서명. 릴레이는 공개키 해시가 방 ID와 같은지와 서명을 확인한다.
    fn signature(&self, path: &str, time: u64) -> String {
        let nonce = hex(&rand::random::<[u8; 16]>());
        let message = format!("{SIGNATURE_LABEL}\n{path}\n{time}\n{nonce}");
        format!("{}.{time}.{nonce}.{}", hex(self.identity.verifying_key().as_bytes()),
            hex(&self.identity.sign(message.as_bytes()).to_bytes()))
    }

    fn validate_url(value: &str) -> Option<String> {
        let url = reqwest::Url::parse(value).ok()?;
        // 평문 ws://는 같은 기기의 로컬 시험 스택(scripts/relay_stack.py)에만 허용한다.
        let loopback = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        let secure = url.scheme() == "wss" || (url.scheme() == "ws" && loopback);
        if !secure || url.host_str().is_none() || !url.username().is_empty()
            || url.password().is_some() || url.query().is_some() || url.fragment().is_some() || url.path() != "/" {
            return None;
        }
        Some(url.as_str().trim_end_matches('/').to_string())
    }

    pub fn endpoint(&self) -> String { format!("{}/api/e2ee/{}", self.base, self.room) }
}

type Error = Box<dyn std::error::Error + Send + Sync>;
#[derive(Debug, thiserror::Error)]
enum SessionError {
    #[error("heartbeat_timeout")]
    HeartbeatTimeout,
    #[error("invalid_control")]
    InvalidControl,
    #[error("control_closed")]
    ControlClosed,
    #[error("control_replaced")]
    ControlReplaced,
}

/// 릴레이가 새 제어 연결에 자리를 넘긴 이전 연결을 닫을 때 쓰는 close code(`relay/worker.mjs`의 REPLACED).
const REPLACED_CLOSE_CODE: u16 = 4000;
/// 409는 릴레이가 끊긴 이전 제어 연결을 아직 붙잡고 있다는 뜻이다. 간격을 늘리면 그 연결이 풀린 뒤에도
/// 오래 기다리게 되므로 고정된 짧은 간격으로 다시 시도한다.
const CONFLICT_RETRY_SECONDS: u64 = 2;
const MAX_RETRY_SECONDS: u64 = 60;

/// 이번 대기 시간과 다음 실패에 쓸 기본 간격을 정한다.
fn retry_delay(reason: &str, delay: u64) -> (u64, u64) {
    if reason == "control_conflict" { (CONFLICT_RETRY_SECONDS, delay) }
    else { (delay, (delay * 2).min(MAX_RETRY_SECONDS)) }
}

// 원본 오류에는 URL·응답 헤더가 포함될 수 있다. 로그에는 분류와 HTTP 상태만 남긴다.
fn failure_details(error: &Error) -> (&'static str, Option<u16>) {
    if let Some(error) = error.downcast_ref::<SessionError>() {
        return (match error {
            SessionError::HeartbeatTimeout => "heartbeat_timeout",
            SessionError::InvalidControl => "invalid_control",
            SessionError::ControlClosed => "control_closed",
            SessionError::ControlReplaced => "control_replaced",
        }, None);
    }
    if error.is::<tokio::time::error::Elapsed>() { return ("timeout", None); }
    if let Some(error) = error.downcast_ref::<tokio_tungstenite::tungstenite::Error>() {
        use tokio_tungstenite::tungstenite::Error;
        return match error {
            Error::Http(response) => (match response.status().as_u16() {
                401 | 403 => "authentication_rejected",
                409 => "control_conflict",
                429 => "rate_limited",
                _ => "http_rejected",
            }, Some(response.status().as_u16())),
            Error::Io(_) => ("network", None),
            Error::Tls(_) => ("tls", None),
            Error::ConnectionClosed | Error::AlreadyClosed => ("connection_closed", None),
            _ => ("websocket", None),
        };
    }
    ("transport", None)
}

async fn connect(settings: &Settings, path: &str) -> Result<tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>, Error> {
    let path = format!("/relay/{}/{}", settings.room, path);
    let mut request = format!("{}{path}", settings.base).into_client_request()?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs();
    request.headers_mut().insert("Grove-Relay-Auth", settings.signature(&path, now).parse()?);
    if let Some(token) = &settings.token {
        request.headers_mut().insert("Authorization", format!("Bearer {token}").parse()?);
    }
    let config = WebSocketConfig::default().max_message_size(Some(crate::e2ee::MAX_FRAME))
        .max_frame_size(Some(crate::e2ee::MAX_FRAME));
    Ok(tokio::time::timeout(Duration::from_secs(10), connect_async_with_config(request, Some(config), true)).await??.0)
}

async fn bridge(settings: Arc<Settings>, addr: SocketAddr, id: String) -> Result<(), Error> {
    let config = WebSocketConfig::default().max_message_size(Some(crate::e2ee::MAX_FRAME))
        .max_frame_size(Some(crate::e2ee::MAX_FRAME));
    let (mut local, _) = tokio::time::timeout(Duration::from_secs(10),
        connect_async_with_config(format!("ws://{addr}/api/e2ee"), Some(config), true)).await??;
    let mut remote = connect(&settings, &format!("data/{id}")).await?;
    let result = relay_frames(&mut local, &mut remote).await;
    // 한쪽이 끝나도 다른 쪽을 그냥 drop하지 않는다. close frame을 보내야 직전에 보낸 응답 끝 frame이
    // 릴레이에 먼저 도착한다. drop하면 TCP가 끊겨 릴레이가 응답 끝 전에 브라우저 연결을 1008로 닫는다.
    let close = Duration::from_secs(5);
    // 상대의 close까지 읽어 낸 뒤 끊는다. 읽지 않은 frame이 남은 채 끊으면 TCP RST로 직전 frame이 버려질 수 있다.
    let _ = tokio::time::timeout(close, async {
        let _ = remote.close(None).await;
        while let Some(Ok(_)) = remote.next().await {}
    }).await;
    let _ = tokio::time::timeout(close, async {
        let _ = local.close(None).await;
        while let Some(Ok(_)) = local.next().await {}
    }).await;
    result
}

async fn relay_frames<L, R>(local: &mut L, remote: &mut R) -> Result<(), Error>
where
    L: StreamExt<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + SinkExt<Message, Error = tokio_tungstenite::tungstenite::Error> + Unpin,
    R: StreamExt<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + SinkExt<Message, Error = tokio_tungstenite::tungstenite::Error> + Unpin,
{
    loop {
        tokio::select! {
            message = remote.next() => {
                let Some(message) = message else { break; };
                match message? {
                    Message::Text(t) => tokio::time::timeout(Duration::from_secs(30), local.send(Message::Text(t))).await??,
                    Message::Binary(b) => tokio::time::timeout(Duration::from_secs(30), local.send(Message::Binary(b))).await??,
                    Message::Close(_) => break,
                    _ => {},
                }
            }
            message = local.next() => {
                let Some(message) = message else { break; };
                match message? {
                    Message::Text(t) => tokio::time::timeout(Duration::from_secs(30), remote.send(Message::Text(t))).await??,
                    Message::Binary(b) => tokio::time::timeout(Duration::from_secs(30), remote.send(Message::Binary(b))).await??,
                    Message::Close(_) => break,
                    _ => {},
                }
            }
        }
    }
    Ok(())
}

async fn session(settings: Arc<Settings>, addr: SocketAddr) -> Result<(), Error> {
    let mut control = connect(&settings, "control").await?;
    let mut children = JoinSet::new();
    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    let mut alive = true;
    loop {
        tokio::select! {
            _ = heartbeat.tick() => {
                if !alive { return Err(SessionError::HeartbeatTimeout.into()); }
                alive = false;
                tokio::time::timeout(Duration::from_secs(10), control.send(Message::Text("ping".into()))).await??;
            }
            message = control.next() => {
                let Some(message) = message else { return Err(SessionError::ControlClosed.into()); };
                match message? {
                    Message::Text(text) if text == "pong" => alive = true,
                    Message::Text(text) => {
                        if text.len() > 256 { return Err(SessionError::InvalidControl.into()); }
                        #[derive(serde::Deserialize)]
                        #[serde(deny_unknown_fields)]
                        struct Open { r#type: String, id: String }
                        let open: Open = serde_json::from_str(&text).map_err(|_| SessionError::InvalidControl)?;
                        let id = uuid::Uuid::parse_str(&open.id).map_err(|_| SessionError::InvalidControl)?;
                        if open.r#type != "open" || id.get_version_num() != 4 || id.to_string() != open.id {
                            return Err(SessionError::InvalidControl.into());
                        }
                        if children.len() < 64 {
                            let settings = settings.clone();
                            children.spawn(async move {
                                if let Err(error) = bridge(settings, addr, open.id).await {
                                    let (reason, http_status) = failure_details(&error);
                                    tracing::warn!(reason, http_status, "릴레이 데이터 연결에 실패했습니다");
                                }
                            });
                        }
                    }
                    // 다른 연결이 이 방을 이어받았다. 같은 데이터 디렉터리의 다른 인스턴스와 번갈아 빼앗지 않도록
                    // 일반 실패처럼 간격을 늘려 다시 시도한다.
                    Message::Close(Some(frame)) if u16::from(frame.code) == REPLACED_CLOSE_CODE => {
                        return Err(SessionError::ControlReplaced.into());
                    }
                    Message::Close(_) => break,
                    Message::Ping(_) | Message::Pong(_) => {},
                    _ => return Err(SessionError::InvalidControl.into()),
                }
            }
            _ = children.join_next(), if !children.is_empty() => {},
        }
    }
    // JoinSet drop은 모든 연결을 종료한다. 제어 연결이 끊기면 기존 data 연결도 재사용하지 않는다.
    Ok(())
}

pub fn spawn(settings: Arc<Settings>, addr: SocketAddr, mut shutdown: watch::Receiver<bool>) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut delay = 1;
        while !*shutdown.borrow() {
            let began = std::time::Instant::now();
            let result = tokio::select! {
                _ = shutdown.wait_for(|v| *v) => break,
                result = session(settings.clone(), addr) => result,
            };
            if *shutdown.borrow() { break; }
            if began.elapsed() > Duration::from_secs(60) { delay = 1; }
            let (reason, http_status) = result.as_ref().err().map(failure_details).unwrap_or(("control_closed", None));
            let (wait, next) = retry_delay(reason, delay);
            tracing::warn!(reason, http_status, retry_after_seconds = wait, "릴레이 연결이 종료됐습니다. 다시 연결합니다");
            tokio::select! {
                _ = shutdown.wait_for(|v| *v) => break,
                _ = tokio::time::sleep(Duration::from_secs(wait)) => {},
            }
            delay = next;
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // 실제 relay fixture(Node·Miniflare)는 시작 비용이 커서 전체 병렬 시험 부하에서 15초를 넘길 수 있다.
    // fixture끼리는 순서대로 띄우고, 준비 신호(첫 stdout 줄)를 기다리는 실패 한도만 넉넉히 둔다.
    static RELAY_FIXTURE: std::sync::LazyLock<tokio::sync::Mutex<()>> = std::sync::LazyLock::new(|| tokio::sync::Mutex::new(()));
    const FIXTURE_READY: Duration = Duration::from_secs(60);

    /// 격리된 Miniflare 릴레이를 띄우고 ws:// 주소를 돌려준다. stdin을 닫으면 종료한다.
    async fn relay_fixture() -> (tokio::process::Child, String) {
        use tokio::io::{AsyncBufReadExt, BufReader};
        let mut fixture = tokio::process::Command::new("node").arg("relay/fixture.mjs")
            .stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::inherit()).kill_on_drop(true).spawn().unwrap();
        let mut lines = BufReader::new(fixture.stdout.take().unwrap()).lines();
        let url = tokio::time::timeout(FIXTURE_READY, lines.next_line()).await.unwrap().unwrap().unwrap();
        (fixture, url.trim_end_matches('/').replace("http:", "ws:"))
    }
    #[test]
    fn relay_failures_report_only_classification_and_http_status() {
        use tokio_tungstenite::tungstenite::{Error as WsError, http::Response};
        for (status, expected) in [(401, "authentication_rejected"), (403, "authentication_rejected"),
            (409, "control_conflict"), (429, "rate_limited"), (503, "http_rejected")] {
            let error: Error = WsError::Http(Box::new(Response::builder().status(status).body(None).unwrap())).into();
            assert_eq!(failure_details(&error), (expected, Some(status)));
        }
        let error: Error = SessionError::HeartbeatTimeout.into();
        assert_eq!(failure_details(&error), ("heartbeat_timeout", None));
        let error: Error = SessionError::InvalidControl.into();
        assert_eq!(failure_details(&error), ("invalid_control", None));
        let error: Error = SessionError::ControlReplaced.into();
        assert_eq!(failure_details(&error), ("control_replaced", None));
    }

    #[test]
    fn conflicts_retry_quickly_without_growing_the_backoff() {
        // 네트워크 단절 뒤 이전 연결이 남아 409가 이어져도 대기 간격이 커지지 않는다.
        let mut delay = 1;
        let mut waits = Vec::new();
        for reason in ["network", "control_conflict", "control_conflict", "control_conflict", "control_conflict", "network"] {
            let (wait, next) = retry_delay(reason, delay);
            waits.push(wait);
            delay = next;
        }
        assert_eq!(waits, [1, 2, 2, 2, 2, 2]);
        // 그 밖의 실패와 다른 인스턴스의 교체는 기존처럼 간격을 늘리되 상한을 지킨다.
        let mut delay = 1;
        for _ in 0..10 { delay = retry_delay("control_replaced", delay).1; }
        assert_eq!(delay, MAX_RETRY_SECONDS);
    }

    /// 네트워크가 끊겨도 릴레이에는 이전 제어 연결이 OPEN으로 남을 수 있다.
    /// 재접속한 데몬은 그 연결의 lease 만료를 기다리지 않고 즉시 자리를 이어받아 브라우저 요청을 받아야 한다.
    #[tokio::test]
    async fn reconnect_replaces_a_stale_control_without_waiting_for_its_lease() {
        let _fixture = RELAY_FIXTURE.lock().await;
        let dir = tempfile::tempdir().unwrap();
        let cfg = crate::config::Config::from_env(Some(dir.path().into()), Some("127.0.0.1:0".parse().unwrap())).unwrap();
        let server = crate::server::start(cfg, Arc::new(crate::util::SystemClock)).await.unwrap();
        // 이전 단일 방 secret 없이 띄운다. 데몬 연결은 신원 키 서명으로만 열린다.
        let (mut fixture, base) = relay_fixture().await;
        let settings = Arc::new(Settings::new(base.clone(), None, server.app.e2ee.signing_key_for_test()));
        let room = settings.room.clone();
        // heartbeat·close 없이 남은 이전 제어 연결. lease(70초)가 아직 남아 있다.
        let mut stale = connect(&settings, "control").await.unwrap();
        let (_stop, stop_rx) = watch::channel(false);
        let relay = spawn(settings, server.addr, stop_rx);
        let closed = tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                match stale.next().await {
                    Some(Ok(Message::Close(frame))) => return frame.map(|f| u16::from(f.code)),
                    Some(Ok(_)) => continue,
                    _ => return None,
                }
            }
        }).await.expect("이전 제어 연결은 lease 만료 전에 교체돼야 한다");
        assert_eq!(closed, Some(REPLACED_CLOSE_CODE));
        let mut request = format!("{base}/api/e2ee/{room}").into_client_request().unwrap();
        request.headers_mut().insert("Origin", crate::e2ee::PAGES_ORIGIN.parse().unwrap());
        // 교체 직후 새 제어 연결이 열리는 순간까지만 기다린다. lease 만료(70초)보다 훨씬 짧다.
        let connected = tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                match tokio_tungstenite::connect_async(request.clone()).await {
                    Ok((socket, _)) => return socket,
                    Err(tokio_tungstenite::tungstenite::Error::Http(r)) if r.status() == 503 => {
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                    Err(e) => panic!("릴레이 접속 실패: {e}"),
                }
            }
        }).await.expect("브라우저 접속이 이전 제어 연결 때문에 막히면 안 된다");
        drop(connected);
        relay.abort();
        server.stop().await;
        drop(fixture.stdin.take());
        let _ = tokio::time::timeout(Duration::from_secs(10), fixture.wait()).await;
    }

    #[test]
    fn rejects_unsafe_relay_addresses() {
        for url in ["ws://example.com", "ws://10.0.0.1:8787", "wss://user:secret@example.com", "wss://example.com/path", "wss://example.com?token=x", "wss://example.com#x"] {
            assert!(Settings::validate_url(url).is_none());
        }
        assert_eq!(Settings::validate_url("wss://relay.example.com").unwrap(), "wss://relay.example.com");
        assert_eq!(Settings::validate_url("ws://127.0.0.1:8787").unwrap(), "ws://127.0.0.1:8787");
    }
    #[test]
    fn absent_is_local_but_invalid_config_is_fatal() {
        let dir = tempfile::tempdir().unwrap();
        let identity = SigningKey::from_bytes(&[1; 32]);
        assert!(Settings::load(dir.path(), &identity).unwrap().is_none());
        let write = |body: &str| {
            std::fs::write(dir.path().join("relay.json"), body).unwrap();
            #[cfg(unix)] {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(dir.path().join("relay.json"), std::fs::Permissions::from_mode(0o600)).unwrap();
            }
        };
        write("{}");
        assert!(Settings::load(dir.path(), &identity).is_err());
        write(r#"{"url":"wss://relay.example.com","token":"short"}"#);
        assert!(Settings::load(dir.path(), &identity).is_err());
        // 공용 릴레이는 주소만 있으면 된다. 이전 설치의 token은 그대로 읽어 갱신 전 릴레이에도 보낸다.
        write(r#"{"url":"wss://relay.example.com"}"#);
        assert!(Settings::load(dir.path(), &identity).unwrap().unwrap().token.is_none());
        write(&format!(r#"{{"url":"wss://relay.example.com","token":"{}"}}"#, "a".repeat(64)));
        assert_eq!(Settings::load(dir.path(), &identity).unwrap().unwrap().token.as_deref(), Some("a".repeat(64).as_str()));
    }

    #[test]
    fn signature_binds_room_key_path_and_time() {
        use ed25519_dalek::{Signature, VerifyingKey};
        let settings = Settings::new("wss://relay.example.com".into(), None, SigningKey::from_bytes(&[2; 32]));
        let path = format!("/relay/{}/control", settings.room);
        let value = settings.signature(&path, 1_800_000_000);
        let parts: Vec<&str> = value.split('.').collect();
        assert_eq!(parts.len(), 4);
        let key: [u8; 32] = (0..32).map(|i| u8::from_str_radix(&parts[0][i * 2..i * 2 + 2], 16).unwrap()).collect::<Vec<_>>().try_into().unwrap();
        assert_eq!(hex(&Sha256::digest(key)), settings.room);
        assert_eq!(parts[1], "1800000000");
        assert_eq!(parts[2].len(), 32);
        let signature: Vec<u8> = (0..64).map(|i| u8::from_str_radix(&parts[3][i * 2..i * 2 + 2], 16).unwrap()).collect();
        let signature = Signature::from_slice(&signature).unwrap();
        let verifying = VerifyingKey::from_bytes(&key).unwrap();
        let message = |path: &str| format!("grove-relay-v1\n{path}\n1800000000\n{}", parts[2]);
        verifying.verify_strict(message(&path).as_bytes(), &signature).unwrap();
        // 다른 경로(데이터 연결)에는 같은 서명을 쓸 수 없다.
        assert!(verifying.verify_strict(message(&format!("/relay/{}/data/x", settings.room)).as_bytes(), &signature).is_err());
        // nonce는 매번 새로 만든다.
        assert_ne!(settings.signature(&path, 1_800_000_000).split('.').nth(2), Some(parts[2]));
    }

    #[tokio::test]
    async fn real_relay_preserves_e2ee_authentication_and_shutdown() {
        let _fixture = RELAY_FIXTURE.lock().await;
        use base64::{Engine, engine::general_purpose::STANDARD as B64};
        use curve25519_dalek::montgomery::MontgomeryPoint;
        use ed25519_dalek::{Signature, VerifyingKey};
        use serde_json::{json, Value};
        let dir = tempfile::tempdir().unwrap();
        let cfg = crate::config::Config::from_env(Some(dir.path().into()), Some("127.0.0.1:0".parse().unwrap())).unwrap();
        let server = crate::server::start(cfg, Arc::new(crate::util::SystemClock)).await.unwrap();
        let identity = server.app.e2ee.identity_for_test();
        // 이전 단일 방 secret 없이 띄운다. 데몬 연결은 신원 키 서명으로만 열린다.
        let (mut fixture, base) = relay_fixture().await;
        let settings = Arc::new(Settings::new(base.clone(), None, server.app.e2ee.signing_key_for_test()));
        let room = settings.room.clone();
        // 실제 제어 연결의 완료를 기다리고 임의 sleep·접속 재시도는 쓰지 않는다.
        let mut control = connect(&settings, "control").await.unwrap();
        let task = tokio::spawn(async move {
            loop {
                let text = control.next().await.unwrap().unwrap();
                if let Message::Text(text) = text {
                    let open: Value = serde_json::from_str(&text).unwrap();
                    return bridge(settings, server.addr, open["id"].as_str().unwrap().into()).await;
                }
            }
        });
        let mut request = format!("{base}/api/e2ee/{room}").into_client_request().unwrap();
        request.headers_mut().insert("Origin", crate::e2ee::PAGES_ORIGIN.parse().unwrap());
        let (mut socket, _) = tokio_tungstenite::connect_async(request).await.unwrap();
        let secret: [u8; 32] = rand::random();
        let public = MontgomeryPoint::mul_base_clamped(secret).to_bytes();
        socket.send(Message::Text(json!({ "version": 1, "key": B64.encode(public) }).to_string().into())).await.unwrap();
        let hello = tokio::time::timeout(Duration::from_secs(10), socket.next()).await.unwrap().unwrap().unwrap();
        let hello: Value = serde_json::from_str(hello.to_text().unwrap()).unwrap();
        let peer: [u8; 32] = B64.decode(hello["key"].as_str().unwrap()).unwrap().try_into().unwrap();
        let transcript = crate::e2ee::transcript(&public, &peer, &identity);
        VerifyingKey::from_bytes(&identity).unwrap().verify_strict(&transcript,
            &Signature::from_slice(&B64.decode(hello["signature"].as_str().unwrap()).unwrap()).unwrap()).unwrap();
        let shared = MontgomeryPoint(peer).mul_clamped(secret).to_bytes();
        let (mut tx, mut rx) = crate::e2ee::keys(&shared, &transcript);
        let op = json!({ "kind": "http", "method": "GET", "path": "/api/v1/projects", "headers": [], "body": "" });
        socket.send(Message::Binary(tx.seal(op.to_string().as_bytes()).unwrap().into())).await.unwrap();
        let response = tokio::time::timeout(Duration::from_secs(10), socket.next()).await.unwrap().unwrap().unwrap();
        assert!(response.is_binary(), "API 본문은 릴레이에 평문으로 전달하면 안 된다");
        let headers: Value = serde_json::from_slice(&rx.open(&response.into_data()).unwrap()).unwrap();
        assert_eq!(headers["status"], 401, "릴레이 접속 자체는 API 권한을 주지 않는다");
        socket.close(None).await.unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(5), task).await.unwrap();
        server.stop().await;
        drop(fixture.stdin.take());
        assert!(tokio::time::timeout(Duration::from_secs(10), fixture.wait()).await.unwrap().unwrap().success());
    }

    /// 데몬이 응답 끝 frame을 보낸 직후 연결을 닫아도 릴레이는 끝 frame을 먼저 브라우저에 전달해야 한다.
    /// bridge가 릴레이 쪽 연결을 close 없이 drop하면 일부 요청이 끝 frame 없이 1008로 끊겼다.
    #[tokio::test]
    async fn real_relay_delivers_response_end_before_close() {
        let _fixture = RELAY_FIXTURE.lock().await;
        use base64::{Engine, engine::general_purpose::STANDARD as B64};
        use curve25519_dalek::montgomery::MontgomeryPoint;
        use serde_json::{json, Value};
        let dir = tempfile::tempdir().unwrap();
        let cfg = crate::config::Config::from_env(Some(dir.path().into()), Some("127.0.0.1:0".parse().unwrap())).unwrap();
        let server = crate::server::start(cfg, Arc::new(crate::util::SystemClock)).await.unwrap();
        let identity = server.app.e2ee.identity_for_test();
        // 이전 단일 방 secret 없이 띄운다. 데몬 연결은 신원 키 서명으로만 열린다.
        let (mut fixture, base) = relay_fixture().await;
        let settings = Arc::new(Settings::new(base.clone(), None, server.app.e2ee.signing_key_for_test()));
        let room = settings.room.clone();
        // 실서비스와 같은 제어 연결 처리(session)로 요청마다 bridge를 연다.
        let (_stop, stop_rx) = watch::channel(false);
        let relay = spawn(settings, server.addr, stop_rx);
        let mut failures = Vec::new();
        for attempt in 0..30 {
            let mut request = format!("{base}/api/e2ee/{room}").into_client_request().unwrap();
            request.headers_mut().insert("Origin", crate::e2ee::PAGES_ORIGIN.parse().unwrap());
            // 제어 연결이 붙기 전이면 릴레이가 503을 준다. 시험 시작의 그 상태만 다시 시도한다.
            let mut socket = loop {
                match tokio_tungstenite::connect_async(request.clone()).await {
                    Ok((socket, _)) => break socket,
                    Err(tokio_tungstenite::tungstenite::Error::Http(r)) if r.status() == 503 && attempt == 0 => {
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                    Err(e) => panic!("릴레이 접속 실패: {e}"),
                }
            };
            let secret: [u8; 32] = rand::random();
            let public = MontgomeryPoint::mul_base_clamped(secret).to_bytes();
            socket.send(Message::Text(json!({ "version": 1, "key": B64.encode(public) }).to_string().into())).await.unwrap();
            let hello = tokio::time::timeout(Duration::from_secs(10), socket.next()).await.unwrap().unwrap().unwrap();
            let hello: Value = serde_json::from_str(hello.to_text().unwrap()).unwrap();
            let peer: [u8; 32] = B64.decode(hello["key"].as_str().unwrap()).unwrap().try_into().unwrap();
            let transcript = crate::e2ee::transcript(&public, &peer, &identity);
            let shared = MontgomeryPoint(peer).mul_clamped(secret).to_bytes();
            let (mut tx, mut rx) = crate::e2ee::keys(&shared, &transcript);
            let op = json!({ "kind": "http", "method": "GET", "path": "/api/v1/health", "headers": [], "body": "" });
            socket.send(Message::Binary(tx.seal(op.to_string().as_bytes()).unwrap().into())).await.unwrap();
            let mut finished = false;
            let mut frames = 0;
            while let Ok(Some(Ok(message))) = tokio::time::timeout(Duration::from_secs(10), socket.next()).await {
                let Message::Binary(bytes) = message else { break };
                let plain = rx.open(&bytes).unwrap();
                frames += 1;
                if frames == 1 { continue; }
                if plain == [2] { finished = true; break; }
                socket.send(Message::Binary(tx.seal(&[1]).unwrap().into())).await.unwrap();
            }
            if !finished { failures.push(attempt); }
            let _ = socket.close(None).await;
        }
        relay.abort();
        server.stop().await;
        drop(fixture.stdin.take());
        let _ = tokio::time::timeout(Duration::from_secs(10), fixture.wait()).await;
        assert!(failures.is_empty(), "응답 끝 frame 없이 끊긴 요청: {failures:?}");
    }
}
