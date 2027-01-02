//! 최근 항목(RECENT/RECENCY)·기기별 분할 배치(LAYOUT/PANE).

use crate::App;
use crate::auth::Principal;
use crate::error::{ApiError, ApiResult};
use crate::events;
use crate::idem;
use crate::util::parse_time;
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

// ---------------- 최근 항목 ----------------

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct RecentItem {
    pub id: String,
    pub kind: String,
    pub project_id: String,
    pub project_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub project_icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon_color: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon_photo_sha256: Option<String>,
    pub resource_id: String,
    pub title: String,
    pub last_access_at: String,
    pub pinned: bool,
    pub hidden: bool,
    #[ts(type = "unknown")]
    pub view_state: Value,
    pub revision: i64,
    /// 서버 상태로 계산한 값: active | queued | running | awaiting_approval | awaiting_input | completed | failed | interrupted | cancelled | unknown_result | archived | missing | project_unavailable
    pub status: String,
    pub unread: bool,
    /// 가장 최근의 유효한 턴이 성공한 경우의 ID. 완료 확인은 메시지 읽음과 별개다.
    pub completed_turn_id: Option<String>,
    pub completion_unread: bool,
    /// 대화의 마지막 사용자 메시지 시각(되돌린 메시지와 Canopy가 보낸 요청 제외). 다른 종류는 없음.
    pub last_user_message_at: Option<String>,
    /// 정렬·시간 범위·경과 표시 기준: 대화는 마지막 사용자 메시지나 확정 답변 중 늦은 시각(Canopy가 맡긴 턴 제외, 없으면 생성 시각), 다른 자원은 마지막 접근 시각.
    pub last_activity_at: String,
}

const RCOLS: &str = "r.id, r.kind, r.project_id, p.name, r.resource_id, r.title, r.last_access_at, r.pinned, r.hidden, r.view_state, r.revision, \
    p.archived_at, p.root_path, s.id, s.archived_at, s.last_message_seq, \
    (SELECT CASE WHEN t.status IN ('running','awaiting_approval') \
        AND EXISTS (SELECT 1 FROM tool_calls q WHERE q.session_id = s.id AND q.turn_id = t.id AND q.status = 'awaiting_input') \
        AND NOT EXISTS (SELECT 1 FROM tool_calls a WHERE a.session_id = s.id AND a.turn_id = t.id AND a.status = 'pending_approval') \
        THEN 'awaiting_input' ELSE t.status END \
        FROM turns t WHERE t.session_id = s.id AND t.status IN ('queued','running','awaiting_approval')), \
    (SELECT COUNT(*) FROM tool_calls c WHERE c.session_id = s.id AND c.status = 'pending_approval'), \
    (SELECT COUNT(*) FROM tool_calls c WHERE c.session_id = s.id AND c.status = 'unknown' AND c.reviewed_at IS NULL), \
    COALESCE(s.title, r.title), r.hidden_at, \
    (SELECT m.created_at FROM messages m WHERE m.session_id = s.id AND m.role = 'user' AND m.rewound_at IS NULL \
        AND NOT (EXISTS (SELECT 1 FROM main_jobs j WHERE j.turn_id = m.turn_id) AND EXISTS (SELECT 1 FROM message_history h WHERE h.id = m.id \
            AND (json_extract(h.content, '$.source.kind') = 'main' OR EXISTS (SELECT 1 FROM main_jobs j WHERE j.id = json_extract(h.content, '$.source.followup_id'))))) ORDER BY m.seq DESC LIMIT 1), \
    COALESCE((SELECT m.created_at FROM messages m WHERE m.session_id = s.id AND m.rewound_at IS NULL \
        AND ((m.role = 'user' AND NOT (EXISTS (SELECT 1 FROM main_jobs j WHERE j.turn_id = m.turn_id) AND EXISTS (SELECT 1 FROM message_history h WHERE h.id = m.id \
            AND (json_extract(h.content, '$.source.kind') = 'main' OR EXISTS (SELECT 1 FROM main_jobs j WHERE j.id = json_extract(h.content, '$.source.followup_id')))))) \
            OR (m.role = 'assistant' AND m.history_has_text=1 AND NOT EXISTS (SELECT 1 FROM main_jobs j WHERE j.turn_id = m.turn_id))) \
        ORDER BY m.seq DESC LIMIT 1), s.created_at, r.last_access_at), \
    recent_turn.status, recent_turn.id, recent_request.seq, p.icon, p.icon_color, p.icon_photo_sha256, \
    EXISTS (SELECT 1 FROM main_jobs j WHERE j.turn_id = recent_turn.id)";

/// 사용자가 직접 말한 대화. Canopy가 진행 중인 일에 합친 말(합치기 ID가 맡긴 일의 ID)은 직접 말한 것으로 보지 않는다. Canopy가 맡긴 적 있는 대화는 사용자가 그 대화에 직접 보낸 메시지가 있을 때만 해당한다.
const DIRECT: &str = " AND (NOT EXISTS (SELECT 1 FROM main_jobs j WHERE j.session_id = s.id) \
    OR EXISTS (SELECT 1 FROM message_history m WHERE m.session_id = s.id AND m.role = 'user' AND m.rewound_at IS NULL \
        AND COALESCE(json_extract(m.content, '$.source.kind'), 'steer') IN ('steer', 'retry', 'continue') \
        AND NOT EXISTS (SELECT 1 FROM main_jobs j WHERE j.id = json_extract(m.content, '$.source.followup_id'))))";

const RFROM: &str = "FROM recent_items r JOIN projects p ON p.id = r.project_id \
    LEFT JOIN sessions s ON r.kind = 'session' AND s.id = r.resource_id \
    LEFT JOIN turns recent_turn ON recent_turn.id = ( \
        SELECT t.id FROM turns t JOIN messages request ON request.id = t.request_message_id \
        WHERE t.session_id = s.id AND request.rewound_at IS NULL \
        ORDER BY request.seq DESC, t.created_at DESC, t.id DESC LIMIT 1) \
    LEFT JOIN messages recent_request ON recent_request.id = recent_turn.request_message_id";

fn recent_from_row(r: &Row) -> rusqlite::Result<RecentItem> {
    let kind: String = r.get(1)?;
    let view: String = r.get(9)?;
    let view_state: Value = serde_json::from_str(&view).unwrap_or(json!({}));
    let project_archived: Option<String> = r.get(11)?;
    let root: String = r.get(12)?;
    let sid: Option<String> = r.get(13)?;
    let s_archived: Option<String> = r.get(14)?;
    let last_seq: Option<i64> = r.get(15)?;
    let active: Option<String> = r.get(16)?;
    let pending: i64 = r.get(17)?;
    let unknown: i64 = r.get(18)?;
    let last_turn_status: Option<String> = r.get(23)?;
    let last_turn_id: Option<String> = r.get(24)?;
    let last_request_seq: Option<i64> = r.get(25)?;
    let status = if project_archived.is_some() || !std::path::Path::new(&root).is_dir() {
        "project_unavailable"
    } else if kind == "session" && sid.is_none() {
        "missing"
    } else if s_archived.is_some() {
        "archived"
    } else if pending > 0 || active.as_deref() == Some("awaiting_approval") {
        "awaiting_approval"
    } else if active.as_deref() == Some("awaiting_input") {
        "awaiting_input"
    } else if active.as_deref() == Some("queued") {
        "queued"
    } else if active.is_some() {
        "running"
    } else if unknown > 0 {
        "unknown_result"
    } else {
        last_turn_status.as_deref()
            .filter(|status| matches!(*status, "completed" | "failed" | "interrupted" | "cancelled"))
            .unwrap_or("active")
    };
    let seen = view_state.get("last_seen_seq").and_then(Value::as_i64).unwrap_or(0);
    let completed_seen = view_state.get("last_seen_completed_seq").and_then(Value::as_i64).unwrap_or(0);
    let completion_unread = status == "completed" && last_request_seq.is_some_and(|seq| seq > completed_seen);
    let completed_turn_id = (status == "completed").then_some(last_turn_id).flatten();
    let last_access: String = r.get(6)?;
    let hidden_at: Option<String> = r.get(20)?;
    let last_user: Option<String> = r.get(21)?;
    // 원본 최근 탭처럼 숨긴 뒤 새 사용자 메시지가 오면 다시 보인다. 숨긴 시각이 없는 이전 숨김은 유지한다.
    let revived = hidden_at.as_deref().and_then(parse_time).zip(last_user.as_deref().and_then(parse_time)).is_some_and(|(h, m)| m > h);
    let hidden: bool = r.get::<_, bool>(8)? && !revived;
    Ok(RecentItem {
        id: r.get(0)?,
        kind,
        project_id: r.get(2)?,
        project_name: r.get(3)?,
        project_icon: r.get(26)?,
        icon_color: r.get(27)?,
        icon_photo_sha256: r.get(28)?,
        resource_id: r.get(4)?,
        title: r.get(19)?,
        last_activity_at: r.get(22)?,
        last_access_at: last_access,
        pinned: r.get(7)?,
        hidden,
        view_state,
        revision: r.get(10)?,
        status: status.into(),
        unread: last_seq.is_some_and(|s| s > seen),
        completed_turn_id,
        completion_unread,
        last_user_message_at: last_user,
    })
}

fn get_recent(conn: &Connection, id: &str) -> ApiResult<RecentItem> {
    conn.query_row(&format!("SELECT {RCOLS} {RFROM} WHERE r.id = ?1 AND r.kind = 'session'"), params![id], recent_from_row)
        .optional()?
        .ok_or_else(|| ApiError::not_found("최근 항목이 없습니다"))
}

#[derive(Deserialize)]
pub struct Touch {
    pub kind: String,
    pub project_id: String,
    pub resource_id: String,
    pub title: Option<String>,
    pub view_state: Option<Value>,
    pub seen_completed_turn_id: Option<String>,
    /// 읽음·화면 위치 갱신은 false로 보내며, 명시적으로 다시 열 때만 숨김을 해제한다.
    pub reopen: Option<bool>,
}

fn validate_view_state(v: &Value) -> ApiResult<()> {
    if !v.is_object() || v.to_string().len() > 16 * 1024 {
        return Err(ApiError::invalid("view_state는 16KiB 이하 객체여야 합니다"));
    }
    Ok(())
}

/// 다른 화면(메인 대화)에서 이미 읽은 턴까지만 읽음으로 전진시킨다. 뒤에 온 메시지는 안 읽음으로 남는다.
pub(crate) fn mark_turn_seen(tx: &Connection, now: &str, session: &str, turn: &str) -> ApiResult<()> {
    let s = crate::sessions::get(tx, session)?;
    let (last, request): (Option<i64>, Option<i64>) = tx.query_row(
        "SELECT (SELECT MAX(seq) FROM messages WHERE session_id=?1 AND turn_id=?2), \
         (SELECT m.seq FROM turns t JOIN messages m ON m.id=t.request_message_id WHERE t.id=?2 AND t.status='completed')",
        [session, turn], |r| Ok((r.get(0)?, r.get(1)?)))?;
    // 연 적 없는 대화는 읽은 위치만 기록하고 최근 목록에는 넣지 않는다. 직접 열거나 그 대화에 직접 말하면 보인다.
    tx.execute(
        "INSERT INTO recent_items (id, kind, project_id, resource_id, title, last_access_at, view_state, hidden, hidden_at) VALUES (?1,'session',?2,?3,?4,?5,'{}',1,?5) \
         ON CONFLICT(kind, project_id, resource_id) DO NOTHING",
        params![crate::util::new_id(), s.project_id, session, s.title, now])?;
    let id: String = tx.query_row("SELECT id FROM recent_items WHERE kind='session' AND project_id=?1 AND resource_id=?2", [&s.project_id, session], |r| r.get(0))?;
    tx.execute(
        "UPDATE recent_items SET view_state=json_set(view_state, \
         '$.last_seen_seq', MAX(COALESCE(json_extract(view_state,'$.last_seen_seq'),0), COALESCE(?2,0), COALESCE(?3,0)), \
         '$.last_seen_completed_seq', MAX(COALESCE(json_extract(view_state,'$.last_seen_completed_seq'),0), COALESCE(?3,0))), \
         revision=revision+1 WHERE id=?1", params![id, last, request])?;
    let item = get_recent(tx, &id)?;
    events::append(tx, now, "recent.updated", Some(&s.project_id), None, &serde_json::to_value(&item)?)?;
    Ok(())
}

/// 대화를 열 때 호출한다. 같은 대화는 항목 하나만 유지하고 접근 시각만 갱신한다(RECENCY-002).
/// 여러 기기가 같은 대화를 보면 늦게 갱신된 기기의 낮은 `last_seen_seq`가 읽음을 되돌리지 않도록 큰 값을 유지한다(RECENT-006).
pub async fn touch(State(app): State<App>, p: Principal, headers: HeaderMap, Json(b): Json<Touch>) -> ApiResult<Response> {
    if b.kind != "session" {
        return Err(ApiError::invalid("최근 항목에는 대화만 기록합니다"));
    }
    if b.resource_id.is_empty() || b.resource_id.len() > 4096 {
        return Err(ApiError::invalid("resource_id가 올바르지 않습니다"));
    }
    if let Some(v) = &b.view_state {
        validate_view_state(v)?;
    }
    let mut intent = json!({ "k": b.kind, "p": b.project_id, "r": b.resource_id, "t": b.title, "v": b.view_state });
    if let Some(id) = &b.seen_completed_turn_id {
        intent["seen_completed_turn_id"] = json!(id);
    }
    if let Some(reopen) = b.reopen {
        intent["reopen"] = json!(reopen);
    }
    let h = idem::body_hash("recent.touch", &intent);
    idem::run(&app, &p, &headers, &h, move |tx, now| {
        crate::projects::get(tx, &b.project_id)?;
        let session = crate::sessions::get(tx, &b.resource_id)?;
        if session.project_id != b.project_id {
            return Err(ApiError::invalid("세션이 다른 프로젝트에 속합니다"));
        }
        let completed_seq = if let Some(id) = &b.seen_completed_turn_id {
            Some(tx.query_row(
                "SELECT m.seq FROM turns t JOIN messages m ON m.id = t.request_message_id \
                 WHERE t.id = ?1 AND t.session_id = ?2 AND t.status = 'completed' AND m.rewound_at IS NULL",
                params![id, b.resource_id], |row| row.get::<_, i64>(0),
            ).optional()?.ok_or_else(|| ApiError::invalid("이 대화의 완료된 요청만 확인할 수 있습니다"))?)
        } else {
            None
        };
        let mut view_state = b.view_state.clone().unwrap_or(json!({}));
        // 완료 위치는 검증한 턴 ID로만 전진시킨다. 오래된 기기의 view_state로 덮어쓰지 않는다.
        view_state.as_object_mut().unwrap().remove("last_seen_completed_seq");
        let id = crate::util::new_id();
        tx.execute(
            "INSERT INTO recent_items (id, kind, project_id, resource_id, title, last_access_at, view_state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) \
             ON CONFLICT(kind, project_id, resource_id) DO UPDATE SET last_access_at = ?6, \
             hidden = CASE WHEN ?9 THEN 0 ELSE hidden END, hidden_at = CASE WHEN ?9 THEN NULL ELSE hidden_at END, title = ?5, \
             view_state = CASE WHEN ?8 THEN json_set(json_patch(view_state, ?7), '$.last_seen_seq', \
                 MAX(COALESCE(json_extract(view_state, '$.last_seen_seq'), 0), COALESCE(json_extract(?7, '$.last_seen_seq'), 0))) \
                 ELSE view_state END, revision = revision + 1",
            params![id, b.kind, b.project_id, b.resource_id, session.title, now, view_state.to_string(), b.view_state.is_some(), b.reopen.unwrap_or(true)],
        )?;
        let rid: String = tx.query_row(
            "SELECT id FROM recent_items WHERE kind = ?1 AND project_id = ?2 AND resource_id = ?3",
            params![b.kind, b.project_id, b.resource_id],
            |r| r.get(0),
        )?;
        if let Some(seq) = completed_seq {
            tx.execute(
                "UPDATE recent_items SET view_state = json_set(view_state, '$.last_seen_completed_seq', \
                 MAX(COALESCE(json_extract(view_state, '$.last_seen_completed_seq'), 0), ?2)) WHERE id = ?1",
                params![rid, seq],
            )?;
        }
        let item = get_recent(tx, &rid)?;
        events::append(tx, now, "recent.updated", Some(&b.project_id), None, &serde_json::to_value(&item)?)?;
        Ok((StatusCode::OK, serde_json::to_value(item)?))
    })
    .await
}

#[derive(Deserialize)]
pub struct RecentQuery {
    /// all | pinned | running | awaiting_approval | awaiting_input | unread | hidden
    pub filter: Option<String>,
    pub q: Option<String>,
    pub project_id: Option<String>,
    /// 시간 범위(RFC3339). 이 시각 이후 활동한 항목과, 범위와 무관하게 고정·실행 중·승인/답변 대기 항목을 보여 준다.
    pub since: Option<String>,
    /// true면 사용자가 직접 말한 대화만 보여 준다. 탭 상태처럼 모든 대화가 필요한 곳은 생략한다.
    pub direct: Option<bool>,
    pub offset: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Serialize, ts_rs::TS)]
pub struct RecentPage {
    pub items: Vec<RecentItem>,
    pub next_offset: Option<i64>,
    pub total: i64,
}

pub async fn list(State(app): State<App>, _p: Principal, Query(q): Query<RecentQuery>) -> ApiResult<Json<RecentPage>> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let filter = q.filter.unwrap_or_else(|| "all".into());
    if !matches!(filter.as_str(), "all" | "pinned" | "running" | "awaiting_approval" | "awaiting_input" | "unread" | "hidden") {
        return Err(ApiError::invalid("알 수 없는 필터입니다"));
    }
    let needle = q.q.unwrap_or_default().to_lowercase();
    let project = q.project_id;
    let direct = if q.direct == Some(true) { DIRECT } else { "" };
    let since = match q.since.as_deref() {
        None | Some("") => None,
        Some(s) => Some(parse_time(s).ok_or_else(|| ApiError::invalid("since는 RFC3339 시각이어야 합니다"))?),
    };
    let page = app
        .db
        .call(move |c| {
            // 숨김 해제·실행 상태·읽음은 아래에서 판정하되, 해당될 수 없는 행은 조인 전에 제외한다.
            let candidates = match filter.as_str() {
                "pinned" => " AND r.pinned != 0",
                "hidden" => " AND r.hidden != 0",
                _ => "",
            };
            // Canopy는 사이드바에 늘 있으므로 어느 최근 조회에도 넣지 않는다.
            let main = crate::main_chat::PROJECT;
            let sql = format!(
                "SELECT {RCOLS} {RFROM} WHERE r.kind = 'session' AND r.project_id != '{main}'{candidates}{direct} AND (?1 IS NULL OR r.project_id = ?1)"
            );
            let mut st = c.prepare(&sql)?;
            let mut filtered = Vec::new();
            for row in st.query_map(params![project], |r| Ok((recent_from_row(r)?, r.get::<_, bool>(29)?)))? {
                let (i, from_main) = row?;
                let matches_status = match filter.as_str() {
                    "hidden" => i.hidden,
                    _ if i.hidden => false,
                    "running" => i.status == "running",
                    "awaiting_approval" => i.status == "awaiting_approval",
                    "awaiting_input" => i.status == "awaiting_input",
                    "unread" => i.unread,
                    _ => true,
                };
                if !matches_status || !(needle.is_empty()
                    || i.title.to_lowercase().contains(&needle)
                    || i.project_name.to_lowercase().contains(&needle)) {
                    continue;
                }
                let activity = parse_time(&i.last_activity_at);
                // 고정 항목도 시간 범위를 따른다. 진행 중인 세션만 범위와 무관하게 보이며, Canopy가 맡긴 진행은 Canopy에서 본다.
                let active = !from_main && matches!(i.status.as_str(), "queued" | "running" | "awaiting_approval" | "awaiting_input");
                if since.is_some_and(|since| !active
                    && activity.is_none_or(|at| at < since)) {
                    continue;
                }
                filtered.push((i, activity));
            }
            // 고정 우선, 활동 최신순, 동률이면 기존 SQL 순서와 같은 ID 내림차순.
            filtered.sort_unstable_by(|(a, at), (b, bt)| b.pinned.cmp(&a.pinned).then_with(|| bt.cmp(at)).then_with(|| b.id.cmp(&a.id)));
            let total = filtered.len() as i64;
            let items: Vec<RecentItem> = filtered.into_iter().skip(offset as usize).take(limit as usize).map(|(item, _)| item).collect();
            let next = (offset + (items.len() as i64) < total).then_some(offset + items.len() as i64);
            Ok(RecentPage { items, next_offset: next, total })
        })
        .await?;
    Ok(Json(page))
}

#[derive(Deserialize)]
pub struct UpdateRecent {
    pub expected_revision: i64,
    pub pinned: Option<bool>,
    pub hidden: Option<bool>,
    pub view_state: Option<Value>,
}

pub async fn update(
    State(app): State<App>,
    p: Principal,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<UpdateRecent>,
) -> ApiResult<Response> {
    if let Some(v) = &b.view_state {
        validate_view_state(v)?;
    }
    let h = idem::body_hash("recent.update", &json!({ "id": id, "rev": b.expected_revision, "p": b.pinned, "h": b.hidden, "v": b.view_state }));
    idem::run(&app, &p, &headers, &h, move |tx, now| {
        let cur = get_recent(tx, &id)?;
        if cur.revision != b.expected_revision {
            return Err(ApiError::revision_conflict(serde_json::to_value(&cur)?));
        }
        // 숨김을 바꿀 때만 숨긴 시각을 새로 기록한다. 다른 수정은 기존 숨김 기준을 유지한다.
        let hidden = b.hidden.unwrap_or(cur.hidden);
        tx.execute(
            "UPDATE recent_items SET pinned = ?2, hidden = ?3, view_state = ?4, revision = revision + 1, \
             hidden_at = CASE WHEN ?5 THEN (CASE WHEN ?3 THEN ?6 ELSE NULL END) ELSE hidden_at END WHERE id = ?1",
            params![
                id,
                b.pinned.unwrap_or(cur.pinned),
                hidden,
                b.view_state.unwrap_or(cur.view_state).to_string(),
                b.hidden.is_some(),
                now
            ],
        )?;
        let item = get_recent(tx, &id)?;
        let mut event = serde_json::to_value(&item)?;
        if item.pinned != cur.pinned {
            event["session_pin_changed"] = json!(true);
        }
        events::append(tx, now, "recent.updated", Some(&item.project_id), None, &event)?;
        Ok((StatusCode::OK, serde_json::to_value(item)?))
    })
    .await
}

// ---------------- 기기 배치와 공유 대화 탭 ----------------

pub const LAYOUT_SCHEMA: i64 = 1;
const MAX_LEAVES: usize = 16;
const MAX_TABS: usize = 64;
const WORKSPACE_TABS_PREFIX: &str = "workspace-tabs-";
const WORKSPACE_RESUME: &str = "workspace-resume";

/// split tree 검증(PANE-001, PANE-002, PANE-008).
/// node = {type:"split", direction:"row"|"column", ratio:0.1..0.9, children:[node,node]}
///      | {type:"leaf", id, tabs:[{id, kind, project_id, resource_id}], active_tab}
pub fn validate_layout(v: &Value) -> ApiResult<()> {
    if v["schema"].as_i64() != Some(LAYOUT_SCHEMA) {
        return Err(ApiError::invalid(format!("layout.schema는 {LAYOUT_SCHEMA}이어야 합니다")));
    }
    let mut leaves = 0;
    let mut tabs = 0;
    let mut ids = std::collections::HashSet::new();
    fn walk(n: &Value, depth: usize, leaves: &mut usize, tabs: &mut usize, ids: &mut std::collections::HashSet<String>) -> ApiResult<()> {
        if depth > 8 {
            return Err(ApiError::invalid("분할 깊이는 8 이하여야 합니다"));
        }
        match n["type"].as_str() {
            Some("split") => {
                if !matches!(n["direction"].as_str(), Some("row" | "column")) {
                    return Err(ApiError::invalid("direction은 row 또는 column이어야 합니다"));
                }
                let r = n["ratio"].as_f64().unwrap_or(-1.0);
                if !(0.1..=0.9).contains(&r) {
                    return Err(ApiError::invalid("ratio는 0.1~0.9여야 합니다"));
                }
                let ch = n["children"].as_array().ok_or_else(|| ApiError::invalid("children이 필요합니다"))?;
                if ch.len() != 2 {
                    return Err(ApiError::invalid("split은 자식 두 개여야 합니다"));
                }
                for c in ch {
                    walk(c, depth + 1, leaves, tabs, ids)?;
                }
                Ok(())
            }
            Some("leaf") => {
                *leaves += 1;
                let id = n["id"].as_str().ok_or_else(|| ApiError::invalid("leaf.id가 필요합니다"))?;
                if !ids.insert(id.to_string()) {
                    return Err(ApiError::invalid("leaf ID가 중복되었습니다"));
                }
                let ts = n["tabs"].as_array().ok_or_else(|| ApiError::invalid("leaf.tabs가 필요합니다"))?;
                for t in ts {
                    *tabs += 1;
                    let tid = t["id"].as_str().ok_or_else(|| ApiError::invalid("tab.id가 필요합니다"))?;
                    if !ids.insert(format!("tab:{tid}")) {
                        return Err(ApiError::invalid("tab ID가 중복되었습니다"));
                    }
                    if !matches!(t["kind"].as_str(), Some("session" | "file" | "terminal" | "project" | "settings")) {
                        return Err(ApiError::invalid("tab.kind가 올바르지 않습니다"));
                    }
                    if t["kind"] != "settings" && t["project_id"].as_str().is_none_or(str::is_empty) {
                        return Err(ApiError::invalid("tab은 project_id에 고정되어야 합니다"));
                    }
                }
                if let Some(a) = n["active_tab"].as_str() {
                    if !ts.iter().any(|t| t["id"] == a) {
                        return Err(ApiError::invalid("active_tab이 tabs에 없습니다"));
                    }
                }
                Ok(())
            }
            _ => Err(ApiError::invalid("node.type은 split 또는 leaf여야 합니다")),
        }
    }
    walk(&v["root"], 0, &mut leaves, &mut tabs, &mut ids)?;
    if leaves > MAX_LEAVES || tabs > MAX_TABS {
        return Err(ApiError::invalid(format!("pane은 {MAX_LEAVES}개, tab은 {MAX_TABS}개 이하여야 합니다")));
    }
    if let Some(f) = v["focused_leaf"].as_str() {
        if !ids.contains(f) {
            return Err(ApiError::invalid("focused_leaf가 없습니다"));
        }
    }
    Ok(())
}

fn valid_device_id(id: &str) -> ApiResult<()> {
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Err(ApiError::invalid("device_id 형식이 올바르지 않습니다"));
    }
    Ok(())
}

pub async fn get_layout(State(app): State<App>, _p: Principal, Path(device): Path<String>) -> ApiResult<Json<Value>> {
    valid_device_id(&device)?;
    let v = app
        .db
        .call(move |c| {
            let sql = if device == WORKSPACE_RESUME {
                "SELECT l.layout, l.revision, l.updated_at FROM projects p
                 JOIN layouts l ON l.device_id = ?1 || p.id
                 WHERE p.archived_at IS NULL AND json_array_length(l.layout, '$.root.tabs') > 0
                 ORDER BY l.updated_at DESC, l.rowid DESC LIMIT 1"
            } else {
                "SELECT layout, revision, updated_at FROM layouts WHERE device_id = ?1"
            };
            let key = if device == WORKSPACE_RESUME { WORKSPACE_TABS_PREFIX } else { &device };
            let row: Option<(String, i64, String)> =
                c.query_row(sql, params![key], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?;
            Ok(match row {
                Some((l, rev, at)) => json!({ "layout": serde_json::from_str::<Value>(&l)?, "revision": rev, "updated_at": at }),
                None => json!({ "layout": null, "revision": 0, "updated_at": null }),
            })
        })
        .await?;
    Ok(Json(v))
}

#[derive(Deserialize)]
pub struct PutLayout {
    pub expected_revision: i64,
    pub layout: Value,
}

pub async fn put_layout(
    State(app): State<App>,
    p: Principal,
    headers: HeaderMap,
    Path(device): Path<String>,
    Json(b): Json<PutLayout>,
) -> ApiResult<Response> {
    valid_device_id(&device)?;
    validate_layout(&b.layout)?;
    if device == WORKSPACE_RESUME {
        return Err(ApiError::invalid("이어갈 작업 공간은 직접 저장할 수 없습니다"));
    }
    if let Some(project) = device.strip_prefix(WORKSPACE_TABS_PREFIX) {
        let root = &b.layout["root"];
        let tabs = root["tabs"].as_array().ok_or_else(|| ApiError::invalid("공유 대화 탭은 한 목록으로 저장해야 합니다"))?;
        let mut sessions = std::collections::HashSet::new();
        if root["type"] != "leaf" || project.is_empty() || tabs.iter().any(|tab| {
            tab["kind"] != "session" || tab["project_id"] != project
                || !tab["resource_id"].as_str().is_some_and(|id| !id.is_empty() && sessions.insert(id))
        }) {
            return Err(ApiError::invalid("공유 대화 탭은 한 프로젝트에 속하고 중복되지 않아야 합니다"));
        }
    }
    if b.layout.to_string().len() > 64 * 1024 {
        return Err(ApiError::invalid("layout은 64KiB 이하여야 합니다"));
    }
    let h = idem::body_hash("layout.put", &json!({ "d": device, "rev": b.expected_revision, "l": b.layout }));
    idem::run(&app, &p, &headers, &h, move |tx, now| {
        let cur: Option<(i64, String)> = tx
            .query_row("SELECT revision, layout FROM layouts WHERE device_id = ?1", params![device], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let cur_rev = cur.as_ref().map(|c| c.0).unwrap_or(0);
        if cur_rev != b.expected_revision {
            let layout = cur.map(|c| serde_json::from_str::<Value>(&c.1).unwrap_or(Value::Null)).unwrap_or(Value::Null);
            return Err(ApiError::revision_conflict(json!({ "layout": layout, "revision": cur_rev })));
        }
        tx.execute(
            "INSERT INTO layouts (device_id, layout, revision, updated_at) VALUES (?1, ?2, ?3, ?4) \
             ON CONFLICT(device_id) DO UPDATE SET layout = ?2, revision = ?3, updated_at = ?4",
            params![device, b.layout.to_string(), cur_rev + 1, now],
        )?;
        events::append(tx, now, "layout.updated", None, None, &json!({ "device_id": device, "revision": cur_rev + 1 }))?;
        Ok((StatusCode::OK, json!({ "layout": b.layout, "revision": cur_rev + 1, "updated_at": now })))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recent_distinguishes_running_from_queued_and_unsuccessful_endings() {
        let root = tempfile::tempdir().unwrap();
        let c = Connection::open_in_memory().unwrap();
        crate::history_storage::register(&c).unwrap();
        for migration in crate::store::MIGRATIONS {
            c.execute_batch(migration).unwrap();
        }
        let now = "2026-01-01T00:00:00Z";
        c.execute(
            "INSERT INTO projects(id,name,root_path,created_at,updated_at) VALUES('p','p',?1,?2,?2)",
            params![root.path().to_str().unwrap(), now],
        ).unwrap();
        for status in ["queued", "running", "awaiting_approval", "completed", "failed", "cancelled", "interrupted"] {
            let request = format!("request-{status}");
            c.execute(
                "INSERT INTO sessions(id,project_id,title,created_at,updated_at,last_message_seq) VALUES(?1,'p',?1,?2,?2,1)",
                params![status, now],
            ).unwrap();
            c.execute(
                "INSERT INTO messages(id,session_id,seq,role,content,created_at) VALUES(?1,?2,1,'user','{}',?3)",
                params![request, status, now],
            ).unwrap();
            c.execute(
                "INSERT INTO turns(id,session_id,status,request_message_id,owner_epoch,created_at,updated_at) VALUES(?1,?1,?1,?2,'test',?3,?3)",
                params![status, request, now],
            ).unwrap();
            c.execute(
                "INSERT INTO recent_items(id,kind,project_id,resource_id,title,last_access_at) VALUES(?1,'session','p',?1,?1,?2)",
                params![status, now],
            ).unwrap();
            let item = get_recent(&c, status).unwrap();
            assert_eq!(item.status, status);
            assert_eq!(item.completion_unread, status == "completed");
            assert_eq!(item.completed_turn_id.as_deref(), (status == "completed").then_some(status));
        }
    }
}
