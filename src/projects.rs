//! 프로젝트(PROJECT). 프로젝트마다 root 경로 하나, 중간 생성 단계 없음.
//! 워크스페이스 모드는 프로젝트별이다.
//! - single(기본): 프로젝트 폴더 하나에 대화가 바로 붙는다. worktree를 만들거나 대화를 worktree에 넣을 수 없다.
//! - project: 프로젝트 폴더가 기본 워크스페이스이고, Grove worktree 하나가 추가 워크스페이스 하나다.
//! single로 바꾸려면 제거되지 않은 worktree와 worktree에 연결된 대화가 없어야 한다(같은 transaction에서 검사).

use crate::App;
use crate::auth::Principal;
use crate::error::{ApiError, ApiResult};
use crate::events;
use crate::idem;
use crate::project_icon::Photo;
use axum::Json;
use base64::{Engine, engine::general_purpose::STANDARD};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub created_at: String,
    pub updated_at: String,
    pub revision: i64,
    pub archived_at: Option<String>,
    /// root 경로가 현재 접근 가능한 디렉터리인지
    pub available: bool,
    /// 표시 아이콘(이모지·짧은 글자, PROJECT-002). 없으면 null.
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon_color: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon_photo_sha256: Option<String>,
    /// 마지막 활동: 프로젝트 대화 중 가장 늦은 갱신 시각, 대화가 없으면 프로젝트 갱신 시각.
    pub last_activity_at: String,
    /// 고정한 시각(PROJECT-008). 고정한 프로젝트는 목록 맨 위에 고정한 순서로 보인다.
    pub pinned_at: Option<String>,
    /// 붙은 라벨 id(PROJECT-008, `/labels`).
    pub labels: Vec<String>,
    /// 초기 설정 script(PROJECT-010). 지정만으로는 실행하지 않는다.
    pub setup_script_id: Option<String>,
    /// 워크스페이스 모드: "single" | "project"
    pub workspace_mode: String,
    /// 사이드바 정리용 폴더. 실제 root 경로와는 무관하다.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folder_id: Option<String>,
}

pub const SINGLE: &str = "single";
pub const PROJECT_MODE: &str = "project";

/// 단일 모드 프로젝트에는 워크스페이스(worktree)를 만들거나 연결하지 않는다. 호출자의 transaction 안에서 쓴다.
pub fn ensure_workspaces(conn: &Connection, id: &str) -> ApiResult<()> {
    let mode: String = conn.query_row("SELECT workspace_mode FROM projects WHERE id = ?1", params![id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| ApiError::not_found("프로젝트가 없습니다"))?;
    if mode == SINGLE {
        return Err(ApiError::conflict("single_workspace_mode", "단일 워크스페이스 프로젝트에는 워크스페이스를 만들거나 연결할 수 없습니다. 프로젝트 모드로 바꾼 뒤 다시 시도하세요")
            .with_details(json!({ "project_id": id })));
    }
    Ok(())
}

/// 단일 모드로 바꿀 수 없게 하는 워크스페이스 사용량: 제거되지 않은 worktree 수, worktree에 연결된 대화 수(보관 포함).
fn workspaces_in_use(conn: &Connection, id: &str) -> ApiResult<(i64, i64)> {
    Ok(conn.query_row(
        "SELECT (SELECT COUNT(*) FROM worktrees WHERE project_id = ?1 AND status != 'removed'), \
                (SELECT COUNT(*) FROM sessions WHERE project_id = ?1 AND worktree_id IS NOT NULL)",
        params![id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?)
}

const COLS: &str = "id, name, root_path, created_at, updated_at, revision, archived_at, icon, \
    COALESCE((SELECT s.updated_at FROM sessions s WHERE s.project_id = projects.id AND julianday(s.updated_at) > julianday(projects.updated_at) \
              ORDER BY julianday(s.updated_at) DESC LIMIT 1), projects.updated_at) AS last_activity_at, pinned_at, \
    (SELECT group_concat(label_id, ',') FROM (SELECT label_id FROM project_labels WHERE project_id = projects.id ORDER BY label_id)), setup_script_id, workspace_mode, folder_id, icon_color, icon_photo_sha256";

/// 아이콘 최대 길이(문자). 이모지 조합(ZWJ·피부색)까지 담을 수 있게 넉넉히 둔다.
const MAX_ICON_CHARS: usize = 8;

fn from_row(r: &Row) -> rusqlite::Result<Project> {
    let root: String = r.get(2)?;
    let available = std::path::Path::new(&root).is_dir();
    Ok(Project {
        id: r.get(0)?,
        name: r.get(1)?,
        root_path: root,
        created_at: r.get(3)?,
        updated_at: r.get(4)?,
        revision: r.get(5)?,
        archived_at: r.get(6)?,
        available,
        icon: r.get(7)?,
        last_activity_at: r.get(8)?,
        pinned_at: r.get(9)?,
        labels: r.get::<_, Option<String>>(10)?.map(|s| s.split(',').map(String::from).collect()).unwrap_or_default(),
        setup_script_id: r.get(11)?,
        workspace_mode: r.get(12)?,
        folder_id: r.get(13)?,
        icon_color: r.get(14)?,
        icon_photo_sha256: r.get(15)?,
    })
}

pub fn get(conn: &Connection, id: &str) -> ApiResult<Project> {
    conn.query_row(&format!("SELECT {COLS} FROM projects WHERE id = ?1"), params![id], from_row)
        .optional()?
        .ok_or_else(|| ApiError::not_found("프로젝트가 없습니다"))
}

/// 실행 가능한(보관되지 않은) 프로젝트의 root 경로.
pub fn active_root(conn: &Connection, id: &str) -> ApiResult<std::path::PathBuf> {
    let (path, archived): (String, bool) = conn.query_row(
        "SELECT root_path, archived_at IS NOT NULL FROM projects WHERE id = ?1",
        [id], |r| Ok((r.get(0)?, r.get(1)?)),
    ).optional()?.ok_or_else(|| ApiError::not_found("프로젝트가 없습니다"))?;
    if archived {
        return Err(ApiError::conflict("archived", "보관된 프로젝트입니다"));
    }
    let root = std::path::PathBuf::from(path);
    if !root.is_dir() {
        return Err(ApiError::gone("프로젝트 경로에 접근할 수 없습니다"));
    }
    Ok(root)
}

#[derive(Deserialize)]
pub struct CreateProject {
    pub root_path: String,
    pub name: Option<String>,
}

#[derive(Deserialize)]
pub struct DirsQuery {
    pub path: Option<String>,
}

const MAX_DIR_ENTRIES: usize = 500;

/// 서버 PC 폴더 둘러보기(PROJECT-001). 프로젝트 등록과 같은 권한이며 하위 폴더 이름만 돌려준다(파일·내용 없음).
/// 경로를 주지 않으면 서버 사용자의 홈 폴더에서 시작한다.
pub async fn browse_dirs(_p: Principal, Query(q): Query<DirsQuery>) -> ApiResult<Json<serde_json::Value>> {
    let start = match q.path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => std::path::PathBuf::from(p),
        None => std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            .map(std::path::PathBuf::from)
            .ok_or_else(|| ApiError::invalid("홈 폴더를 알 수 없습니다. 경로를 입력하세요"))?,
    };
    if !start.is_absolute() {
        return Err(ApiError::invalid("절대 경로를 입력하세요"));
    }
    tokio::task::spawn_blocking(move || {
        let dir = crate::util::canonical(&start).map_err(|_| ApiError::not_found("존재하지 않는 경로입니다"))?;
        if !dir.is_dir() {
            return Err(ApiError::invalid("디렉터리가 아닙니다"));
        }
        let rd = std::fs::read_dir(&dir).map_err(|e| ApiError::new(StatusCode::FORBIDDEN, "permission_denied", format!("폴더를 읽을 수 없습니다: {e}")))?;
        let mut entries: Vec<(String, String)> = rd
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                (name, e.path().to_string_lossy().to_string())
            })
            .collect();
        entries.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
        let truncated = entries.len() > MAX_DIR_ENTRIES;
        entries.truncate(MAX_DIR_ENTRIES);
        Ok(Json(json!({
            "path": dir.to_string_lossy(),
            "parent": dir.parent().map(|p| p.to_string_lossy().to_string()),
            "entries": entries.into_iter().map(|(name, path)| json!({ "name": name, "path": path })).collect::<Vec<_>>(),
            "truncated": truncated,
        })))
    })
    .await
    .map_err(|e| ApiError::internal(e.to_string()))?
}

pub async fn create(
    State(app): State<App>,
    p: Principal,
    headers: HeaderMap,
    Json(body): Json<CreateProject>,
) -> ApiResult<Response> {
    let raw = body.root_path.trim();
    if raw.is_empty() {
        return Err(ApiError::invalid("root_path가 필요합니다"));
    }
    let canon = crate::util::canonical(raw).map_err(|_| ApiError::invalid("존재하지 않는 경로입니다"))?;
    if !canon.is_dir() {
        return Err(ApiError::invalid("디렉터리가 아닙니다"));
    }
    let root = canon.to_string_lossy().to_string();
    let name = body
        .name
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| canon.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| root.clone()));
    if name.chars().count() > 120 {
        return Err(ApiError::invalid("이름은 120자 이하여야 합니다"));
    }
    let h = idem::body_hash("project.create", &json!({ "root": root, "name": name }));
    let icon = crate::project_icon::detect(&root).await;
    idem::run(&app, &p, &headers, &h, move |tx, now| Ok((StatusCode::CREATED, serde_json::to_value(insert(tx, now, &root, &name, icon.as_ref())?)?))).await
}

/// 정규화한 root로 프로젝트를 등록한다(같은 경로는 `already_exists`). 등록·clone이 같은 규칙을 쓴다.
/// `icon`은 폴더에서 찾은 아이콘이며, 사용자가 올린 사진과 같은 자리에 저장해 같은 메뉴로 바꾸거나 지운다.
pub(crate) fn insert(tx: &Connection, now: &str, root: &str, name: &str, icon: Option<&Photo>) -> ApiResult<Project> {
    let existing: Option<String> = tx.query_row("SELECT id FROM projects WHERE root_path = ?1", params![root], |r| r.get(0)).optional()?;
    if let Some(id) = existing {
        return Err(ApiError::conflict("already_exists", "이미 등록된 경로입니다").with_details(json!({ "id": id })));
    }
    let id = crate::util::new_id();
    tx.execute("INSERT INTO projects (id, name, root_path, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)", params![id, name, root, now])?;
    if icon.is_some() { set_photo(tx, &id, icon)?; }
    let proj = get(tx, &id)?;
    events::append(tx, now, "project.created", Some(&id), None, &serde_json::to_value(&proj)?)?;
    Ok(proj)
}

fn set_photo(tx: &Connection, id: &str, photo: Option<&Photo>) -> ApiResult<()> {
    if let Some((png, _)) = photo {
        tx.execute("INSERT INTO project_icon_photos(project_id,png) VALUES(?1,?2)
                    ON CONFLICT(project_id) DO UPDATE SET png=excluded.png", params![id, png])?;
    } else {
        tx.execute("DELETE FROM project_icon_photos WHERE project_id=?1", params![id])?;
    }
    tx.execute("UPDATE projects SET icon_photo_sha256=?2 WHERE id=?1", params![id, photo.map(|(_, sha)| sha)])?;
    Ok(())
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub archived: Option<bool>,
    /// name(기본) | recent(마지막 활동 늦은 순)
    pub sort: Option<String>,
}

pub async fn list(State(app): State<App>, _p: Principal, Query(q): Query<ListQuery>) -> ApiResult<Json<Vec<Project>>> {
    let archived = q.archived.unwrap_or(false);
    let order = match q.sort.as_deref() {
        None | Some("name") => "pinned_at IS NULL, julianday(pinned_at), name COLLATE NOCASE, id",
        Some("recent") => "pinned_at IS NULL, julianday(pinned_at), julianday(last_activity_at) DESC, name COLLATE NOCASE, id",
        Some(_) => return Err(ApiError::invalid("sort는 name 또는 recent입니다")),
    };
    let v = app
        .db
        .call(move |c| {
            let sql = format!("SELECT {COLS} FROM projects WHERE (archived_at IS NOT NULL) = ?1 AND id != '{}' ORDER BY {order}", crate::main_chat::PROJECT);
            let mut s = c.prepare(&sql)?;
            let v = s.query_map(params![archived], from_row)?.collect::<Result<Vec<_>, _>>()?;
            Ok(v)
        })
        .await?;
    Ok(Json(v))
}

pub async fn show(State(app): State<App>, _p: Principal, Path(id): Path<String>) -> ApiResult<Json<Project>> {
    Ok(Json(app.db.call(move |c| get(c, &id)).await?))
}

pub async fn icon_photo(State(app): State<App>, _p: Principal, Path((id, sha)): Path<(String, String)>, headers: HeaderMap) -> ApiResult<Response> {
    let hash = sha.clone();
    let png = app.db.call(move |c| {
        c.query_row("SELECT i.png FROM project_icon_photos i JOIN projects p ON p.id=i.project_id
                     WHERE p.id=?1 AND p.icon_photo_sha256=?2", params![id, hash], |r| r.get(0))
            .optional()?.ok_or_else(|| ApiError::not_found("프로젝트 사진이 없습니다"))
    }).await?;
    crate::icon_image::png_response(&headers, png, &sha)
}

pub async fn icon_candidates(State(app): State<App>, _p: Principal, Path(id): Path<String>) -> ApiResult<Json<crate::project_icon::ProjectIconCandidates>> {
    let root = app.db.call(move |c| get(c, &id)).await?.root_path;
    Ok(Json(crate::project_icon::list(root).await?))
}

#[derive(Deserialize)]
pub struct UpdateProject {
    pub expected_revision: i64,
    pub name: Option<String>,
    pub archived: Option<bool>,
    /// 폴더를 옮겼을 때 새 경로로 다시 연결한다(PROJECT-007). 기존 폴더는 건드리지 않는다.
    pub root_path: Option<String>,
    /// 아이콘 설정, null이면 해제(PROJECT-002).
    #[serde(default, deserialize_with = "crate::util::double_option")]
    pub icon: Option<Option<String>>,
    #[serde(default, deserialize_with = "crate::util::double_option")]
    pub icon_color: Option<Option<u8>>,
    #[serde(default, deserialize_with = "crate::util::double_option")]
    pub icon_photo_base64: Option<Option<String>>,
    /// 고정·해제(PROJECT-008). 이미 같은 상태면 고정 시각을 바꾸지 않는다.
    pub pinned: Option<bool>,
    /// 초기 설정 script 지정, null이면 해제(PROJECT-010). 이 프로젝트의 삭제되지 않은 script만.
    #[serde(default, deserialize_with = "crate::util::double_option")]
    pub setup_script_id: Option<Option<String>>,
    /// 워크스페이스 모드 변경: "single" | "project"
    pub workspace_mode: Option<String>,
    #[serde(default, deserialize_with = "crate::util::double_option")]
    pub folder_id: Option<Option<String>>,
}

/// 보관된 프로젝트 복원 검사(PROJECT-009). 폴더가 있으면 그대로 보관 해제, 없으면 해제 뒤 새 경로로 다시 연결해야 한다.
/// 보관해도 폴더·대화를 건드리지 않으므로 복원은 보관 표시만 되돌린다.
fn inspect(p: &Project) -> serde_json::Value {
    if p.archived_at.is_none() {
        return json!({ "kind": "unavailable", "project_id": p.id, "reason": "project_not_archived", "message": "보관된 프로젝트가 아닙니다" });
    }
    if p.available {
        json!({ "kind": "recoverable", "project_id": p.id, "action": "unarchive", "name": p.name, "root_path": p.root_path })
    } else {
        json!({ "kind": "recoverable", "project_id": p.id, "action": "unarchive_relink", "name": p.name, "root_path": p.root_path,
                "message": "원래 폴더가 없습니다. 복원하면 대화 기록은 그대로 보이고, 실행하려면 새 경로로 다시 연결해야 합니다" })
    }
}

pub async fn recovery(State(app): State<App>, _p: Principal, Path(id): Path<String>) -> ApiResult<Json<serde_json::Value>> {
    Ok(Json(app.db.call(move |c| Ok(inspect(&get(c, &id)?))).await?))
}

#[derive(Deserialize)]
pub struct RestoreBody {
    pub expected_revision: i64,
}

pub async fn restore(State(app): State<App>, p: Principal, headers: HeaderMap, Path(id): Path<String>, Json(b): Json<RestoreBody>) -> ApiResult<Response> {
    let h = idem::body_hash("project.restore", &json!({ "id": id, "rev": b.expected_revision }));
    idem::run(&app, &p, &headers, &h, move |tx, now| {
        let cur = get(tx, &id)?;
        if cur.revision != b.expected_revision {
            return Err(ApiError::revision_conflict(serde_json::to_value(&cur)?));
        }
        let state = inspect(&cur);
        if state["kind"] != "recoverable" {
            return Err(ApiError::conflict("project_not_archived", "보관된 프로젝트가 아닙니다").with_details(state));
        }
        tx.execute("UPDATE projects SET archived_at = NULL, updated_at = ?2, revision = revision + 1 WHERE id = ?1", params![id, now])?;
        let proj = get(tx, &id)?;
        events::append(tx, now, "project.updated", Some(&id), None, &serde_json::to_value(&proj)?)?;
        Ok((StatusCode::OK, json!({ "project": proj, "action": state["action"] })))
    })
    .await
}

/// 실행 중인 턴·백그라운드 작업·터미널 수(경로를 바꾸면 안 되는 상태).
fn running_in_project(c: &Connection, id: &str) -> ApiResult<i64> {
    Ok(c.query_row(
        "SELECT (SELECT COUNT(*) FROM turns t JOIN sessions s ON s.id = t.session_id WHERE s.project_id = ?1 AND t.status IN ('queued','running','awaiting_approval')) \
              + (SELECT COUNT(*) FROM tasks k JOIN sessions s ON s.id = k.session_id WHERE s.project_id = ?1 AND k.status = 'running') \
              + (SELECT COUNT(*) FROM terminals m WHERE m.project_id = ?1 AND m.status = 'running')",
        params![id],
        |r| r.get(0),
    )?)
}

pub async fn update(
    State(app): State<App>,
    p: Principal,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<UpdateProject>,
) -> ApiResult<Response> {
    let name = body.name.as_ref().map(|n| n.trim().to_string());
    if let Some(n) = &name {
        if n.is_empty() || n.chars().count() > 120 {
            return Err(ApiError::invalid("이름은 1~120자여야 합니다"));
        }
    }
    let icon = match &body.icon {
        Some(Some(i)) => {
            let i = i.trim().to_string();
            if i.chars().count() > MAX_ICON_CHARS || i.chars().any(char::is_control) {
                return Err(ApiError::invalid(format!("아이콘은 {MAX_ICON_CHARS}자 이하여야 합니다")));
            }
            Some(if i.is_empty() { None } else { Some(i) })
        }
        Some(None) => Some(None),
        None => None,
    };
    let new_root = match body.root_path.as_deref().map(str::trim) {
        None => None,
        Some(raw) => {
            let canon = crate::util::canonical(raw).map_err(|_| ApiError::invalid("존재하지 않는 경로입니다"))?;
            if !canon.is_dir() {
                return Err(ApiError::invalid("디렉터리가 아닙니다"));
            }
            Some(canon.to_string_lossy().to_string())
        }
    };
    let mode = body.workspace_mode.clone();
    if mode.as_deref().is_some_and(|m| m != SINGLE && m != PROJECT_MODE) {
        return Err(ApiError::invalid("workspace_mode는 single 또는 project입니다"));
    }
    let mut mutation = json!({ "id": id, "rev": body.expected_revision, "name": name, "archived": body.archived, "root": new_root, "icon": icon, "pinned": body.pinned, "setup": body.setup_script_id, "mode": mode });
    // 새 필드가 없으면 기존 클라이언트의 미확정 요청도 같은 digest로 재확인한다.
    if let Some(folder) = &body.folder_id { mutation["folder"] = json!({ "value": folder }); }
    if let Some(color) = body.icon_color {
        if color.is_some_and(|value| value >= 6) {
            return Err(ApiError::invalid("아이콘 색상을 선택해 주세요"));
        }
        mutation["icon_color"] = json!(color);
    }
    let photo = match body.icon_photo_base64 {
        Some(Some(encoded)) => {
            if encoded.len() > 128 * 1024 {
                return Err(ApiError::invalid("프로젝트 아이콘 이미지가 너무 큽니다"));
            }
            let (png, sha) = tokio::task::spawn_blocking(move || -> ApiResult<_> {
                let bytes = STANDARD.decode(encoded).map_err(|_| ApiError::invalid("사진 데이터가 올바르지 않습니다"))?;
                let (png, _, _, _) = crate::icon_image::normalize(&bytes)?;
                let sha = crate::util::sha256_hex(&png);
                Ok((png, sha))
            }).await.map_err(|e| ApiError::internal(e.to_string()))??;
            mutation["icon_photo"] = json!(sha);
            Some(Some((png, sha)))
        }
        Some(None) => { mutation["icon_photo"] = json!(null); Some(None) }
        None => None,
    };
    let h = idem::body_hash("project.update", &mutation);
    let setup = body.setup_script_id.clone();
    let rev = body.expected_revision;
    let archived = body.archived;
    let pinned = body.pinned;
    let folder_id = body.folder_id;
    let organization_only = body.name.is_none() && body.archived.is_none() && body.root_path.is_none() && body.icon.is_none() && body.setup_script_id.is_none() && body.workspace_mode.is_none();
    idem::run(&app, &p, &headers, &h, move |tx, now| {
        crate::main_chat::refuse(&id)?;
        let cur = get(tx, &id)?;
        if cur.revision != rev {
            return Err(ApiError::revision_conflict(serde_json::to_value(&cur)?));
        }
        if let Some(color) = body.icon_color {
            tx.execute("UPDATE projects SET icon_color=?2 WHERE id=?1", params![id, color])?;
        }
        if let Some(change) = &photo { set_photo(tx, &id, change.as_ref())?; }
        if let Some(folder) = &folder_id {
            if let Some(id) = folder { crate::project_folders::get(tx, id)?; }
            tx.execute("UPDATE projects SET folder_id=?2 WHERE id=?1", params![id, folder])?;
        }
        if let Some(r) = new_root.as_deref().filter(|r| *r != cur.root_path) {
            let other: Option<String> = tx.query_row("SELECT id FROM projects WHERE root_path = ?1", params![r], |x| x.get(0)).optional()?;
            if let Some(o) = other {
                return Err(ApiError::conflict("already_exists", "다른 프로젝트가 쓰는 경로입니다").with_details(json!({ "id": o })));
            }
            let n = running_in_project(tx, &id)?;
            if n > 0 {
                return Err(ApiError::busy("실행 중인 요청·작업·터미널이 있어 경로를 바꿀 수 없습니다").with_details(json!({ "running": n })));
            }
            tx.execute("UPDATE projects SET root_path = ?2 WHERE id = ?1", params![id, r])?;
        }
        let new_name = name.unwrap_or(cur.name.clone());
        let archived_at = match archived {
            Some(true) => cur.archived_at.clone().or(Some(now.to_string())),
            Some(false) => None,
            None => cur.archived_at.clone(),
        };
        let new_icon = icon.clone().unwrap_or(cur.icon.clone());
        let pinned_at = match pinned {
            Some(true) => cur.pinned_at.clone().or(Some(now.to_string())),
            Some(false) => None,
            None => cur.pinned_at.clone(),
        };
        tx.execute(
            "UPDATE projects SET name = ?2, archived_at = ?3, updated_at = ?4, icon = ?5, pinned_at = ?6, revision = revision + 1 WHERE id = ?1",
            // 고정·정리용 폴더만 바꾸면 실제 활동 시각은 유지한다.
            params![id, new_name, archived_at, if organization_only { cur.updated_at.as_str() } else { now }, new_icon, pinned_at],
        )?;
        if let Some(script) = &setup {
            if let Some(sid) = script {
                let ok: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM project_scripts WHERE id = ?1 AND project_id = ?2 AND deleted_at IS NULL)",
                    params![sid, id],
                    |r| r.get(0),
                )?;
                if !ok {
                    return Err(ApiError::not_found("이 프로젝트의 script가 아닙니다"));
                }
            }
            tx.execute("UPDATE projects SET setup_script_id = ?2 WHERE id = ?1", params![id, script])?;
        }
        if let Some(m) = mode.as_deref().filter(|m| *m != cur.workspace_mode) {
            if m == SINGLE {
                let (worktrees, sessions) = workspaces_in_use(tx, &id)?;
                if worktrees > 0 || sessions > 0 {
                    return Err(ApiError::conflict(
                        "workspaces_in_use",
                        "워크스페이스가 남아 있어 단일 모드로 바꿀 수 없습니다. 대화를 프로젝트 폴더로 옮기고 worktree를 제거한 뒤 다시 시도하세요",
                    )
                    .with_details(json!({ "worktrees": worktrees, "sessions": sessions })));
                }
            }
            tx.execute("UPDATE projects SET workspace_mode = ?2 WHERE id = ?1", params![id, m])?;
        }
        let proj = get(tx, &id)?;
        events::append(tx, now, "project.updated", Some(&id), None, &serde_json::to_value(&proj)?)?;
        Ok((StatusCode::OK, serde_json::to_value(proj)?))
    })
    .await
}
