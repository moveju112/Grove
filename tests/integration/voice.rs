//! 음성 입력: 기본 꺼짐, 준비 상태, 요청마다 끝나는 실행과 기록하지 않는 음성.
use crate::common::{TestServer, config};
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

const SPOKEN: &str = "방금 고친 내용 커밋해줘.";

fn wav(samples: u32) -> Vec<u8> {
    let data = samples * 2;
    let mut out = b"RIFF".to_vec();
    out.extend((36 + data).to_le_bytes());
    out.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    out.extend(16_000u32.to_le_bytes());
    out.extend(32_000u32.to_le_bytes());
    out.extend(b"\x02\0\x10\0data");
    out.extend(data.to_le_bytes());
    out.extend(3000i16.to_le_bytes().repeat(samples as usize));
    out
}

/// 넘겨받은 WAV를 확인하고 실행 중 PID를 남기는 대역.
fn install(dir: &Path, body: &str) {
    std::fs::create_dir_all(dir).unwrap();
    for name in ["libonnxruntime.so", "model.int8.onnx", "tokens.txt"] { std::fs::write(dir.join(name), b"fixture").unwrap(); }
    let runner = dir.join("sherpa-onnx-offline");
    std::fs::write(&runner, format!("#!/bin/sh\necho $$ > '{}'\n{body}\n", dir.join("pid").display())).unwrap();
    std::fs::set_permissions(&runner, std::fs::Permissions::from_mode(0o700)).unwrap();
}

async fn enable(s: &TestServer, revision: i64, value: bool) {
    let (status, body) = s.send(Method::PUT, "/api/v1/settings/server/-/voice.enabled", json!({"expected_revision": revision, "value": value})).await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

async fn transcribe(s: &TestServer, audio: &[u8]) -> (StatusCode, Value) {
    s.post("/api/v1/voice/transcriptions", json!({"data_base64": STANDARD.encode(audio)})).await
}

async fn state(s: &TestServer) -> Value {
    s.get("/api/v1/voice").await.1["state"].clone()
}

#[tokio::test]
async fn voice_is_off_by_default_and_runs_only_while_transcribing() {
    let dir = tempfile::tempdir().unwrap();
    let cfg = config(&dir.path().join("data"));
    let voice = cfg.voice_dir.clone().unwrap();
    install(&voice, &format!("[ -z \"$HOME\" ] || exit 4\nfor audio; do\ncase $audio in --*) continue;; esac\n[ \"$(head -c 4 \"$audio\")\" = RIFF ] || exit 3\nprintf '{{\"text\": \"{SPOKEN}\"}}\\n'\ndone"));
    let s = TestServer::start_with(dir, cfg).await;

    assert_eq!(state(&s).await, "off");
    let (status, body) = transcribe(&s, &wav(1600)).await;
    assert_eq!((status, &body["error"]["code"]), (StatusCode::CONFLICT, &json!("voice_unavailable")));
    assert!(!voice.join("pid").exists(), "꺼져 있으면 실행하지 않는다");

    enable(&s, 0, true).await;
    assert_eq!(state(&s).await, "ready");
    let (status, body) = transcribe(&s, &wav(1600)).await;
    assert_eq!((status, &body["text"]), (StatusCode::OK, &json!(SPOKEN)), "{body}");
    let pid = std::fs::read_to_string(voice.join("pid")).unwrap();
    assert!(!Path::new("/proc").join(pid.trim()).exists(), "끝난 뒤 모델 프로세스가 남지 않는다");

    // 상한 길이도 HTTP 본문 한도에 걸리지 않고, 나눈 조각의 결과를 순서대로 잇는다.
    let (status, body) = transcribe(&s, &wav(60 * 16_000)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body["text"].as_str().unwrap().matches(SPOKEN).count() >= 3, "{body}");

    let (status, _) = transcribe(&s, b"not audio").await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let stored = s.server.as_ref().unwrap().app.db.call_sync(|c| {
        let mut found = 0i64;
        for table in ["events", "idempotency", "audit_log"] {
            let exists: bool = c.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)", [table], |r| r.get(0))?;
            if !exists { continue; }
            let mut rows = c.prepare(&format!("SELECT * FROM {table}"))?;
            let columns = rows.column_count();
            let mut rows = rows.query([])?;
            while let Some(row) = rows.next()? {
                for i in 0..columns { if format!("{:?}", row.get_ref(i)?).contains("커밋해줘") { found += 1; } }
            }
        }
        Ok(found)
    }).unwrap();
    assert_eq!(stored, 0, "인식 결과를 서버에 기록하지 않는다");

    enable(&s, 1, false).await;
    assert_eq!(state(&s).await, "off");
}

#[tokio::test]
async fn cancelled_request_ends_the_runner_and_frees_the_slot() {
    let dir = tempfile::tempdir().unwrap();
    let cfg = config(&dir.path().join("data"));
    let voice = cfg.voice_dir.clone().unwrap();
    install(&voice, "exec sleep 30");
    let s = TestServer::start_with(dir, cfg).await;
    enable(&s, 0, true).await;

    let audio = wav(1600);
    tokio::select! {
        _ = transcribe(&s, &audio) => panic!("대역은 스스로 끝나지 않는다"),
        _ = async { while !std::fs::read_to_string(voice.join("pid")).is_ok_and(|pid| pid.ends_with('\n')) { tokio::time::sleep(std::time::Duration::from_millis(10)).await; } } => {}
    }
    let pid = std::fs::read_to_string(voice.join("pid")).unwrap();
    let process = Path::new("/proc").join(pid.trim());
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while process.exists() { tokio::time::sleep(std::time::Duration::from_millis(10)).await; }
    }).await.expect("요청을 취소하면 프로세스도 끝난다");

    install(&voice, "printf '{\"text\": \"다시\"}\\n'");
    assert_eq!(transcribe(&s, &audio).await.1["text"], "다시");
}

#[tokio::test]
async fn missing_files_are_reported_as_failed() {
    let s = TestServer::start().await;
    enable(&s, 0, true).await;
    let (_, status) = s.get("/api/v1/voice").await;
    assert_eq!(status["state"], "failed");
    assert!(status["error"].as_str().is_some_and(|e| !e.is_empty()));
}
