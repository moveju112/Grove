//! 음성 입력: 브라우저가 녹음한 짧은 음성을 서버 안에서 글로 바꾼다.
//!
//! - 기본으로 꺼져 있고, 켤 때만 고정된 버전의 실행 파일과 SenseVoice 모델을 한 번 내려받는다.
//! - 요청마다 별도 프로세스를 띄우고 끝나면 함께 내린다. 쓰지 않을 때 모델이 차지하는 메모리는 없다.
//! - 음성은 이름 없는 임시 파일로만 넘기고, 음성과 인식 결과를 DB·이벤트·로그에 남기지 않는다.

use crate::App;
use crate::auth::Principal;
use crate::config::Config;
use crate::error::{ApiError, ApiResult};
use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

pub const ENABLED: &str = "voice.enabled";

const SAMPLE_RATE: u32 = 16_000;
const MAX_SECONDS: usize = 60;
const WAV_HEADER: usize = 44;
// 녹음기가 상한에서 멈추는 동안 조금 더 담길 수 있어 1초를 더 받는다.
const MAX_WAV: usize = WAV_HEADER + (MAX_SECONDS + 1) * SAMPLE_RATE as usize * 2;
pub const MAX_BODY_BYTES: usize = MAX_WAV.div_ceil(3) * 4 + 4096;
const RUN_TIMEOUT: Duration = Duration::from_secs(60);

const RUNNER: &str = "sherpa-onnx-offline";
const RUNTIME: &str = "libonnxruntime.so";
const MODEL: &str = "model.int8.onnx";
const TOKENS: &str = "tokens.txt";
/// 아래 파일 중 하나라도 바꾸면 이름도 바꿔 새로 내려받게 한다.
const BUNDLE: &str = "sensevoice-20240717-sherpa-2.0.4";

struct Asset {
    url: &'static str,
    name: &'static str,
    size: u64,
    sha256: &'static str,
    /// 압축본이면 꺼낼 항목과 저장할 이름.
    entry: Option<(&'static str, &'static str)>,
}

const ASSETS: &[Asset] = &[
    Asset {
        url: "https://files.pythonhosted.org/packages/5f/40/d38c70d2564bc5b272c615e4d5bb1de6b14870ec7833ea5b4cfcf3f0ae69/sherpa_onnx_bin-2.0.4-py3-none-manylinux2014_x86_64.whl",
        name: "runner.whl", size: 36_862_472,
        sha256: "6d833cf1226f5686b4a885eb22c774b9ed2c5b708b37cc02fb0e8f6e4219de0e",
        entry: Some(("sherpa_onnx_bin-2.0.4.data/data/bin/sherpa-onnx-offline", RUNNER)),
    },
    Asset {
        url: "https://files.pythonhosted.org/packages/eb/49/72fc824414b42d3f0729f9b6ed7f43c1c506b085b0f927f6217ebcbe6c02/sherpa_onnx_core-2.0.4-py3-none-manylinux2014_x86_64.whl",
        name: "runtime.whl", size: 11_797_675,
        sha256: "085a997fd0d12f1b0dcc98c72dfeed8127be31d88399fb28122c524cb4585698",
        entry: Some(("sherpa_onnx/lib/libonnxruntime.so", RUNTIME)),
    },
    Asset {
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/model.int8.onnx",
        name: MODEL, size: 239_233_841,
        sha256: "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
        entry: None,
    },
    Asset {
        url: "https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/tokens.txt",
        name: TOKENS, size: 315_894,
        sha256: "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
        entry: None,
    },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum VoiceState {
    Off,
    Downloading,
    Failed,
    Ready,
}

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct VoiceStatus {
    pub state: VoiceState,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    /// failed일 때 사용자에게 보일 사유.
    pub error: Option<String>,
}

#[derive(Default)]
struct Install {
    wanted: bool,
    running: bool,
    error: Option<&'static str>,
}

pub struct Voice {
    install: Mutex<Install>,
    downloaded: AtomicU64,
    /// 한 번에 하나만 인식해 메모리가 요청 수만큼 늘지 않게 한다.
    slot: tokio::sync::Semaphore,
}

impl Default for Voice {
    fn default() -> Self {
        Self { install: Mutex::default(), downloaded: AtomicU64::new(0), slot: tokio::sync::Semaphore::new(1) }
    }
}

impl Voice {
    /// 끄기 요청을 확인한다. 확인과 종료 표시를 함께 해, 바로 다시 켠 요청이 새 설치를 시작할 수 있게 한다.
    fn stop_if_unwanted(&self) -> bool {
        let mut install = self.install.lock().expect("voice install");
        if !install.wanted { install.running = false; }
        !install.wanted
    }

    fn finish(&self, error: Option<&'static str>) {
        let mut install = self.install.lock().expect("voice install");
        install.running = false;
        install.error = error;
    }
}

/// 실행 검증을 마친 환경에서만 켤 수 있다. 직접 준비한 폴더를 지정하면 그 책임은 운영자에게 있다.
pub fn supported(cfg: &Config) -> bool {
    cfg!(target_os = "linux") && (cfg.voice_dir.is_some() || cfg!(target_arch = "x86_64"))
}

fn root(cfg: &Config) -> PathBuf {
    cfg.data_dir.join("voice")
}

fn bundle(cfg: &Config) -> PathBuf {
    cfg.voice_dir.clone().unwrap_or_else(|| root(cfg).join(BUNDLE))
}

fn installed(cfg: &Config) -> bool {
    let dir = bundle(cfg);
    [RUNNER, RUNTIME, MODEL, TOKENS].iter().all(|name| dir.join(name).is_file())
}

async fn enabled(app: &App) -> ApiResult<bool> {
    Ok(supported(&app.cfg) && app.db.call(|c| crate::settings::effective(c, ENABLED, None, None)).await? == true)
}

/// 저장된 설정과 실제 파일을 비교해 필요한 설치만 시작하거나 멈춘다. 여러 번 불러도 설치는 하나다.
pub async fn reconcile(app: &App) -> ApiResult<()> {
    let wanted = enabled(app).await?;
    let ready = installed(&app.cfg);
    {
        let mut install = app.voice.install.lock().expect("voice install");
        install.wanted = wanted;
        if !wanted || ready || install.running || app.cfg.voice_dir.is_some() { return Ok(()); }
        install.running = true;
        install.error = None;
        app.voice.downloaded.store(0, Ordering::Relaxed);
    }
    let app = app.clone();
    tokio::spawn(async move {
        let mut shutdown = app.shutdown_rx.clone();
        let result = tokio::select! {
            result = install(&app) => result,
            _ = shutdown.wait_for(|closing| *closing) => return,
        };
        match result {
            // 끄기로 멈춘 설치는 stop_if_unwanted가 이미 정리했다.
            Ok(false) => return,
            Ok(true) => app.voice.finish(None),
            Err(reason) => {
                tracing::warn!(reason, "음성 입력 준비 실패");
                app.voice.finish(Some(reason));
            }
        }
        let now = app.now();
        if let Err(e) = app.db.call(move |c| crate::events::append(c, &now, "voice.changed", None, None, &json!({}))).await {
            tracing::warn!(code = e.code, "음성 입력 상태 알림 실패");
        }
        app.notify_events().await;
    });
    Ok(())
}

const DISK: &str = "서버에 저장하지 못했어요. 남은 공간을 확인해 주세요.";
const NETWORK: &str = "내려받지 못했어요. 서버의 인터넷 연결을 확인해 주세요.";
const CORRUPT: &str = "내려받은 파일이 원본과 달라 사용하지 않았어요.";

/// 모두 확인한 폴더만 최종 이름으로 바꾼다. 중간에 실패하면 확인이 끝난 파일은 다음 시도에서 다시 쓴다.
async fn install(app: &App) -> Result<bool, &'static str> {
    let staging = root(&app.cfg).join(format!("{BUNDLE}.partial"));
    crate::store::private_dir(&root(&app.cfg)).map_err(|_| DISK)?;
    crate::store::private_dir(&staging).map_err(|_| DISK)?;
    let client = reqwest::Client::builder().user_agent("Grove").https_only(true)
        .connect_timeout(Duration::from_secs(15)).read_timeout(Duration::from_secs(60)).build().map_err(|_| NETWORK)?;
    for asset in ASSETS {
        if !download(&client, asset, &staging.join(asset.name), &app.voice).await? { return Ok(false); }
    }
    let target = bundle(&app.cfg);
    tokio::task::spawn_blocking(move || publish(&staging, &target)).await.map_err(|_| DISK)??;
    Ok(true)
}

fn matches(path: &Path, asset: &Asset) -> bool {
    crate::update::file_digest(path).is_ok_and(|(hash, size)| hash == asset.sha256 && size == asset.size)
}

async fn verified(path: PathBuf, asset: &'static Asset) -> bool {
    tokio::task::spawn_blocking(move || matches(&path, asset)).await.unwrap_or(false)
}

async fn download(client: &reqwest::Client, asset: &'static Asset, dest: &Path, voice: &Voice) -> Result<bool, &'static str> {
    use tokio::io::AsyncWriteExt;
    if voice.stop_if_unwanted() { return Ok(false); }
    if verified(dest.to_path_buf(), asset).await {
        voice.downloaded.fetch_add(asset.size, Ordering::Relaxed);
        return Ok(true);
    }
    let part = dest.with_extension("download");
    let mut file = tokio::fs::File::create(&part).await.map_err(|_| DISK)?;
    let mut response = client.get(asset.url).send().await.and_then(|r| r.error_for_status()).map_err(|_| NETWORK)?;
    let mut size = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| NETWORK)? {
        size += chunk.len() as u64;
        if size > asset.size { return Err(CORRUPT); }
        if voice.stop_if_unwanted() { return Ok(false); }
        file.write_all(&chunk).await.map_err(|_| DISK)?;
        voice.downloaded.fetch_add(chunk.len() as u64, Ordering::Relaxed);
    }
    file.sync_all().await.map_err(|_| DISK)?;
    drop(file);
    if !verified(part.clone(), asset).await {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(CORRUPT);
    }
    tokio::fs::rename(&part, dest).await.map_err(|_| DISK)?;
    Ok(true)
}

fn publish(staging: &Path, target: &Path) -> Result<(), &'static str> {
    for asset in ASSETS {
        let Some((entry, name)) = asset.entry else { continue };
        let archive = std::fs::File::open(staging.join(asset.name)).map_err(|_| DISK)?;
        let mut archive = zip::ZipArchive::new(archive).map_err(|_| CORRUPT)?;
        let mut source = archive.by_name(entry).map_err(|_| CORRUPT)?;
        let path = staging.join(name);
        let mut file = std::fs::File::create(&path).map_err(|_| DISK)?;
        std::io::copy(&mut source, &mut file).map_err(|_| DISK)?;
        file.sync_all().map_err(|_| DISK)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).map_err(|_| DISK)?;
        }
    }
    for asset in ASSETS.iter().filter(|asset| asset.entry.is_some()) {
        std::fs::remove_file(staging.join(asset.name)).map_err(|_| DISK)?;
    }
    // 일부 파일이 지워진 예전 설치는 확인을 마친 새 폴더로 바꾼다.
    if target.exists() { std::fs::remove_dir_all(target).map_err(|_| DISK)?; }
    std::fs::rename(staging, target).map_err(|_| DISK)
}

async fn status_of(app: &App) -> ApiResult<VoiceStatus> {
    let on = enabled(app).await?;
    let ready = installed(&app.cfg);
    let install = app.voice.install.lock().expect("voice install");
    let (state, error) = match (on, ready) {
        (false, _) => (VoiceState::Off, None),
        (true, true) => (VoiceState::Ready, None),
        (true, false) if install.running => (VoiceState::Downloading, None),
        (true, false) => (VoiceState::Failed, Some(install.error.unwrap_or("음성 인식 파일이 없어요.").to_owned())),
    };
    Ok(VoiceStatus {
        state, error,
        downloaded_bytes: app.voice.downloaded.load(Ordering::Relaxed),
        total_bytes: ASSETS.iter().map(|asset| asset.size).sum(),
    })
}

pub async fn status(State(app): State<App>, _p: Principal) -> ApiResult<Json<VoiceStatus>> {
    Ok(Json(status_of(&app).await?))
}

/// 실패한 준비를 다시 시작한다. 이미 진행 중이거나 끝났으면 현재 상태만 돌려준다.
pub async fn retry(State(app): State<App>, _p: Principal) -> ApiResult<Json<VoiceStatus>> {
    reconcile(&app).await?;
    Ok(Json(status_of(&app).await?))
}

#[derive(Deserialize)]
pub struct TranscribeBody {
    /// 16kHz mono PCM16 WAV.
    pub data_base64: String,
}

pub async fn transcribe(State(app): State<App>, _p: Principal, Json(body): Json<TranscribeBody>) -> ApiResult<Json<Value>> {
    if status_of(&app).await?.state != VoiceState::Ready {
        return Err(ApiError::conflict("voice_unavailable", "음성 입력이 꺼져 있거나 아직 준비되지 않았습니다"));
    }
    let wav = STANDARD.decode(body.data_base64).map_err(|_| ApiError::invalid("음성 형식이 잘못됐습니다"))?;
    check_wav(&wav)?;
    let _slot = app.voice.slot.acquire().await.map_err(|_| ApiError::internal("voice slot"))?;
    Ok(Json(json!({ "text": recognize(&bundle(&app.cfg), wav).await? })))
}

/// 웹이 만드는 44바이트 헤더의 WAV만 받는다. 다른 형식은 외부 실행 파일에 넘기지 않는다.
fn check_wav(wav: &[u8]) -> ApiResult<()> {
    let u16_at = |at: usize| u16::from_le_bytes([wav[at], wav[at + 1]]);
    let u32_at = |at: usize| u32::from_le_bytes([wav[at], wav[at + 1], wav[at + 2], wav[at + 3]]);
    if wav.len() > MAX_WAV {
        return Err(ApiError::invalid(format!("음성은 {MAX_SECONDS}초까지 보낼 수 있습니다")));
    }
    let valid = wav.len() > WAV_HEADER && &wav[..4] == b"RIFF" && &wav[8..16] == b"WAVEfmt " && u32_at(16) == 16
        && u16_at(20) == 1 && u16_at(22) == 1 && u32_at(24) == SAMPLE_RATE && u16_at(34) == 16
        && &wav[36..40] == b"data" && u32_at(40) as usize == wav.len() - WAV_HEADER && wav.len().is_multiple_of(2);
    if valid { Ok(()) } else { Err(ApiError::invalid("음성 형식이 잘못됐습니다")) }
}

/// 긴 음성을 한 번에 넣으면 모델이 말을 빠뜨린다. 10~20초 사이의 가장 조용한 곳에서 나누고 소리가 없는 조각은 뺀다.
/// 조각 순서는 유지한다. 무음을 넣으면 모델이 없는 말을 지어내므로 전부 조용하면 빈 목록이다.
fn speech_chunks(pcm: &[u8]) -> Vec<&[u8]> {
    const FRAME: usize = SAMPLE_RATE as usize / 10 * 2; // 0.1초
    const MIN_FRAMES: usize = 100;
    const MAX_FRAMES: usize = 200;
    /// 16bit 기준 약 -50dBFS. 조용한 방의 마이크 잡음보다 크고 작은 말소리보다 작다.
    const SILENCE: u64 = 100;
    let loudness = |frame: &[u8]| {
        let sum: u64 = frame.chunks_exact(2).map(|s| u64::from(i16::from_le_bytes([s[0], s[1]]).unsigned_abs()).pow(2)).sum();
        (sum / (frame.len() as u64 / 2).max(1)).isqrt()
    };
    let mut rest = pcm;
    let mut chunks = vec![];
    while !rest.is_empty() {
        let cut = if rest.len() <= MAX_FRAMES * FRAME { rest.len() } else {
            let quiet = (MIN_FRAMES..MAX_FRAMES).min_by_key(|i| loudness(&rest[i * FRAME..(i + 1) * FRAME])).unwrap_or(MAX_FRAMES);
            quiet * FRAME + FRAME / 4 * 2
        };
        let (chunk, tail) = rest.split_at(cut);
        if chunk.chunks(FRAME).any(|frame| loudness(frame) >= SILENCE) { chunks.push(chunk); }
        rest = tail;
    }
    chunks
}

fn wav_header(data: u32) -> [u8; WAV_HEADER] {
    let mut header = *b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\0\0\0\0\0\0\0\0\x02\0\x10\0data\0\0\0\0";
    header[4..8].copy_from_slice(&(36 + data).to_le_bytes());
    header[24..28].copy_from_slice(&SAMPLE_RATE.to_le_bytes());
    header[28..32].copy_from_slice(&(SAMPLE_RATE * 2).to_le_bytes());
    header[40..].copy_from_slice(&data.to_le_bytes());
    header
}

async fn recognize(dir: &Path, wav: Vec<u8>) -> ApiResult<String> {
    // 이름 없는 임시 파일이라 서버가 갑자기 끝나도 음성이 남지 않는다.
    let inputs = tokio::task::spawn_blocking(move || -> std::io::Result<Vec<std::fs::File>> {
        use std::io::Write;
        speech_chunks(&wav[WAV_HEADER..]).into_iter().map(|chunk| {
            let mut file = tempfile::tempfile()?;
            file.write_all(&wav_header(chunk.len() as u32))?;
            file.write_all(chunk)?;
            Ok(file)
        }).collect()
    }).await.map_err(|e| ApiError::internal(format!("voice input: {e}")))?
        .map_err(|e| ApiError::internal(format!("voice input: {e}")))?;
    if inputs.is_empty() { return Ok(String::new()); }
    let option = |name: &str, file: &str| {
        let mut value = std::ffi::OsString::from(name);
        value.push(dir.join(file));
        value
    };
    let mut command = tokio::process::Command::new(dir.join(RUNNER));
    command.env_clear().arg("--num-threads=2").arg("--sense-voice-language=ko").arg("--sense-voice-use-itn=1")
        .arg(option("--tokens=", TOKENS)).arg(option("--sense-voice-model=", MODEL))
        .args(input_paths(&inputs)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    let tag = crate::util::new_id();
    crate::procs::prepare(&mut command, &tag);
    let mut child = command.spawn().map_err(|e| ApiError::internal(format!("voice runner: {e}")))?;
    let _owned = crate::procs::adopt(&mut child, &tag).map_err(ApiError::internal)?;
    // 시간 초과나 요청 취소로 이 future가 사라지면 kill_on_drop이 프로세스를 끝낸다.
    let output = tokio::time::timeout(RUN_TIMEOUT, child.wait_with_output()).await
        .map_err(|_| ApiError::new(StatusCode::GATEWAY_TIMEOUT, "voice_timeout", "음성을 글로 바꾸는 데 너무 오래 걸려 멈췄습니다"))?
        .map_err(|e| ApiError::internal(format!("voice runner: {e}")))?;
    if !output.status.success() {
        return Err(ApiError::internal(format!("voice runner: {}", output.status)));
    }
    transcript(&output.stdout, inputs.len()).ok_or_else(|| ApiError::internal("voice runner: 결과 없음"))
}

/// 이름 없는 파일을 자식이 열 수 있는 경로. 이 서버가 파일을 쥐고 있는 동안만 유효하다.
#[cfg(target_os = "linux")]
fn input_paths(inputs: &[std::fs::File]) -> Vec<String> {
    use std::os::fd::AsRawFd;
    inputs.iter().map(|file| format!("/proc/{}/fd/{}", std::process::id(), file.as_raw_fd())).collect()
}

#[cfg(not(target_os = "linux"))]
fn input_paths(_inputs: &[std::fs::File]) -> Vec<String> {
    // supported()가 Linux에서만 켜게 하므로 실행되지 않는다.
    vec![]
}

/// 실행 파일은 결과를 입력 순서대로 JSON 한 줄씩 낸다. 말이 없으면 문장부호만 나오므로 뺀다.
fn transcript(stdout: &[u8], inputs: usize) -> Option<String> {
    let texts: Vec<String> = String::from_utf8_lossy(stdout).lines()
        .filter_map(|line| Some(serde_json::from_str::<Value>(line).ok()?["text"].as_str()?.trim().to_owned())).collect();
    if texts.len() != inputs { return None; }
    Some(texts.into_iter().filter(|text| text.chars().any(char::is_alphanumeric)).collect::<Vec<_>>().join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(samples: usize) -> Vec<u8> {
        let mut out = wav_header(samples as u32 * 2).to_vec();
        out.resize(WAV_HEADER + samples * 2, 0);
        out
    }

    #[test]
    fn only_short_mono_pcm_is_accepted() {
        assert!(check_wav(&wav(1600)).is_ok());
        assert!(check_wav(&wav(MAX_SECONDS * SAMPLE_RATE as usize)).is_ok());
        assert!(check_wav(&wav((MAX_SECONDS + 2) * SAMPLE_RATE as usize)).is_err());
        assert!(check_wav(&wav(0)).is_err());
        assert!(check_wav(b"RIFF").is_err());
        let mut stereo = wav(1600);
        stereo[22] = 2;
        assert!(check_wav(&stereo).is_err());
        let mut truncated = wav(1600);
        truncated.truncate(1000);
        assert!(check_wav(&truncated).is_err());
    }

    #[test]
    fn transcript_reads_the_result_line_and_drops_punctuation_only_noise() {
        assert_eq!(transcript("log\n{\"text\": \" 커밋해줘. \"}\n{\"text\": \".\"}\n{\"text\": \"푸시도.\"}\n".as_bytes(), 3).as_deref(), Some("커밋해줘. 푸시도."));
        assert_eq!(transcript(b"{\"text\": \".\"}", 1).as_deref(), Some(""));
        assert_eq!(transcript(b"no result", 1), None);
        assert_eq!(transcript(b"{\"text\": \"a\"}", 2), None, "일부만 인식한 결과를 전체처럼 돌려주지 않는다");
    }

    #[test]
    fn long_speech_is_split_at_the_quietest_point_and_silence_is_skipped() {
        let second = SAMPLE_RATE as usize;
        let sound = |seconds: usize, level: i16| level.to_le_bytes().repeat(seconds * second);
        assert!(speech_chunks(&sound(30, 20)).is_empty());
        assert_eq!(speech_chunks(&sound(5, 3000)).len(), 1);

        let speech = [sound(14, 3000), sound(1, 0), sound(14, 3000)].concat();
        let chunks = speech_chunks(&speech);
        assert_eq!(chunks.concat(), speech, "나눠도 소리를 잃지 않는다");
        assert_eq!(chunks.len(), 2);
        assert!((14 * second * 2..15 * second * 2).contains(&chunks[0].len()), "말 중간이 아니라 쉬는 곳에서 나눈다");

        let steady = sound(60, 3000);
        let chunks = speech_chunks(&steady);
        assert_eq!(chunks.concat(), steady);
        assert!(chunks.iter().all(|chunk| chunk.len() <= 20 * second * 2 && chunk.len().is_multiple_of(2)));
    }

    #[tokio::test]
    async fn downloads_are_verified_reused_and_stopped_when_turned_off() {
        const BODY: &[u8] = b"voice asset";
        let hits = std::sync::Arc::new(AtomicU64::new(0));
        let seen = hits.clone();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let router = axum::Router::new().route("/asset", axum::routing::get(move || {
            seen.fetch_add(1, Ordering::Relaxed);
            async { BODY }
        }));
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let asset = |sha256: String| -> &'static Asset {
            Box::leak(Box::new(Asset {
                url: Box::leak(format!("{base}/asset").into_boxed_str()), name: "asset", size: BODY.len() as u64,
                sha256: Box::leak(sha256.into_boxed_str()), entry: None,
            }))
        };
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("asset");
        let client = reqwest::Client::new();
        let voice = Voice::default();
        let good = asset(crate::util::sha256_hex(BODY));

        assert_eq!(download(&client, good, &dest, &voice).await, Ok(false), "꺼져 있으면 요청하지 않는다");
        assert_eq!(hits.load(Ordering::Relaxed), 0);

        voice.install.lock().unwrap().wanted = true;
        let bad = asset(crate::util::sha256_hex(b"other"));
        assert_eq!(download(&client, bad, &dest, &voice).await, Err(CORRUPT));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0, "다른 파일은 남기지 않는다");

        assert_eq!(download(&client, good, &dest, &voice).await, Ok(true));
        assert_eq!(std::fs::read(&dest).unwrap(), BODY);
        assert_eq!(download(&client, good, &dest, &voice).await, Ok(true));
        assert_eq!(hits.load(Ordering::Relaxed), 2, "확인한 파일은 다시 받지 않는다");
    }
}
