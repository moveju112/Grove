//! 서버 CLI 계정의 로그인 만료 임박과 로그아웃·인증 거절을 감시해 상태가 바뀔 때 한 번씩 알린다.
//! 마지막 관측은 `agent_auth_alerts`에 남겨 재시작 뒤에도 같은 알림을 되풀이하지 않는다. 계정 정보·인증 원문은 저장하지 않는다.
use crate::{App, agent_auth::CliLogin, auth::Principal, error::ApiResult};
use axum::{Json, extract::State, response::{IntoResponse, Response}};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::json;
use std::time::Duration;
use time::OffsetDateTime;
use tokio::task::JoinHandle;

/// 로그인 만료를 미리 알리는 기간.
const WARN: time::Duration = time::Duration::days(3);
/// 주기 확인 간격. 인증 상태 조회·로그인 완료·실행 거절 때는 바로 반영한다.
const INTERVAL: Duration = Duration::from_secs(30 * 60);
/// 서버 시작 직후의 CLI 실행을 미룬다.
const FIRST_CHECK: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Alert {
    SignedIn,
    Expiring,
    SignedOut,
    /// 공식 CLI는 로그인으로 보고하지만 실행이 인증 오류로 거절됐다(토큰 폐기 등).
    Rejected,
}

impl Alert {
    fn as_str(self) -> &'static str {
        match self {
            Self::SignedIn => "signed_in",
            Self::Expiring => "expiring",
            Self::SignedOut => "signed_out",
            Self::Rejected => "rejected",
        }
    }
    fn parse(value: &str) -> Option<Self> {
        [Self::SignedIn, Self::Expiring, Self::SignedOut, Self::Rejected].into_iter().find(|alert| alert.as_str() == value)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Seen {
    /// 공식 CLI가 로그인으로 보고했다. recovered: 인증 거절 뒤 Grove 로그인이 끝났거나 그 계정의 턴이 완료됐다.
    SignedIn { expires_at: Option<String>, recovered: bool },
    SignedOut,
    Rejected { expires_at: Option<String> },
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Record {
    alert: Alert,
    expires_at: Option<String>,
}

/// 다음 기록과 알림 여부. None이면 기록을 바꾸지 않는다. 알림은 상태가 바뀔 때만 보낸다.
fn next(prev: Option<&Record>, seen: &Seen, now: OffsetDateTime) -> Option<(Record, bool)> {
    let record = match seen {
        Seen::SignedOut => Record { alert: Alert::SignedOut, expires_at: None },
        // 로그아웃으로 이미 알린 계정의 실행 실패는 같은 원인이다.
        Seen::Rejected { .. } if prev.is_some_and(|p| p.alert == Alert::SignedOut) => return None,
        Seen::Rejected { expires_at } => Record { alert: Alert::Rejected, expires_at: expires_at.clone() },
        // 거절된 로그인은 공식 CLI가 같은 로그인을 보고하는 동안 유지한다. 다시 로그인하면 만료 시각이 바뀐다.
        Seen::SignedIn { expires_at, recovered: false }
            if prev.is_some_and(|p| p.alert == Alert::Rejected && p.expires_at == *expires_at) => return None,
        Seen::SignedIn { expires_at, .. } => {
            let soon = expires_at.as_deref().and_then(crate::util::parse_time).is_some_and(|at| at - now <= WARN);
            Record { alert: if soon { Alert::Expiring } else { Alert::SignedIn }, expires_at: expires_at.clone() }
        }
    };
    if prev == Some(&record) { return None; }
    let before = prev.map(|p| p.alert);
    let notify = before != Some(record.alert) && match record.alert {
        Alert::Expiring => true,
        Alert::SignedOut | Alert::Rejected => !matches!(before, Some(Alert::SignedOut | Alert::Rejected)),
        Alert::SignedIn => false,
    };
    Some((record, notify))
}

/// 로그인을 공유하는 계정 단위. Codex OAuth 연결은 Codex CLI 로그인을 쓴다.
fn account(protocol: &str) -> Option<&'static str> {
    match protocol {
        "claude_code" => Some("claude_code"),
        "codex_cli" | "codex_oauth" => Some("codex_cli"),
        _ => None,
    }
}

fn name(protocol: &str) -> &'static str {
    if protocol == "claude_code" { "Claude Code" } else { "Codex" }
}

fn message(protocol: &str, record: &Record, now: OffsetDateTime) -> (String, String) {
    let name = name(protocol);
    if record.alert != Alert::Expiring {
        return (format!("{name} 로그인 필요"), "로그인이 풀려 새 요청을 실행할 수 없어요. Grove에서 다시 로그인하세요.".into());
    }
    let left = record.expires_at.as_deref().and_then(crate::util::parse_time).map(|at| (at - now).whole_seconds());
    let when = match left {
        Some(seconds) if seconds > 86_400 => format!("{}일 안에", (seconds + 86_399) / 86_400),
        Some(seconds) if seconds > 0 => "하루 안에".into(),
        _ => "곧".into(),
    };
    (format!("{name} 로그인 만료 예정"), format!("{when} 로그인이 만료돼요. Grove에서 다시 로그인하세요."))
}

/// 거절 기록 뒤 같은 계정의 턴이 완료됐으면 인증이 다시 통한 것이다.
fn completed_since(c: &Connection, protocol: &str, since: &str) -> rusqlite::Result<bool> {
    c.query_row(
        "SELECT EXISTS(SELECT 1 FROM turns t JOIN model_profiles p ON p.id=t.profile_id \
         WHERE (p.protocol=?1 OR (?1='codex_cli' AND p.protocol='codex_oauth')) AND t.status='completed' AND t.updated_at>?2)",
        params![protocol, since], |row| row.get(0))
}

/// 관측을 기록하고 현재 상태와 변경 여부를 돌려준다. 연결된 CLI 계정이 아니면 기록하지 않는다.
fn record(c: &mut Connection, now: &str, protocol: &str, seen: &Seen, quiet: bool) -> ApiResult<Option<(Alert, bool)>> {
    let tx = c.transaction()?;
    if !crate::account_usage::account_protocols(&tx)?.iter().any(|item| item == protocol) { return Ok(None); }
    let prev = tx.query_row("SELECT state, expires_at, updated_at, notified FROM agent_auth_alerts WHERE protocol=?1", [protocol],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, String>(2)?, row.get::<_, bool>(3)?))).optional()?
        .and_then(|(state, expires_at, at, notified)| Some((Record { alert: Alert::parse(&state)?, expires_at }, at, notified)));
    let mut seen = seen.clone();
    if let (Some((prev, since, _)), Seen::SignedIn { recovered, .. }) = (&prev, &mut seen)
        && prev.alert == Alert::Rejected && !*recovered {
        *recovered = completed_since(&tx, protocol, since)?;
    }
    let Some((record, notify)) = next(prev.as_ref().map(|(record, _, _)| record), &seen, crate::util::parse_time(now).unwrap_or_else(OffsetDateTime::now_utc)) else {
        return Ok(Some((prev.map_or(Alert::SignedIn, |(record, _, _)| record.alert), false)));
    };
    // 알리지 않은 전환(만료 시각 이동·거절에서 로그아웃)은 앞서 알렸는지를 이어받는다.
    let notified = if notify { !quiet } else { prev.as_ref().is_some_and(|(_, _, notified)| *notified) };
    tx.execute("INSERT INTO agent_auth_alerts(protocol, state, expires_at, notified, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(protocol) DO UPDATE SET state=excluded.state, expires_at=excluded.expires_at, notified=excluded.notified, updated_at=excluded.updated_at",
        params![protocol, record.alert.as_str(), record.expires_at, notified, now])?;
    if notify && !quiet {
        let (title, body) = message(protocol, &record, crate::util::parse_time(now).unwrap_or_else(OffsetDateTime::now_utc));
        let notification = crate::notifications::push(&tx, now, "agent_auth", &title, &body, None, None, Some(protocol))?;
        crate::web_push::enqueue_account(&tx, now, &notification.id, protocol, record.alert == Alert::Expiring, &body)?;
    }
    crate::events::append(&tx, now, "agent_auth.changed", None, None, &json!({ "protocol": protocol, "state": record.alert.as_str() }))?;
    tx.commit()?;
    Ok(Some((record.alert, true)))
}

async fn observe(app: &App, protocol: &str, seen: Seen, quiet: bool) -> Option<Alert> {
    let protocol = protocol.to_owned();
    let now = app.now();
    match app.db.call(move |c| record(c, &now, &protocol, &seen, quiet)).await {
        Ok(Some((alert, changed))) => {
            if changed { app.notify_events().await; }
            Some(alert)
        }
        Ok(None) => None,
        Err(error) => {
            tracing::warn!(code = %error.code, "계정 인증 알림 상태를 기록하지 못했습니다");
            None
        }
    }
}

/// 인증 상태 화면·로그아웃이 확인한 CLI 로그인을 반영한다. 실행이 인증 오류로 거절된 계정은 로그인이 필요하다고 본다.
/// quiet: 사용자가 직접 로그아웃했으므로 상태만 맞추고 알리지 않는다.
pub(crate) async fn observe_login(app: &App, protocol: &str, login: CliLogin, quiet: bool) -> bool {
    let authenticated = login.authenticated;
    let seen = if authenticated { Seen::SignedIn { expires_at: login.expires_at, recovered: false } } else { Seen::SignedOut };
    // 로그아웃도 기록해야 하므로 로그인 여부와 상관없이 먼저 반영한다.
    let observed = observe(app, protocol, seen, quiet).await;
    authenticated && observed != Some(Alert::Rejected)
}

/// 공식 CLI의 인증 상태를 확인해 반영한다. 확인하지 못하면 기록을 바꾸지 않는다.
pub(crate) async fn check(app: &App, protocol: &str, recovered: bool) {
    let Ok(Some(login)) = crate::agent_auth::cli_login(protocol).await else { return };
    let seen = if login.authenticated { Seen::SignedIn { expires_at: login.expires_at, recovered } } else { Seen::SignedOut };
    observe(app, protocol, seen, false).await;
}

/// 실행이 인증 오류로 거절되면 공식 CLI 상태를 다시 확인해 로그아웃 또는 인증 거절로 알린다.
pub fn note_failure(app: &App, protocol: &str, code: &str) {
    if code != "auth_failed" { return; }
    let Some(protocol) = account(protocol) else { return };
    let app = app.clone();
    tokio::spawn(async move {
        let seen = match crate::agent_auth::cli_login(protocol).await {
            Ok(Some(CliLogin { authenticated: false, .. })) => Seen::SignedOut,
            Ok(Some(login)) => Seen::Rejected { expires_at: login.expires_at },
            _ => return,
        };
        observe(&app, protocol, seen, false).await;
    });
}

/// 연결을 모두 지우거나 끈 계정의 기록을 지운다. 다시 연결하면 새로 확인한 상태부터 알린다.
pub(crate) fn forget_disconnected(c: &Connection) -> ApiResult<()> {
    let active = crate::account_usage::account_protocols(c)?;
    c.execute("DELETE FROM agent_auth_alerts WHERE protocol NOT IN (SELECT value FROM json_each(?1))", [serde_json::to_string(&active)?])?;
    Ok(())
}

/// 인증이 거절됐거나 로그아웃된 CLI 계정. 사용량 조회가 다른 이유로 실패해도 로그인이 필요하다고 표시한다.
pub(crate) fn signed_out(c: &Connection) -> ApiResult<Vec<String>> {
    let mut statement = c.prepare("SELECT protocol FROM agent_auth_alerts WHERE state IN ('signed_out','rejected')")?;
    Ok(statement.query_map([], |row| row.get(0))?.collect::<Result<_, _>>()?)
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct AgentAuthAlert {
    pub protocol: String,
    /// `expiring`·`signed_out`·`rejected`. 로그인 상태와 직접 로그아웃한 상태는 목록에 넣지 않는다.
    pub state: String,
    pub expires_at: Option<String>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
pub struct AgentAuthAlerts {
    pub items: Vec<AgentAuthAlert>,
}

fn alerts(c: &Connection) -> ApiResult<Vec<AgentAuthAlert>> {
    let active = crate::account_usage::account_protocols(c)?;
    let mut statement = c.prepare("SELECT protocol, state, expires_at FROM agent_auth_alerts WHERE state!='signed_in' AND notified=1 ORDER BY protocol")?;
    let rows = statement.query_map([], |row| Ok(AgentAuthAlert { protocol: row.get(0)?, state: row.get(1)?, expires_at: row.get(2)? }))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows.into_iter().filter(|alert| active.contains(&alert.protocol)).collect())
}

/// 마지막으로 기록한 상태만 읽는다. CLI를 실행하지 않는다.
pub async fn list(State(app): State<App>, _p: Principal) -> ApiResult<Response> {
    let items = app.db.call(|c| alerts(c)).await?;
    Ok(([("cache-control", "no-store")], Json(AgentAuthAlerts { items })).into_response())
}

pub fn spawn(app: App) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut shutdown = app.shutdown_rx.clone();
        let mut wait = FIRST_CHECK;
        loop {
            tokio::select! {
                _ = tokio::time::sleep(wait) => {}
                _ = shutdown.changed() => break,
            }
            wait = INTERVAL;
            let protocols = app.db.call(|c| crate::account_usage::account_protocols(c)).await.unwrap_or_default();
            for protocol in protocols { check(&app, &protocol, false).await; }
        }
    })
}

#[cfg(test)]
#[path = "agent_auth_watch_tests.rs"]
mod tests;
