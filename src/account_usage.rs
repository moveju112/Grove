//! 공식 CLI 출력만 사용하는 계정 한도. OAuth 자격을 직접 읽거나 비공개 API를 호출하지 않는다.
use crate::{App, auth::Principal, error::ApiResult};
use axum::{Json, extract::State, response::{IntoResponse, Response}};
use serde::Serialize;
use serde_json::Value;
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const CLAUDE_USAGE_TTL: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, Debug, Serialize, ts_rs::TS)]
pub struct AccountUsageLimit {
    pub label: String,
    pub remaining_percent: Option<f64>,
    pub remaining: Option<String>,
    pub resets_at: Option<String>,
    /// 한 모델에만 걸리는 한도(예: Claude Fable 주간)의 모델 이름. 계정 공용 한도에는 없다.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub model: Option<String>,
}

#[derive(Clone, Debug, Serialize, ts_rs::TS)]
pub struct AccountUsage {
    pub protocol: String,
    pub name: String,
    /// available | unsupported | authentication_required | unavailable | rate_limited
    pub status: String,
    pub limits: Vec<AccountUsageLimit>,
    pub checked_at: String,
}

#[derive(Clone, Serialize, ts_rs::TS)]
pub struct AccountUsageReport {
    pub accounts: Vec<AccountUsage>,
}

#[derive(Default)]
pub struct Cache {
    codex: Arc<Entry>,
    claude: Arc<Entry>,
    /// 실행이 한도 오류로 거절된 계정과 다시 시도할 시각. 조회 캐시가 따라오기 전까지 보조 작업을 대체 모델로 보낸다.
    blocked: std::sync::Mutex<std::collections::HashMap<String, Instant>>,
}

#[derive(Default)]
struct Entry {
    value: Mutex<Option<(Instant, AccountUsage)>>,
    refresh: Arc<tokio::sync::Mutex<()>>,
}

impl Entry {
    fn snapshot(&self) -> Option<(Instant, AccountUsage)> {
        self.value.lock().expect("account usage cache").clone()
    }

    async fn read(&self, load: impl Future<Output = AccountUsage>) -> AccountUsage {
        // 여러 기기와 보조 작업의 동시 조회도 공급자 요청 한 번으로 합친다.
        let _refresh = self.refresh.lock().await;
        self.refresh_if_expired(load).await
    }

    async fn read_for_display(self: &Arc<Self>, load: impl Future<Output = AccountUsage> + Send + 'static) -> AccountUsage {
        let Some((until, usage)) = self.snapshot() else { return self.read(load).await; };
        // 화면은 이전 값을 즉시 표시하고, 첫 요청만 만료된 캐시의 갱신을 시작한다.
        if until <= Instant::now() && let Ok(refresh) = self.refresh.clone().try_lock_owned() {
            let entry = self.clone();
            tokio::spawn(async move {
                let _refresh = refresh;
                entry.refresh_if_expired(load).await;
            });
        }
        usage
    }

    async fn refresh_if_expired(&self, load: impl Future<Output = AccountUsage>) -> AccountUsage {
        if let Some((_, usage)) = self.snapshot().filter(|(until, _)| *until > Instant::now()) {
            return usage;
        }
        let usage = load.await;
        // 탭·기기·수동 새로고침과 무관하게 `/usage` 요청의 빈도를 제한한다.
        let ttl = if usage.protocol == "claude_code" && usage.status != "authentication_required" {
            CLAUDE_USAGE_TTL
        } else { Duration::from_secs(60) };
        *self.value.lock().expect("account usage cache") = Some((Instant::now() + ttl, usage.clone()));
        usage
    }
}

impl Cache {
    pub(crate) fn block(&self, account: &str, ttl: Duration) {
        self.blocked.lock().unwrap_or_else(|e| e.into_inner()).insert(account.into(), Instant::now() + ttl);
    }

    pub(crate) fn is_blocked(&self, account: &str) -> bool {
        let mut blocked = self.blocked.lock().unwrap_or_else(|e| e.into_inner());
        blocked.retain(|_, until| *until > Instant::now());
        blocked.contains_key(account)
    }

    fn entry(&self, protocol: &str) -> &Arc<Entry> {
        if protocol == "codex_cli" { &self.codex } else { &self.claude }
    }

    pub async fn clear(&self, protocol: &str) {
        let entry = self.entry(protocol);
        let _refresh = entry.refresh.lock().await;
        *entry.value.lock().expect("account usage cache") = None;
    }

    pub(crate) async fn read(&self, protocol: &str, now: &str) -> AccountUsage {
        self.entry(protocol).read(load_usage(protocol, now)).await
    }

    async fn read_for_display(&self, protocol: &str, now: &str) -> AccountUsage {
        let entry = self.entry(protocol);
        let protocol = protocol.to_owned();
        let now = now.to_owned();
        entry.read_for_display(async move { load_usage(&protocol, &now).await }).await
    }
}

async fn load_usage(protocol: &str, now: &str) -> AccountUsage {
    let started = Instant::now();
    let result = if protocol == "codex_cli" {
        crate::provider::cli::account_limits().await.and_then(|value| codex_limits(&value))
    } else {
        read_claude().await
    };
    let (limits, status) = match result {
        Ok(limits) if !limits.is_empty() => (limits, "available"),
        Ok(_) | Err("unsupported") => (vec![], "unsupported"),
        Err("authentication_required") => (vec![], "authentication_required"),
        Err("rate_limited") => (vec![], "rate_limited"),
        Err(reason) => {
            tracing::warn!(account = protocol, reason, elapsed_ms = started.elapsed().as_millis() as u64, "계정 사용량 조회 실패");
            (vec![], "unavailable")
        }
    };
    AccountUsage {
        protocol: protocol.into(),
        name: if protocol == "codex_cli" { "Codex" } else { "Claude" }.into(),
        status: status.into(), limits, checked_at: now.into(),
    }
}

/// 활성 프로필이 있는 CLI 계정. Codex OAuth는 Codex CLI 계정 한도를 공유한다.
pub(crate) fn account_protocols(c: &rusqlite::Connection) -> ApiResult<Vec<String>> {
    let mut statement = c.prepare("SELECT DISTINCT CASE WHEN protocol='codex_oauth' THEN 'codex_cli' ELSE protocol END AS account_protocol
        FROM model_profiles WHERE enabled=1 AND deleted_at IS NULL AND protocol IN ('codex_cli','codex_oauth','claude_code') ORDER BY account_protocol")?;
    Ok(statement.query_map([], |row| row.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?)
}

pub async fn get(State(app): State<App>, _p: Principal) -> ApiResult<Response> {
    let protocols = app.db.call(|c| account_protocols(c)).await?;
    let now = app.now();
    let mut accounts = futures_util::future::join_all(protocols.iter().map(|protocol| app.account_usage.read_for_display(protocol, &now))).await;
    // 실행이 로그인 거절로 실패한 계정은 한도 조회가 다른 이유로 실패해도 로그인이 필요하다고 표시한다.
    let signed_out = app.db.call(|c| crate::agent_auth_watch::signed_out(c)).await.unwrap_or_default();
    for account in accounts.iter_mut().filter(|account| account.status != "available" && signed_out.contains(&account.protocol)) {
        account.status = "authentication_required".into();
        account.limits.clear();
    }
    Ok(([("cache-control", "no-store")], Json(AccountUsageReport { accounts })).into_response())
}

fn percent(value: &Value) -> Result<f64, &'static str> {
    value.as_f64().filter(|value| value.is_finite() && *value >= 0.0)
        .map(|value| (100.0 - value).clamp(0.0, 100.0)).ok_or("invalid")
}

fn timestamp(value: &Value) -> Result<Option<String>, &'static str> {
    if value.is_null() { return Ok(None); }
    let time = value.as_i64().and_then(|value| time::OffsetDateTime::from_unix_timestamp(value).ok()).ok_or("invalid")?;
    Ok(Some(crate::util::fmt_time(time)))
}

fn window_name(minutes: Option<u64>, fallback: &str) -> String {
    match minutes {
        Some(10080) => "주간".into(),
        Some(minutes) if minutes > 0 && minutes % 1440 == 0 => format!("{}일", minutes / 1440),
        Some(minutes) if minutes > 0 && minutes % 60 == 0 => format!("{}시간", minutes / 60),
        Some(minutes) => format!("{minutes}분"),
        None => fallback.into(),
    }
}

fn safe_label(value: Option<&str>) -> String {
    value.unwrap_or_default().chars().filter(|c| !c.is_control()).take(80).collect()
}

pub(crate) fn codex_limits(value: &Value) -> Result<Vec<AccountUsageLimit>, &'static str> {
    let mut limits = Vec::new();
    let buckets: Vec<(&str, &Value)> = match value["rateLimitsByLimitId"].as_object().filter(|map| !map.is_empty()) {
        Some(map) => map.iter().map(|(key, value)| (key.as_str(), value)).collect(),
        None => vec![("codex", value.get("rateLimits").ok_or("invalid")?)],
    };
    for (key, bucket) in buckets {
        if !bucket.is_object() { return Err("invalid"); }
        let name = if key == "codex" { String::new() }
            else { safe_label(bucket["limitName"].as_str().or(Some(key))) };
        let label = |suffix: &str| if name.is_empty() { suffix.to_string() } else { format!("{name} {suffix}") };
        for (field, fallback) in [("primary", "단기"), ("secondary", "장기")] {
            let window = &bucket[field];
            if window.is_null() { continue; }
            limits.push(AccountUsageLimit {
                label: label(&window_name(window["windowDurationMins"].as_u64(), fallback)),
                remaining_percent: Some(percent(&window["usedPercent"])?),
                remaining: None, resets_at: timestamp(&window["resetsAt"])?, model: None,
            });
        }
        let individual = &bucket["individualLimit"];
        if !individual.is_null() {
            let remaining = individual["remainingPercent"].as_f64().filter(|v| v.is_finite()).ok_or("invalid")?;
            limits.push(AccountUsageLimit { label: label("개인 한도"), remaining_percent: Some(remaining.clamp(0.0, 100.0)),
                remaining: None, resets_at: timestamp(&individual["resetsAt"])?, model: None });
        }
        let credits = &bucket["credits"];
        if credits["unlimited"] == true {
            limits.push(AccountUsageLimit { label: label("크레딧"), remaining_percent: None, remaining: Some("무제한".into()), resets_at: None, model: None });
        } else if let Some(balance) = credits["balance"].as_str() {
            // 숫자만 반환한다. 공급자 원문을 임의의 UI 문자열로 전달하지 않는다.
            let number = balance.parse::<f64>().ok().filter(|v| v.is_finite() && *v >= 0.0).ok_or("invalid")?;
            limits.push(AccountUsageLimit { label: label("크레딧"), remaining_percent: None, remaining: Some(number.to_string()), resets_at: None, model: None });
        }
    }
    Ok(limits)
}

async fn read_claude() -> Result<Vec<AccountUsageLimit>, &'static str> {
    let report = crate::provider::cli::claude_usage::read(std::path::Path::new("claude")).await?;
    claude_limits(&report)
}

fn claude_limits(report: &Value) -> Result<Vec<AccountUsageLimit>, &'static str> {
    let rows = report["rate_limits"]["limits"].as_array().ok_or("rate_limits_missing")?;
    let mut limits = Vec::new();
    // 계정 공용 5시간·주간 창을 먼저 두고, 모델 전용 주간 한도는 모델 이름과 함께 뒤에 둔다.
    // 제품(surface) 전용 한도는 사용하지 않는다.
    for (kind, label) in [("session", "5시간"), ("weekly_all", "주간")] {
        if let Some(limit) = rows.iter().filter(|row| row["kind"] == kind && row["scope"].is_null())
            .find_map(|row| claude_limit(row, label.into(), None)) { limits.push(limit); }
    }
    for row in rows.iter().filter(|row| row["kind"] == "weekly_scoped" && row["scope"]["surface"].is_null()) {
        let name = safe_label(row["scope"]["model"]["display_name"].as_str());
        let name = name.trim();
        if name.is_empty() || limits.iter().any(|limit| limit.model.as_deref() == Some(name)) { continue; }
        if let Some(limit) = claude_limit(row, format!("{name} 주간"), Some(name.into())) { limits.push(limit); }
    }
    Ok(limits)
}

/// 사용률이나 초기화 시각이 잘못된 행은 0%·초기화 없음으로 꾸미지 않고 버린다.
fn claude_limit(row: &Value, label: String, model: Option<String>) -> Option<AccountUsageLimit> {
    let used = row["percent"].as_f64().filter(|v| (0.0..=100.0).contains(v))?;
    let resets_at = match &row["resets_at"] {
        Value::Null => None,
        value => {
            let time = value.as_str().and_then(crate::util::parse_time)?;
            Some(crate::util::fmt_time(time.to_offset(time::UtcOffset::UTC)))
        }
    };
    Some(AccountUsageLimit { label, remaining_percent: Some(100.0 - used), remaining: None, resets_at, model })
}

#[cfg(test)]
#[path = "account_usage_tests.rs"]
mod tests;
