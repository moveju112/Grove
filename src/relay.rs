//! 아웃바운드 전용 릴레이 연결. 로컬 E2EE WebSocket에 불투명 frame만 전달한다.
//! 여러 데몬이 한 릴레이를 같이 쓴다. 방 ID는 E2EE 신원 공개키의 SHA-256이고 연결마다 그 키로 서명한다.
//! 릴레이 URL이나 인증 헤더를 오류 로그에 남기지 않는다.
use std::{io, net::SocketAddr, sync::Arc, time::{Duration, Instant}};
use futures_util::{SinkExt, StreamExt};
use tokio::{sync::watch, task::{JoinHandle, JoinSet}};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async_with_config, tungstenite::{
    Error as WsError, Message, client::IntoClientRequest, error::ProtocolError, protocol::WebSocketConfig,
}};
use ed25519_dalek::{Signer, SigningKey};
use sha2::{Digest, Sha256};

pub struct Settings {
    base: String,
    room: String,
    identity: SigningKey,
}

/// 설치본 데몬이 함께 쓰는 공용 릴레이(`relay/wrangler.jsonc`의 custom domain). 웹의 `PUBLIC_RELAY`와 같아야 한다.
pub const PUBLIC_RELAY: &str = "wss://relay.choondoggy.com";

/// `relay/worker.mjs`의 서명 대상과 같아야 한다. E2EE handshake 서명과 접두어로 구분한다.
const SIGNATURE_LABEL: &str = "grove-relay-v1";

fn hex(bytes: &[u8]) -> String { bytes.iter().map(|b| format!("{b:02x}")).collect() }

impl Settings {
    /// `managed`는 설치본(`update::managed_install`)인지다. 설치본은 relay.json이 없어도 공용 릴레이에 붙고,
    /// 시험·개발 서버는 파일이 없으면 로컬 모드다. 예전 설치가 남긴 자체 릴레이 주소와 token은 쓰지 않고
    /// 공용 릴레이로 옮긴다. 같은 기기의 로컬 시험 스택 주소만 그대로 쓴다.
    pub fn load(dir: &std::path::Path, identity: &SigningKey, managed: bool) -> Result<Option<Arc<Self>>, std::io::Error> {
        let base = match std::fs::read(dir.join("relay.json")) {
            Ok(bytes) => {
                #[derive(serde::Deserialize)]
                #[serde(deny_unknown_fields)]
                #[allow(dead_code)]
                struct Input { url: String, #[serde(default)] token: Option<serde::de::IgnoredAny> }
                let input: Input = serde_json::from_slice(&bytes).map_err(|_| std::io::Error::other("relay.json 형식 오류"))?;
                Self::test_stack_url(&input.url).unwrap_or_else(|| PUBLIC_RELAY.into())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && managed => PUBLIC_RELAY.into(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        Ok(Some(Arc::new(Self::new(base, identity.clone()))))
    }

    fn new(base: String, identity: SigningKey) -> Self {
        let room = hex(&Sha256::digest(identity.verifying_key().as_bytes()));
        Self { base, room, identity }
    }

    /// 경로·시각·일회 nonce에 대한 신원 키 서명. 릴레이는 공개키 해시가 방 ID와 같은지와 서명을 확인한다.
    fn signature(&self, path: &str, time: u64) -> String {
        let nonce = hex(&rand::random::<[u8; 16]>());
        let message = format!("{SIGNATURE_LABEL}\n{path}\n{time}\n{nonce}");
        format!("{}.{time}.{nonce}.{}", hex(self.identity.verifying_key().as_bytes()),
            hex(&self.identity.sign(message.as_bytes()).to_bytes()))
    }

    /// 같은 기기의 로컬 시험 스택(scripts/relay_stack.py) 주소만 받는다. 그 밖의 주소는 공용 릴레이로 대체된다.
    fn test_stack_url(value: &str) -> Option<String> {
        let url = reqwest::Url::parse(value).ok()?;
        let loopback = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        if !loopback || !matches!(url.scheme(), "ws" | "wss") || !url.username().is_empty()
            || url.password().is_some() || url.query().is_some() || url.fragment().is_some() || url.path() != "/" {
            return None;
        }
        Some(url.as_str().trim_end_matches('/').to_string())
    }

    pub fn endpoint(&self) -> String { format!("{}/api/e2ee/{}", self.base, self.room) }
}

type Error = Box<dyn std::error::Error + Send + Sync>;
type Socket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Stage {
    ControlConnect,
    ControlRead,
    ControlHeartbeat,
    LocalConnect,
    DataConnect,
    LocalRead,
    DataRead,
    LocalWrite,
    DataWrite,
}

// URL, 헤더, close reason, 프레임 대신 고정 분류와 코드만 로그에 전달한다.
#[derive(Debug)]
struct Diagnostic {
    stage: Stage,
    reason: &'static str,
    http_status: Option<u16>,
    close_code: Option<u16>,
    io_kind: Option<io::ErrorKind>,
    os_error: Option<i32>,
}

impl Diagnostic {
    fn new(stage: Stage, reason: &'static str) -> Self {
        Self { stage, reason, http_status: None, close_code: None, io_kind: None, os_error: None }
    }

    fn from_error(stage: Stage, error: &(dyn std::error::Error + 'static)) -> Self {
        if error.is::<tokio::time::error::Elapsed>() { return Self::new(stage, "timeout"); }
        let Some(error) = error.downcast_ref::<WsError>() else { return Self::new(stage, "transport"); };
        match error {
            WsError::Http(response) => {
                let status = response.status().as_u16();
                let reason = match (stage, status) {
                    (_, 401 | 403) => "authentication_rejected",
                    (Stage::ControlConnect, 409) => "control_conflict",
                    (Stage::DataConnect, 409) => "data_conflict",
                    (_, 429) => "rate_limited",
                    _ => "http_rejected",
                };
                Self { http_status: Some(status), ..Self::new(stage, reason) }
            }
            WsError::Io(error) => Self {
                io_kind: Some(error.kind()),
                os_error: error.raw_os_error(),
                ..Self::new(stage, "network")
            },
            WsError::Tls(_) => Self::new(stage, "tls"),
            WsError::ConnectionClosed | WsError::AlreadyClosed => Self::new(stage, "connection_closed"),
            WsError::Protocol(ProtocolError::ResetWithoutClosingHandshake) => Self::new(stage, "reset_without_close"),
            WsError::Protocol(_) => Self::new(stage, "websocket_protocol"),
            WsError::Capacity(_) => Self::new(stage, "websocket_capacity"),
            WsError::Utf8(_) => Self::new(stage, "websocket_utf8"),
            _ => Self::new(stage, "websocket"),
        }
    }

    fn closed(stage: Stage, close_code: Option<u16>) -> Self {
        let reason = match (stage, close_code) {
            (Stage::ControlRead, Some(REPLACED_CLOSE_CODE)) => "control_replaced",
            (Stage::ControlRead, _) => "control_closed",
            // 워커는 브라우저의 정상 종료 때도 상대 데이터 소켓을 1008로 닫는다.
            (Stage::DataRead, Some(1008)) => "relay_disconnected",
            (_, None | Some(1000 | 1001)) => "connection_closed",
            _ => "abnormal_close",
        };
        Self { close_code, ..Self::new(stage, reason) }
    }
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

async fn connect(settings: &Settings, path: &str) -> Result<Socket, Error> {
    let path = format!("/relay/{}/{}", settings.room, path);
    let mut request = format!("{}{path}", settings.base).into_client_request()?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs();
    request.headers_mut().insert("Grove-Relay-Auth", settings.signature(&path, now).parse()?);
    // 릴레이에서 받는 것은 제어 신호와 브라우저가 보낸 frame이다. 인증 전에 받아 두는 크기를 데몬 입구와 같게 둔다.
    let config = WebSocketConfig::default().max_message_size(Some(crate::e2ee::MAX_REQUEST_FRAME))
        .max_frame_size(Some(crate::e2ee::MAX_REQUEST_FRAME));
    Ok(tokio::time::timeout(Duration::from_secs(10), connect_async_with_config(request, Some(config), true)).await??.0)
}

async fn bridge(settings: Arc<Settings>, addr: SocketAddr, id: String) -> Result<(), Diagnostic> {
    let began = Instant::now();
    let config = WebSocketConfig::default().max_message_size(Some(crate::e2ee::MAX_FRAME))
        .max_frame_size(Some(crate::e2ee::MAX_FRAME));
    let (mut local, _) = tokio::time::timeout(Duration::from_secs(10),
        connect_async_with_config(format!("ws://{addr}/api/e2ee"), Some(config), true)).await
        .map_err(|error| Diagnostic::from_error(Stage::LocalConnect, &error))?
        .map_err(|error| Diagnostic::from_error(Stage::LocalConnect, &error))?;
    let local_connected = Instant::now();
    let mut remote = connect(&settings, &format!("data/{id}")).await
        .map_err(|error| Diagnostic::from_error(Stage::DataConnect, error.as_ref()))?;
    let data_connected = Instant::now();
    let result = relay_frames(&mut local, &mut remote).await;
    let ended = Instant::now();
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
    let end = result?;
    if end.reason == "abnormal_close" { return Err(end); }
    tracing::info!(stage = ?end.stage, reason = end.reason, close_code = end.close_code,
        local_connect_ms = local_connected.duration_since(began).as_millis() as u64,
        data_connect_ms = data_connected.duration_since(local_connected).as_millis() as u64,
        uptime_ms = ended.duration_since(data_connected).as_millis() as u64, "릴레이 데이터 연결이 종료됐습니다");
    Ok(())
}

async fn send(socket: &mut Socket, message: Message, timeout: Duration, stage: Stage) -> Result<(), Diagnostic> {
    tokio::time::timeout(timeout, socket.send(message)).await
        .map_err(|error| Diagnostic::from_error(stage, &error))?
        .map_err(|error| Diagnostic::from_error(stage, &error))
}

async fn relay_frames(local: &mut Socket, remote: &mut Socket) -> Result<Diagnostic, Diagnostic> {
    let write_timeout = Duration::from_secs(30);
    loop {
        let (read, write, message, target) = tokio::select! {
            message = remote.next() => (Stage::DataRead, Stage::LocalWrite, message, &mut *local),
            message = local.next() => (Stage::LocalRead, Stage::DataWrite, message, &mut *remote),
        };
        let Some(message) = message else { return Ok(Diagnostic::new(read, "end_of_stream")); };
        match message.map_err(|error| Diagnostic::from_error(read, &error))? {
            frame @ (Message::Text(_) | Message::Binary(_)) => {
                send(target, frame, write_timeout, write).await?;
            }
            Message::Close(frame) => return Ok(Diagnostic::closed(read, frame.map(|frame| u16::from(frame.code)))),
            _ => {},
        }
    }
}

async fn session(settings: Arc<Settings>, addr: SocketAddr, mut control: Socket) -> Result<Diagnostic, Diagnostic> {
    let mut children = JoinSet::new();
    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    let mut alive = true;
    let invalid_control = || Diagnostic::new(Stage::ControlRead, "invalid_control");
    loop {
        tokio::select! {
            _ = heartbeat.tick() => {
                if !alive { return Err(Diagnostic::new(Stage::ControlHeartbeat, "heartbeat_timeout")); }
                alive = false;
                send(&mut control, Message::Text("ping".into()), Duration::from_secs(10), Stage::ControlHeartbeat).await?;
            }
            message = control.next() => {
                let Some(message) = message else { return Ok(Diagnostic::new(Stage::ControlRead, "end_of_stream")); };
                match message.map_err(|error| Diagnostic::from_error(Stage::ControlRead, &error))? {
                    Message::Text(text) if text == "pong" => alive = true,
                    Message::Text(text) => {
                        if text.len() > 256 { return Err(invalid_control()); }
                        #[derive(serde::Deserialize)]
                        #[serde(deny_unknown_fields)]
                        struct Open { r#type: String, id: String }
                        let open: Open = serde_json::from_str(&text).map_err(|_| invalid_control())?;
                        let id = uuid::Uuid::parse_str(&open.id).map_err(|_| invalid_control())?;
                        if open.r#type != "open" || id.get_version_num() != 4 || id.to_string() != open.id {
                            return Err(invalid_control());
                        }
                        if children.len() < 64 {
                            let settings = settings.clone();
                            children.spawn(async move {
                                let began = Instant::now();
                                if let Err(failure) = bridge(settings, addr, open.id).await {
                                    tracing::warn!(stage = ?failure.stage, reason = failure.reason, http_status = failure.http_status,
                                        close_code = failure.close_code, io_kind = ?failure.io_kind, os_error = failure.os_error,
                                        elapsed_ms = began.elapsed().as_millis() as u64, "릴레이 데이터 연결에 실패했습니다");
                                }
                            });
                        } else {
                            tracing::debug!(active_connections = children.len(), "연결 한도로 릴레이 데이터 연결을 열지 못했습니다");
                        }
                    }
                    Message::Close(frame) => {
                        // JoinSet drop은 제어 연결에 속한 모든 데이터 연결을 종료한다.
                        return Ok(Diagnostic::closed(Stage::ControlRead, frame.map(|frame| u16::from(frame.code))));
                    }
                    Message::Ping(_) | Message::Pong(_) => {},
                    _ => return Err(invalid_control()),
                }
            }
            _ = children.join_next(), if !children.is_empty() => {},
        }
    }
}

pub fn spawn(settings: Arc<Settings>, addr: SocketAddr, mut shutdown: watch::Receiver<bool>) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut delay = 1;
        let mut disconnected_at: Option<Instant> = None;
        while !*shutdown.borrow() {
            let began = Instant::now();
            let mut connected_at = None;
            let result = tokio::select! {
                _ = shutdown.wait_for(|v| *v) => break,
                result = async {
                    let control = connect(&settings, "control").await
                        .map_err(|error| Diagnostic::from_error(Stage::ControlConnect, error.as_ref()))?;
                    let now = Instant::now();
                    connected_at = Some(now);
                    tracing::info!(connect_ms = now.duration_since(began).as_millis() as u64,
                        outage_ms = disconnected_at.take().map(|at| now.duration_since(at).as_millis() as u64),
                        "릴레이 제어 연결이 열렸습니다");
                    session(settings.clone(), addr, control).await
                } => result,
            };
            if *shutdown.borrow() { break; }
            let now = Instant::now();
            disconnected_at.get_or_insert(now);
            let elapsed = now.duration_since(began);
            if elapsed > Duration::from_secs(60) { delay = 1; }
            let (Ok(failure) | Err(failure)) = result;
            let (wait, next) = retry_delay(failure.reason, delay);
            tracing::warn!(stage = ?failure.stage, reason = failure.reason, http_status = failure.http_status,
                close_code = failure.close_code, io_kind = ?failure.io_kind, os_error = failure.os_error,
                elapsed_ms = elapsed.as_millis() as u64,
                uptime_ms = connected_at.map(|at| now.duration_since(at).as_millis() as u64),
                retry_after_seconds = wait, "릴레이 제어 연결이 종료됐습니다. 다시 연결합니다");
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
    fn relay_failures_report_stage_and_safe_codes() {
        use tokio_tungstenite::tungstenite::http::Response;
        for (stage, status, reason) in [
            (Stage::ControlConnect, 401, "authentication_rejected"),
            (Stage::ControlConnect, 403, "authentication_rejected"),
            (Stage::ControlConnect, 409, "control_conflict"),
            (Stage::DataConnect, 409, "data_conflict"),
            (Stage::LocalConnect, 409, "http_rejected"),
            (Stage::DataConnect, 429, "rate_limited"),
            (Stage::DataConnect, 503, "http_rejected"),
        ] {
            let response = Response::builder().status(status)
                .header("Grove-Relay-Auth", "fixture-value")
                .body(Some(b"fixture-body".to_vec())).unwrap();
            let detail = Diagnostic::from_error(stage, &WsError::Http(Box::new(response)));
            assert_eq!((detail.stage, detail.reason, detail.http_status), (stage, reason, Some(status)));
            assert!(!format!("{detail:?}").contains("fixture-"));
        }

        let reset = WsError::Protocol(ProtocolError::ResetWithoutClosingHandshake);
        assert_eq!(Diagnostic::from_error(Stage::ControlRead, &reset).reason, "reset_without_close");
        let error = WsError::Io(io::Error::new(io::ErrorKind::ConnectionReset, "fixture-io-message"));
        let detail = Diagnostic::from_error(Stage::DataWrite, &error);
        assert_eq!((detail.stage, detail.reason, detail.io_kind), (Stage::DataWrite, "network", Some(io::ErrorKind::ConnectionReset)));
        assert!(!format!("{detail:?}").contains("fixture-io-message"));
        let end = Diagnostic::closed(Stage::DataRead, Some(1008));
        assert_eq!((end.reason, end.close_code), ("relay_disconnected", Some(1008)));
        assert_eq!(Diagnostic::closed(Stage::DataRead, Some(1011)).reason, "abnormal_close");
    }

    #[tokio::test]
    async fn control_recovery_logs_timing_and_close_code_without_peer_text() {
        use tokio_tungstenite::{accept_async, tungstenite::protocol::CloseFrame};
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("server.log");
        let (writer, _) = crate::logging::writer(Some(&path)).unwrap();
        let subscriber = tracing_subscriber::fmt().with_writer(writer).with_ansi(false).finish();
        let _guard = tracing::subscriber::set_default(subscriber);

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let settings = Arc::new(Settings::new(format!("ws://{addr}"), SigningKey::from_bytes(&[1; 32])));
        let (stop, stop_rx) = watch::channel(false);
        let relay = spawn(settings, addr, stop_rx);
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut first = accept_async(listener.accept().await.unwrap().0).await.unwrap();
            first.close(Some(CloseFrame {
                code: REPLACED_CLOSE_CODE.into(),
                reason: "fixture-close-reason".into(),
            })).await.unwrap();
            let mut recovered = accept_async(listener.accept().await.unwrap().0).await.unwrap();
            assert_eq!(recovered.next().await.unwrap().unwrap().to_text().unwrap(), "ping");
            stop.send(true).unwrap();
            relay.await.unwrap();
        }).await.unwrap();

        let log = std::fs::read_to_string(path).unwrap();
        for field in ["stage=ControlRead", "reason=\"control_replaced\"", "close_code=4000",
            "uptime_ms=", "retry_after_seconds=1", "connect_ms=", "outage_ms="] {
            assert!(log.contains(field), "{field}");
        }
        assert_eq!(log.matches("outage_ms=").count(), 1);
        assert!(!log.contains("fixture-close-reason"));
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
        let settings = Arc::new(Settings::new(base.clone(), server.app.e2ee.signing_key_for_test()));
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
    fn only_loopback_test_stack_addresses_are_kept() {
        for url in ["ws://example.com", "wss://relay.example.com", "ws://10.0.0.1:8787", "ws://user:secret@127.0.0.1:1", "ws://127.0.0.1:1/path", "ws://127.0.0.1:1?token=x", "ws://127.0.0.1:1#x"] {
            assert!(Settings::test_stack_url(url).is_none(), "{url}");
        }
        assert_eq!(Settings::test_stack_url("ws://127.0.0.1:8787").unwrap(), "ws://127.0.0.1:8787");
    }
    #[test]
    fn installs_use_the_public_relay_and_old_relays_move_to_it() {
        let dir = tempfile::tempdir().unwrap();
        let identity = SigningKey::from_bytes(&[1; 32]);
        let base = |managed| Settings::load(dir.path(), &identity, managed).unwrap().map(|s| s.base.clone());
        // 시험·개발 서버는 파일이 없으면 로컬 모드, 설치본은 새 설치든 업데이트든 공용 릴레이다.
        assert_eq!(base(false), None);
        assert_eq!(base(true).as_deref(), Some(PUBLIC_RELAY));
        let write = |body: &str| std::fs::write(dir.path().join("relay.json"), body).unwrap();
        write("{}");
        assert!(Settings::load(dir.path(), &identity, true).is_err());
        // 예전에 각자 배포한 릴레이 주소와 token(형식이 틀려도)은 무시하고 공용 릴레이로 옮긴다.
        for body in [r#"{"url":"wss://grove-relay.example.workers.dev","token":"short"}"#.to_string(),
            format!(r#"{{"url":"wss://relay.example.com","token":"{}"}}"#, "a".repeat(64))] {
            write(&body);
            assert_eq!(base(false).as_deref(), Some(PUBLIC_RELAY));
        }
        write(r#"{"url":"ws://127.0.0.1:8787"}"#);
        assert_eq!(base(true).as_deref(), Some("ws://127.0.0.1:8787"));
    }

    #[test]
    fn signature_binds_room_key_path_and_time() {
        use ed25519_dalek::{Signature, VerifyingKey};
        let settings = Settings::new("wss://relay.example.com".into(), SigningKey::from_bytes(&[2; 32]));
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
        let settings = Arc::new(Settings::new(base.clone(), server.app.e2ee.signing_key_for_test()));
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
        let settings = Arc::new(Settings::new(base.clone(), server.app.e2ee.signing_key_for_test()));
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
