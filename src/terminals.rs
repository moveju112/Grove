//! 터미널(TERM-001~006, 008). Linux PTY·Windows ConPTY는 `portable-pty`가 맡는다.
//!
//! - 출력은 고정 크기 scrollback(ring)과 broadcast로 내보낸다. PTY reader는 느린 클라이언트 때문에 멈추지 않는다.
//!   뒤처진 구독자는 `reset` 후 snapshot을 다시 받는다(TERM-006).
//! - ring push와 broadcast 송신, 그리고 구독 시작과 snapshot 복사는 같은 lock 안에서 해 중복·누락이 없다.
//! - WebSocket은 인증 헤더를 못 보내므로 인증된 POST로 받은 일회용 60초 티켓으로 연결한다(교차 사이트 연결 차단).
//! - 서버가 재시작되면 프로세스는 함께 끝난다. 화면은 파일에서 읽기 전용으로 복원하고 상태는 `lost`로 둔다(TERM-008).

use crate::App;
use crate::auth::Principal;
use crate::error::{ApiError, ApiResult};
use crate::events;
use crate::idem;
use crate::tools::fs::{rel_display, resolve};
use axum::Json;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use bytes::Bytes;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{broadcast, watch};

/// 화면 복원용 scrollback 상한.
pub const SCROLLBACK: usize = 512 * 1024;
const MAX_RUNNING: i64 = 16;
const TICKET_TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize)]
pub struct Terminal {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub cwd: String,
    pub shell: String,
    pub status: String,
    pub exit_code: Option<i64>,
    pub reason: Option<String>,
    pub cols: i64,
    pub rows: i64,
    pub revision: i64,
    pub created_at: String,
    pub ended_at: Option<String>,
}

const COLS: &str = "id, project_id, name, cwd, shell, status, exit_code, reason, cols, rows, revision, created_at, ended_at";

fn from_row(r: &rusqlite::Row) -> rusqlite::Result<Terminal> {
    Ok(Terminal {
        id: r.get(0)?,
        project_id: r.get(1)?,
        name: r.get(2)?,
        cwd: r.get(3)?,
        shell: r.get(4)?,
        status: r.get(5)?,
        exit_code: r.get(6)?,
        reason: r.get(7)?,
        cols: r.get(8)?,
        rows: r.get(9)?,
        revision: r.get(10)?,
        created_at: r.get(11)?,
        ended_at: r.get(12)?,
    })
}

pub fn get(c: &Connection, id: &str) -> ApiResult<Terminal> {
    c.query_row(&format!("SELECT {COLS} FROM terminals WHERE id = ?1"), params![id], from_row)
        .optional()?
        .ok_or_else(|| ApiError::not_found("터미널이 없습니다"))
}

struct Ring {
    buf: VecDeque<u8>,
    dirty: bool,
    screen: vt100::Parser,
}

impl Ring {
    fn push(&mut self, b: &[u8]) {
        self.screen.process(b);
        self.buf.extend(b);
        let over = self.buf.len().saturating_sub(SCROLLBACK);
        if over > 0 {
            self.buf.drain(..over);
        }
        self.dirty = true;
    }
    fn snapshot(&self) -> Vec<u8> {
        self.buf.iter().copied().collect()
    }
}

/// 실행 중 터미널.
pub struct Live {
    writer: Mutex<Box<dyn Write + Send>>,
    master: Mutex<Box<dyn MasterPty + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    ring: Mutex<Ring>,
    tx: broadcast::Sender<Bytes>,
    exited: watch::Sender<Option<i64>>,
    closing: AtomicBool,
    save: Mutex<()>,
}

#[derive(Default)]
pub struct Terminals {
    live: Mutex<HashMap<String, Arc<Live>>>,
    tickets: Mutex<HashMap<String, (String, Instant, Principal)>>,
}

impl Terminals {
    fn get(&self, id: &str) -> Option<Arc<Live>> {
        self.live.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned()
    }
    fn all(&self) -> Vec<(String, Arc<Live>)> {
        self.live.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|(k, v)| (k.clone(), v.clone())).collect()
    }
    fn issue_ticket(&self, id: &str, principal: Principal) -> String {
        let t = crate::util::random_secret(24);
        let mut m = self.tickets.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        m.retain(|_, v| v.1 > now);
        m.insert(t.clone(), (id.to_string(), now + TICKET_TTL, principal));
        t
    }
    /// 일회용: 쓰면 바로 지운다.
    fn take_ticket(&self, t: &str) -> Option<(String, Principal)> {
        let mut m = self.tickets.lock().unwrap_or_else(|e| e.into_inner());
        m.remove(t).filter(|v| v.1 > Instant::now()).map(|v| (v.0, v.2))
    }
}

fn screen_path(app: &App, id: &str) -> std::path::PathBuf {
    app.cfg.data_dir.join("terminals").join(format!("{id}.screen"))
}

fn capture_path(app: &App, id: &str) -> std::path::PathBuf {
    app.cfg.data_dir.join("terminals").join(format!("{id}.capture.json"))
}

fn save_screen(app: &App, id: &str, live: &Live) {
    let _saving = live.save.lock().unwrap_or_else(|e|e.into_inner());
    let (snap, capture) = {
        let mut r = live.ring.lock().unwrap_or_else(|e| e.into_inner());
        if !r.dirty {
            return;
        }
        r.dirty = false;
        (r.snapshot(), r.screen.screen().clone())
    };
    let p = screen_path(app, id);
    let result = (|| -> Result<(),()> {
        // 화면에는 입력·출력된 비밀이 남을 수 있다. 저장본은 서버 계정만 읽는다.
        crate::store::private_dir(p.parent().unwrap_or(&p)).map_err(|_|())?;
        crate::tools::fs::atomic_write(&p, &snap).map_err(|_|())?;
        crate::store::restrict_permissions(&p);
        let capture = serde_json::to_vec(&crate::terminal_capture::Snapshot::from_screen(capture)).map_err(|_|())?;
        let saved = capture_path(app,id);
        crate::tools::fs::atomic_write(&saved, &capture).map_err(|_|())?;
        crate::store::restrict_permissions(&saved);
        Ok(())
    })();
    if result.is_err() {
        live.ring.lock().unwrap_or_else(|e|e.into_inner()).dirty = true;
        tracing::warn!("터미널 화면 저장 실패: 다음 저장에서 다시 확인합니다");
    }
}

fn default_shell() -> String {
    if cfg!(windows) {
        "powershell.exe".into()
    } else {
        std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/bash".into())
    }
}

fn clamp_size(cols: Option<u16>, rows: Option<u16>) -> (u16, u16) {
    (cols.unwrap_or(80).clamp(10, 500), rows.unwrap_or(24).clamp(4, 300))
}

#[derive(Deserialize)]
pub struct CreateBody {
    pub name: Option<String>,
    pub cwd: Option<String>,
    pub cols: Option<u16>,
    pub rows: Option<u16>,
}

pub async fn create(State(app): State<App>, p: Principal, headers: HeaderMap, Path(project_id): Path<String>, Json(b): Json<CreateBody>) -> ApiResult<Response> {
    let h = idem::body_hash("terminal.create", &json!({ "p": project_id, "n": b.name, "c": b.cwd, "w": b.cols, "r": b.rows }));
    if let Some(r) = idem::replay(&app, &p, &headers, &h).await? {
        return Ok(r);
    }
    let pid = project_id.clone();
    let (root, running, choice) = app
        .db
        .call(move |c| {
            let root = crate::projects::active_root(c, &pid)?;
            let n: i64 = c.query_row("SELECT COUNT(*) FROM terminals WHERE status = 'running'", [], |r| r.get(0))?;
            let choice = crate::settings::effective(c, "exec.shell", Some(&pid), None)?;
            Ok((root, n, choice.as_str().unwrap_or("default").to_string()))
        })
        .await?;
    if running >= MAX_RUNNING {
        return Err(ApiError::busy(format!("터미널은 동시에 {MAX_RUNNING}개까지 열 수 있습니다")));
    }
    let cwd = resolve(&root, b.cwd.as_deref().unwrap_or(".")).map_err(|e| ApiError::invalid(e.message))?;
    if !cwd.is_dir() {
        return Err(ApiError::invalid("cwd 디렉터리가 없습니다"));
    }
    let name = b.name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or_else(|| "터미널".into());
    if name.chars().count() > 100 {
        return Err(ApiError::invalid("이름은 100자 이하여야 합니다"));
    }
    let (cols, rows) = clamp_size(b.cols, b.rows);
    // 사용자 지정 셸(EXEC-001). 기본값이면 OS·로그인 셸 규칙을 따른다.
    let shell = crate::tools::shell::interactive_program(&choice).map(String::from).unwrap_or_else(default_shell);
    let id = crate::util::new_id();

    // PTY 생성은 blocking.
    let (sh, cwd2) = (shell.clone(), cwd.clone());
    let spawned = tokio::task::spawn_blocking(move || -> Result<_, String> {
        let pair = native_pty_system()
            .openpty(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
            .map_err(|e| format!("PTY 생성 실패: {e}"))?;
        let mut cmd = CommandBuilder::new(&sh);
        cmd.cwd(&cwd2);
        cmd.env("TERM", "xterm-256color");
        cmd.env("GROVE_TERMINAL", "1");
        // PTY 오류는 종류를 알 수 없으므로 실패했을 때만 PATH에서 찾아 설치 안내 여부를 정한다(ARCH-018).
        let child = pair.slave.spawn_command(cmd).map_err(|e| {
            if crate::deps::is_missing(&sh, None) { crate::deps::message(&sh) } else { format!("셸 실행 실패: {e}") }
        })?;
        drop(pair.slave);
        let reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        Ok((pair.master, child, reader, writer))
    })
    .await
    .map_err(|e| ApiError::internal(e.to_string()))?
    .map_err(|e| ApiError::new(StatusCode::CONFLICT, "spawn_failed", e))?;
    let (master, mut child, mut reader, writer) = spawned;
    let (tx, _) = broadcast::channel(256);
    let (exit_tx, _) = watch::channel(None);
    let live = Arc::new(Live {
        writer: Mutex::new(writer),
        master: Mutex::new(master),
        killer: Mutex::new(child.clone_killer()),
        ring: Mutex::new(Ring { buf: VecDeque::new(), dirty: true, screen: vt100::Parser::new(rows,cols,crate::terminal_capture::HISTORY) }),
        tx,
        exited: exit_tx,
        closing: AtomicBool::new(false),
        save: Mutex::new(()),
    });
    let admitted = {
        let mut registry = app.terminals.live.lock().unwrap_or_else(|e| e.into_inner());
        // blocking PTY 생성 중 복구 종료가 시작됐어도 늦게 돌아온 셸을 남기지 않는다.
        // shutdown flag 확인과 등록을 stop_all의 snapshot과 같은 lock으로 묶는다.
        if app.is_shutting_down() || app.db.recovery_reason().is_some() {
            false
        } else {
            registry.insert(id.clone(), live.clone());
            true
        }
    };
    if !admitted {
        let killed = live.killer.lock().unwrap_or_else(|e| e.into_inner()).kill();
        killed.map_err(|e| ApiError::internal(format!("미등록 PTY 종료 실패: {e}")))?;
        tokio::task::spawn_blocking(move || child.wait()).await
            .map_err(|e| ApiError::internal(format!("미등록 PTY 회수 작업 실패: {e}")))?
            .map_err(|e| ApiError::internal(format!("미등록 PTY 회수 실패: {e}")))?;
        return Err(app.db.recovery_error().unwrap_or_else(|| ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "shutting_down", "서버가 종료 중입니다")));
    }

    // 출력 reader: blocking read → ring + broadcast(같은 lock 안에서)
    {
        let live = live.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 16 * 1024];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let mut r = live.ring.lock().unwrap_or_else(|e| e.into_inner());
                        r.push(&buf[..n]);
                        let _ = live.tx.send(Bytes::copy_from_slice(&buf[..n]));
                    }
                }
            }
        });
    }
    // 종료 감시: blocking wait → DB 기록, 화면 저장
    {
        let (app2, live, id2) = (app.clone(), live.clone(), id.clone());
        let handle = tokio::runtime::Handle::current();
        std::thread::spawn(move || {
            let code = child.wait().ok().map(|s| s.exit_code() as i64);
            // reader가 마지막 출력을 ring에 넣을 시간을 준다.
            std::thread::sleep(Duration::from_millis(100));
            save_screen(&app2, &id2, &live);
            let reason = if live.closing.load(Ordering::SeqCst) { Some("사용자가 종료함") } else { None };
            handle.block_on(async {
                let now = app2.now();
                let i = id2.clone();
                let _ = app2
                    .db
                    .call(move |c| {
                        let tx = c.transaction()?;
                        let n = tx.execute(
                            "UPDATE terminals SET status = 'exited', exit_code = ?2, reason = COALESCE(reason, ?3), ended_at = ?4, revision = revision + 1 \
                             WHERE id = ?1 AND status = 'running'",
                            params![i, code, reason, now],
                        )?;
                        if n == 1 {
                            let t = get(&tx, &i)?;
                            events::append(&tx, &now, "terminal.changed", Some(&t.project_id), None, &serde_json::to_value(&t)?)?;
                        }
                        tx.commit()?;
                        Ok(())
                    })
                    .await;
                app2.notify_events().await;
            });
            live.exited.send_replace(Some(code.unwrap_or(-1)));
            app2.terminals.live.lock().unwrap_or_else(|e| e.into_inner()).remove(&id2);
        });
    }

    let now = app.now();
    let (pid, id2, cwd_rel) = (project_id.clone(), id.clone(), rel_display(&root, &cwd));
    idem::run(&app, &p, &headers, &h, move |tx, _| {
        tx.execute(
            "INSERT INTO terminals (id, project_id, name, cwd, shell, status, cols, rows, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'running', ?6, ?7, ?8)",
            params![id2, pid, name, cwd_rel, shell, cols as i64, rows as i64, now],
        )?;
        let t = get(tx, &id2)?;
        events::append(tx, &now, "terminal.changed", Some(&pid), None, &serde_json::to_value(&t)?)?;
        Ok((StatusCode::CREATED, serde_json::to_value(t)?))
    })
    .await
}

pub async fn list(State(app): State<App>, _p: Principal, Path(project_id): Path<String>) -> ApiResult<Json<Value>> {
    let v = app
        .db
        .call(move |c| {
            crate::projects::get(c, &project_id)?;
            let mut st = c.prepare(&format!("SELECT {COLS} FROM terminals WHERE project_id = ?1 ORDER BY created_at"))?;
            let rows: Vec<Terminal> = st.query_map(params![project_id], from_row)?.collect::<Result<_, _>>()?;
            Ok(rows)
        })
        .await?;
    Ok(Json(json!({ "terminals": v })))
}

#[derive(Deserialize)]
pub struct RenameBody {
    pub expected_revision: i64,
    pub name: String,
}

pub async fn rename(State(app): State<App>, p: Principal, headers: HeaderMap, Path(id): Path<String>, Json(b): Json<RenameBody>) -> ApiResult<Response> {
    let name = b.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 100 {
        return Err(ApiError::invalid("이름은 1~100자여야 합니다"));
    }
    let h = idem::body_hash("terminal.rename", &json!({ "i": id, "r": b.expected_revision, "n": name }));
    idem::run(&app, &p, &headers, &h, move |tx, now| {
        let cur = get(tx, &id)?;
        if cur.revision != b.expected_revision {
            return Err(ApiError::revision_conflict(serde_json::to_value(&cur)?));
        }
        tx.execute("UPDATE terminals SET name = ?2, revision = revision + 1 WHERE id = ?1", params![id, name])?;
        let t = get(tx, &id)?;
        events::append(tx, now, "terminal.changed", Some(&t.project_id), None, &serde_json::to_value(&t)?)?;
        Ok((StatusCode::OK, serde_json::to_value(t)?))
    })
    .await
}

/// 프로세스 종료. 이미 끝났으면 현재 상태를 그대로 돌려준다.
pub async fn kill(State(app): State<App>, _p: Principal, Path(id): Path<String>) -> ApiResult<Json<Value>> {
    if let Some(live) = app.terminals.get(&id) {
        live.closing.store(true, Ordering::SeqCst);
        let mut rx = live.exited.subscribe();
        let _ = live.killer.lock().unwrap_or_else(|e| e.into_inner()).kill();
        let _ = tokio::time::timeout(Duration::from_secs(5), rx.wait_for(|v| v.is_some())).await;
    }
    let t = app.db.call(move |c| get(c, &id)).await?;
    Ok(Json(serde_json::to_value(t)?))
}

/// 끝난 터미널 기록과 화면 파일을 지운다. 실행 중이면 거부한다.
pub async fn remove(State(app): State<App>, _p: Principal, Path(id): Path<String>) -> ApiResult<StatusCode> {
    let i = id.clone();
    app.db.call(move |c| {
        let terminal = get(c,&i)?;
        if terminal.status == "running" {
            return Err(ApiError::conflict("running", "실행 중인 터미널은 먼저 종료하세요"));
        }
        Ok(())
    }).await?;
    let paths = [screen_path(&app,&id),capture_path(&app,&id)];
    tokio::task::spawn_blocking(move || -> ApiResult<()> {
        for path in paths {
            match std::fs::remove_file(path) {
                Ok(()) => {},
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {},
                Err(_) => return Err(ApiError::internal("터미널 화면 파일을 지우지 못해 기록을 보존했습니다. 삭제 요청을 다시 확인하세요")),
            }
        }
        Ok(())
    }).await.map_err(|_|ApiError::internal("터미널 화면 정리 작업을 마치지 못해 기록을 보존했습니다"))??;
    let i = id.clone();
    app.db
        .call(move |c| {
            let tx = c.transaction()?;
            let t = get(&tx, &i)?;
            if t.status == "running" {
                return Err(ApiError::conflict("running", "실행 중인 터미널은 먼저 종료하세요"));
            }
            tx.execute("DELETE FROM terminals WHERE id = ?1", params![i])?;
            events::append(&tx, &crate::util::fmt_time(time::OffsetDateTime::now_utc()), "terminal.removed", Some(&t.project_id), None, &json!({ "id": i }))?;
            tx.commit()?;
            Ok(())
        })
        .await?;
    app.notify_events().await;
    Ok(StatusCode::NO_CONTENT)
}

/// 저장된 화면(끝난·lost 터미널 복원용).
pub async fn screen(State(app): State<App>, _p: Principal, Path(id): Path<String>) -> ApiResult<Response> {
    let i = id.clone();
    app.db.call(move |c| get(c, &i)).await?;
    let data = match app.terminals.get(&id) {
        Some(live) => live.ring.lock().unwrap_or_else(|e| e.into_inner()).snapshot(),
        None => std::fs::read(screen_path(&app, &id)).unwrap_or_default(),
    };
    Ok(([(axum::http::header::CONTENT_TYPE, "application/octet-stream")], data).into_response())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureQuery {
    pub start: Option<i64>,
    pub end: Option<i64>,
}

/// 현재 화면/scrollback의 물리적 줄. 0부터 시작하며 끝은 포함하고 음수는 뒤에서 센다.
pub async fn capture(State(app): State<App>, p: Principal, Path(id): Path<String>, Query(query): Query<CaptureQuery>) -> ApiResult<Json<Value>> {
    let i = id.clone();
    let terminal = app.db.call(move |c|get(c,&i)).await?;
    let live = app.terminals.get(&id);
    let path = capture_path(&app,&id);
    let legacy = screen_path(&app,&id);
    let status = terminal.status.clone();
    let mut response = tokio::task::spawn_blocking(move || -> ApiResult<Value> {
        let (snapshot,source) = if let Some(live) = live {
            let screen = live.ring.lock().unwrap_or_else(|e|e.into_inner()).screen.screen().clone();
            (crate::terminal_capture::Snapshot::from_screen(screen),"live")
        } else {
            let snapshot = match std::fs::File::open(path) {
                Ok(file) => {
                    let mut raw = Vec::new();
                    file.take(crate::terminal_capture::MAX_SAVED_BYTES+1).read_to_end(&mut raw).map_err(|_|crate::terminal_capture::unavailable())?;
                    if raw.len() as u64 > crate::terminal_capture::MAX_SAVED_BYTES { return Err(crate::terminal_capture::unavailable()); }
                    let snapshot: crate::terminal_capture::Snapshot = serde_json::from_slice(&raw).map_err(|_|crate::terminal_capture::unavailable())?;
                    snapshot.validate()?;
                    Some(snapshot)
                },
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
                Err(_) => return Err(crate::terminal_capture::unavailable()),
            };
            match snapshot {
                Some(snapshot) => (snapshot,"saved"),
                None => {
                    // 새 형식 도입 전 터미널은 보존된 제한 출력으로 복원하며 정확한 화면 snapshot과 구분한다.
                    let file = std::fs::File::open(legacy).map_err(|_|crate::terminal_capture::unavailable())?;
                    let mut raw = Vec::new();
                    file.take(SCROLLBACK as u64+1).read_to_end(&mut raw).map_err(|_|crate::terminal_capture::unavailable())?;
                    if raw.len() > SCROLLBACK { return Err(crate::terminal_capture::unavailable()); }
                    let mut parser = vt100::Parser::new(terminal.rows as u16,terminal.cols as u16,crate::terminal_capture::HISTORY);
                    parser.process(&raw);
                    (crate::terminal_capture::Snapshot::from_screen(parser.screen().clone()),"legacy_output")
                }
            }
        };
        let mut result = snapshot.select(query.start,query.end);
        result["source"] = json!(source);
        result["status"] = json!(status);
        Ok(result)
    }).await.map_err(|_|crate::terminal_capture::unavailable())??;
    crate::auth::revalidate(&app,&p).await?;
    response["terminal_id"] = json!(id);
    Ok(Json(response))
}

pub async fn ticket(State(app): State<App>, principal: Principal, Path(id): Path<String>) -> ApiResult<Json<Value>> {
    let i = id.clone();
    let t = app.db.call(move |c| get(c, &i)).await?;
    if t.status != "running" || app.terminals.get(&id).is_none() {
        return Err(ApiError::conflict("not_running", "실행 중인 터미널이 아닙니다"));
    }
    let tk = app.terminals.issue_ticket(&id, principal);
    Ok(Json(json!({ "url": format!("/api/v1/terminal-ws/{tk}"), "expires_in": TICKET_TTL.as_secs() })))
}

pub async fn ws(State(app): State<App>, Path(ticket): Path<String>, up: WebSocketUpgrade) -> ApiResult<Response> {
    let (id, principal) = app.terminals.take_ticket(&ticket).ok_or_else(|| ApiError::unauthorized("만료되었거나 이미 쓴 터미널 연결 티켓입니다"))?;
    crate::auth::revalidate(&app, &principal).await?;
    let live = app.terminals.get(&id).ok_or_else(|| ApiError::conflict("not_running", "터미널이 이미 끝났습니다"))?;
    Ok(up.max_message_size(1024 * 1024).on_upgrade(move |sock| session(app, id, live, principal, sock)))
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ClientMsg {
    Input { data: String },
    Resize { cols: u16, rows: u16 },
}

/// snapshot과 구독을 같은 lock 안에서 얻는다.
fn subscribe(live: &Live) -> (broadcast::Receiver<Bytes>, Vec<u8>) {
    let r = live.ring.lock().unwrap_or_else(|e| e.into_inner());
    (live.tx.subscribe(), r.snapshot())
}

async fn session(app: App, id: String, live: Arc<Live>, principal: Principal, mut sock: WebSocket) {
    let (mut rx, snap) = subscribe(&live);
    let mut exited = live.exited.subscribe();
    let mut shutdown = app.shutdown_rx.clone();
    let invalid = crate::auth::wait_until_invalid(app.clone(), principal.clone());
    tokio::pin!(invalid);
    if crate::auth::revalidate(&app, &principal).await.is_err() {
        let _ = sock.send(Message::Close(None)).await;
        return;
    }
    if sock.send(Message::Text(json!({ "type": "hello", "id": id }).to_string().into())).await.is_err()
        || sock.send(Message::Binary(snap.into())).await.is_err()
    {
        return;
    }
    loop {
        tokio::select! {
            biased;
            _ = &mut invalid => break,
            out = rx.recv() => {
                if crate::auth::revalidate(&app, &principal).await.is_err() { break; }
                match out {
                Ok(b) => if sock.send(Message::Binary(b)).await.is_err() { break },
                // 느린 클라이언트: 놓친 조각 대신 현재 화면 전체를 다시 보낸다.
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let (nrx, snap) = subscribe(&live);
                    rx = nrx;
                    if sock.send(Message::Text(json!({ "type": "reset" }).to_string().into())).await.is_err()
                        || sock.send(Message::Binary(snap.into())).await.is_err() { break }
                }
                Err(broadcast::error::RecvError::Closed) => break,
                }
            },
            inc = sock.recv() => {
                if crate::auth::revalidate(&app, &principal).await.is_err() { break; }
                match inc {
                Some(Ok(Message::Text(t))) => match serde_json::from_str::<ClientMsg>(&t) {
                    Ok(ClientMsg::Input { data }) => {
                        let mut w = live.writer.lock().unwrap_or_else(|e| e.into_inner());
                        let _ = w.write_all(data.as_bytes()).and_then(|_| w.flush());
                    }
                    Ok(ClientMsg::Resize { cols, rows }) => {
                        let (c, r) = clamp_size(Some(cols), Some(rows));
                        if live.master.lock().unwrap_or_else(|e| e.into_inner()).resize(PtySize { rows: r, cols: c, pixel_width: 0, pixel_height: 0 }).is_err() { continue; }
                        {
                            let mut ring = live.ring.lock().unwrap_or_else(|e|e.into_inner());
                            ring.screen.screen_mut().set_size(r,c);
                            ring.dirty = true;
                        }
                        let i = id.clone();
                        let _ = app.db.call(move |db| Ok(db.execute("UPDATE terminals SET cols = ?2, rows = ?3 WHERE id = ?1", params![i, c as i64, r as i64])?)).await;
                    }
                    Err(_) => {}
                },
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
                }
            },
            code = async { exited.wait_for(|v| v.is_some()).await.ok().and_then(|v| *v) } => {
                if crate::auth::revalidate(&app, &principal).await.is_err() { break; }
                // 남은 출력을 흘려보낸 뒤 종료를 알린다.
                while let Ok(b) = rx.try_recv() {
                    let _ = sock.send(Message::Binary(b)).await;
                }
                let _ = sock.send(Message::Text(json!({ "type": "exit", "code": code }).to_string().into())).await;
                break;
            }
            _ = async { let _ = shutdown.wait_for(|v| *v).await; } => break,
        }
    }
    let _ = sock.send(Message::Close(None)).await;
}

/// 주기적으로 화면을 파일에 저장한다(비정상 종료 대비).
pub fn spawn_saver(app: App) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut rx = app.shutdown_rx.clone();
        loop {
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(2)) => {
                    let saving = app.clone();
                    if tokio::task::spawn_blocking(move || {
                        for (id,live) in saving.terminals.all() { save_screen(&saving,&id,&live); }
                    }).await.is_err() { tracing::warn!("터미널 화면 저장 작업 실패"); }
                }
                _ = rx.changed() => break,
            }
        }
    })
}

/// 시작 시: 이전 프로세스의 터미널은 서버와 함께 끝났다.
pub fn recover_on_start(c: &Connection, now: &str) -> ApiResult<usize> {
    Ok(c.execute(
        "UPDATE terminals SET status = 'lost', reason = '서버가 재시작되어 프로세스가 종료되었습니다. 화면만 복원됩니다', ended_at = ?1, revision = revision + 1 \
         WHERE status = 'running'",
        params![now],
    )?)
}

/// 종료 시: 화면을 저장하고 프로세스를 끝낸다.
pub async fn stop_all(app: &App) {
    let all = app.terminals.all();
    for (id, live) in &all {
        save_screen(app, id, live);
        let i = id.clone();
        let _ = app
            .db
            .call(move |c| Ok(c.execute("UPDATE terminals SET reason = '서버 종료' WHERE id = ?1 AND status = 'running'", params![i])?))
            .await;
        let _ = live.killer.lock().unwrap_or_else(|e| e.into_inner()).kill();
    }
    for (_, live) in all {
        let mut rx = live.exited.subscribe();
        let _ = tokio::time::timeout(Duration::from_secs(3), rx.wait_for(|v| v.is_some())).await;
    }
}
