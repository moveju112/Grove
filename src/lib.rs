//! Grove 서버 라이브러리. 실행 파일 `grove`는 `cli::run`만 호출한다.
//!
//! 모듈 경계(설계 문서 §6): 하위 모듈은 상위 모듈을 import하지 않는다.

pub mod agent_policy;
pub mod agents;
pub mod agent_overview;
pub mod attachments;
pub mod source_settings;
pub mod native_commands;
pub mod approvals;
mod project_fs;
mod project_guidance;
pub mod auth;
pub mod e2ee;
pub mod relay;
pub mod backup;
pub mod cli;
pub mod exec;
mod logging;
pub mod runner;
pub mod server;
mod startup;
pub mod config;
pub mod deps;
pub mod context;
pub mod aux_usage;
pub mod recall;
pub mod memory;
pub mod main_chat;
mod history;
mod history_storage;
pub mod definitions;
pub mod deferred_tools;
pub mod error;
pub mod events;
pub mod files;
pub mod external_editor;
pub mod git;
pub mod git_context;
pub mod followups;
pub mod goals;
pub mod idem;
pub mod model_capabilities;
pub mod model_limits;
pub mod model_headers;
pub mod model_fallback;
pub mod models;
pub mod agent_auth;
pub mod agent_auth_watch;
pub mod changes;
pub mod procs;
pub mod project_resources;
pub mod storage;
pub mod labels;
pub mod project_folders;
pub mod projects;
pub mod icon_image;
pub mod repos;
pub mod provider;
pub mod tools;
pub mod tool_outputs;
pub mod sessions;
pub mod settings;
pub mod setup;
pub mod store;
pub mod tasks;
mod task_logs;
pub mod admin;
pub mod notifications;
pub mod web_push;
pub mod schedules;
pub mod continuations;
pub mod remote_watches;
pub mod terminals;
mod terminal_capture;
pub mod titles;
pub mod audit;
pub mod fair;
pub mod update;
pub mod vault;
pub mod voice;
pub mod usage;
pub mod account_usage;
pub mod usage_fallback;
pub mod presence;
pub mod util;
pub mod web;
pub mod workspace;
pub mod worktrees;
pub mod pairing;
pub mod project_scripts;

use axum::Router;
use axum::routing::{get, post, put};
use std::sync::Arc;
use tokio::sync::watch;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
/// 클라이언트·서버 공용 프로토콜 버전. 호환되지 않는 변경 시 올린다(NET-001, NET-025).
pub const PROTOCOL_VERSION: u32 = 1;

/// 같은 protocol 안에서 추가된 기능 목록(NET-001). health·이벤트 `hello`·`grove version --json`이 같은 목록을 알린다.
/// 클라이언트는 쓰기 전에 목록을 확인하고, 변경 요청에는 필요한 기능을 `x-grove-require`로 밝힌다.
/// 기능을 빼거나 의미를 바꾸면 이름의 버전(`_v2`)을 올린다.
pub const CAPABILITIES: &[&str] = &[
    "daemon_setup_v1",
    "published_updates_v1",
    "paged_reads_v1",
    "continuations_v1",
    "account_usage_v1",
    "native_skills_v1",
    "project_folders_v1",
    "project_icons_v1",
    "agent_auth_v1",
    "claude_login_v1",
    "agent_auth_alerts_v1",
    "agent_backends_v1",
    "e2ee_v1",
    "e2ee_request_body_chunks_v1",
    "file_log_rotation_v1",
    "diagnostics_bundle_v1",
    "file_changes_v1",
    "external_editor_v1",
    "local_file_open_v1",
    "trash_v1",
    "attachments_v1",
    "attachment_previews_v1",
    "task_logs_v1",
    "worktrees_v1",
    "dependency_hints_v1",
    "pairing_v1",
    "pairing_approval_v1",
    "pairing_issue_password_v1",
    "notification_delivery_v1",
    "web_push_v1",
    "model_management_v1",
    "turn_model_selection_v1",
    "turn_model_options_v1",
    "turn_retry_model_selection_v1",
    "model_capabilities_v1",
    "context_auto_clear_v1",
    "recall_keyword_v1",
    "model_session_access_v1",
    "private_model_headers_v1",
    "project_scripts_v1",
    "terminal_capture_v1",
    "device_activity_v1",
    "voice_input_v1",
    "session_find_v1",
    "main_chat_v1",
    "update_apply_v1",
];

#[derive(Clone)]
pub struct App {
    pub account_usage: Arc<account_usage::Cache>,
    pub presence: Arc<presence::Presence>,
    pub(crate) voice: Arc<voice::Voice>,
    pub(crate) update_apply: Arc<update::ApplyRequest>,
    pub agent_logins: Arc<agent_auth::Logins>,
    pub(crate) claude_sessions: Arc<provider::cli::claude_session::Sessions>,
    pub(crate) codex_sessions: Arc<provider::cli::codex_session::Sessions>,
    pub e2ee: Arc<e2ee::Transport>,
    pub cfg: Arc<config::Config>,
    pub db: store::Db,
    pub clock: util::SharedClock,
    pub access: Arc<auth::AccessTokens>,
    pub(crate) pairing_issuance: Arc<pairing::issuance::Gate>,
    pub auth_tx: Arc<watch::Sender<()>>,
    pub partials: Arc<events::Partials>,
    pub cancels: Arc<runner::Cancels>,
    pub fair: fair::Fair,
    pub repo_locks: Arc<git::RepoLocks>,
    pub git_reads: Arc<git::ReadCache<std::path::PathBuf, Arc<serde_json::Value>>>,
    pub github_reads: Arc<git::ReadCache<String, (serde_json::Value, serde_json::Value)>>,
    pub project_resources: Arc<project_resources::ProjectResources>,
    pub tickets: Arc<files::Tickets>,
    pub tasks: Arc<tasks::Tasks>,
    pub terminals: Arc<terminals::Terminals>,
    pub storage: Arc<storage::Storage>,
    pub seq_tx: Arc<watch::Sender<i64>>,
    pub shutdown_tx: Arc<watch::Sender<bool>>,
    pub shutdown_rx: watch::Receiver<bool>,
    /// 관리 API의 종료 요청(업데이트 도구가 OS와 무관하게 정상 종료시킬 때). serve가 신호처럼 처리한다.
    pub exit_tx: Arc<watch::Sender<bool>>,
    /// 이 서버 프로세스의 실행 소유권 epoch. 재시작 후 이전 epoch의 실행은 중단으로 판정한다.
    pub epoch: String,
}

impl App {
    pub fn new(cfg: config::Config, clock: util::SharedClock) -> Result<Self, store::anyhow_like::Error> {
        store::private_dir(&cfg.data_dir)?;
        let db = store::Db::open(&cfg.db_path())?;
        // 이전 버전의 평문 비밀정보를 암호화한다(SEC-019).
        db.call_sync(|c| Ok(vault::migrate_plaintext(c)?))?;
        db.call_sync(model_headers::migrate)?;
        let latest = db.call_sync(|c| events::latest_seq(c))?;
        let (seq_tx, _) = watch::channel(latest);
        let (shutdown_tx, shutdown_rx) = watch::channel(false);
        Ok(Self {
            account_usage: Arc::new(account_usage::Cache::default()),
            presence: Arc::default(),
            voice: Arc::default(),
            update_apply: Arc::default(),
            agent_logins: Arc::new(agent_auth::Logins::default()),
            claude_sessions: Arc::default(),
            codex_sessions: Arc::default(),
            e2ee: Arc::new(e2ee::Transport::load(&cfg.data_dir, update::managed_install(&cfg).is_some())?),
            pairing_issuance: Arc::new(pairing::issuance::Gate::load(&cfg.data_dir)),
            cfg: Arc::new(cfg),
            db,
            clock,
            access: Arc::new(auth::AccessTokens::default()),
            auth_tx: Arc::new(watch::channel(()).0),
            partials: Arc::new(events::Partials::new()),
            cancels: Arc::new(runner::Cancels::default()),
            fair: fair::Fair::default(),
            repo_locks: Arc::new(git::RepoLocks::default()),
            git_reads: Arc::new(git::ReadCache::default()),
            github_reads: Arc::new(git::ReadCache::default()),
            project_resources: Arc::new(project_resources::ProjectResources::default()),
            tickets: Arc::new(files::Tickets::default()),
            tasks: Arc::new(tasks::Tasks::default()),
            terminals: Arc::new(terminals::Terminals::default()),
            storage: Arc::new(storage::Storage::default()),
            seq_tx: Arc::new(seq_tx),
            shutdown_tx: Arc::new(shutdown_tx),
            shutdown_rx,
            exit_tx: Arc::new(watch::channel(false).0),
            epoch: util::new_id(),
        })
    }

    /// commit 이후 SSE 구독자에게 새 이벤트가 있음을 알린다.
    pub async fn notify_events(&self) {
        if let Ok(seq) = self.db.call(|c| events::latest_seq(c)).await {
            self.seq_tx.send_replace(seq);
        }
    }

    pub fn now(&self) -> String {
        util::fmt_time(self.clock.now())
    }

    pub fn is_shutting_down(&self) -> bool {
        *self.shutdown_rx.borrow()
    }
}

async fn tools_list(_p: auth::Principal) -> axum::Json<Vec<tools::ToolSpec>> {
    axum::Json(tools::specs())
}

pub fn router(app: App) -> Router {
    use axum::routing::delete;
    let api = Router::new()
        .route("/e2ee/identity", get(e2ee::identity))
        .route("/auth/whoami", get(auth::whoami))
        .route("/auth/device", get(auth::current_device).put(auth::rename_current_device))
        .route("/agent-overview", get(agent_overview::show))
        .route("/devices", get(auth::list_devices))
        .route("/devices/{id}", delete(auth::revoke_device))
        .route("/events", get(events::stream))
        .route("/projects", get(projects::list).post(projects::create))
        .route("/fs/dirs", get(projects::browse_dirs))
        .route("/external-editors", get(external_editor::list))
        .route("/projects/{id}/external-editor", post(external_editor::open))
        .route("/projects/{id}/open-file", post(external_editor::open_file))
        .route("/fs/suggest", get(repos::suggest))
        .route("/github/repos", get(repos::search))
        .route("/projects/clone", post(repos::clone))
        .route("/projects/{id}", get(projects::show).patch(projects::update))
        .route("/projects/{id}/icon/{sha}", get(projects::icon_photo))
        .route("/labels", get(labels::list).post(labels::create))
        .route("/project-folders", get(project_folders::list).post(project_folders::create))
        .route("/project-folders/{id}", axum::routing::patch(project_folders::update).delete(project_folders::remove))
        .route("/labels/{id}", axum::routing::patch(labels::update).delete(labels::remove))
        .route("/projects/{id}/labels/{label_id}", axum::routing::put(labels::assign))
        .route("/projects/{id}/sessions", get(sessions::list).post(sessions::create))
        .route("/projects/{id}/native-commands", get(native_commands::list))
        .route("/projects/{id}/sidebar", get(sessions::sidebar))
        .route("/projects/{id}/attachments", post(attachments::upload).layer(axum::extract::DefaultBodyLimit::max(attachments::MAX_UPLOAD_BODY_BYTES)))
        .route("/attachments/{id}", get(attachments::show).delete(attachments::remove))
        .route("/attachments/{id}/content", get(attachments::content))
        .route("/projects/{id}/terminals", get(terminals::list).post(terminals::create))
        .route("/terminals/{id}", axum::routing::patch(terminals::rename).delete(terminals::remove))
        .route("/terminals/{id}/kill", post(terminals::kill))
        .route("/terminals/{id}/screen", get(terminals::screen))
        .route("/terminals/{id}/capture", get(terminals::capture))
        .route("/terminals/{id}/ticket", post(terminals::ticket))
        .route("/terminal-ws/{ticket}", get(terminals::ws))
        .route("/usage", get(usage::get_usage))
        .route("/usage/dashboard", get(usage::get_dashboard))
        .route("/usage/capacity", get(usage::capacity))
        .route("/usage/accounts", get(account_usage::get))
        .route("/admin/update-readiness", get(admin::readiness))
        .route("/updates/settings", get(admin::update_settings).put(admin::save_update_settings))
        .route("/updates/web-release", get(admin::web_release))
        .route("/updates/check", post(admin::check_update))
        .route("/updates/apply", post(admin::apply_update))
        .route("/admin/shutdown", post(admin::shutdown))
        .route("/admin/shutdown-if-idle", post(admin::shutdown_if_idle))
        .route("/admin/metrics", get(admin::metrics))
        .route("/admin/diagnostics", post(admin::diagnostics))
        .route("/admin/update-receipts/import", post(admin::import_receipts))
        .route("/updates", get(admin::list_updates))
        .route("/presence", post(presence::post))
        .route("/voice", get(voice::status))
        .route("/voice/install", post(voice::retry))
        .route("/voice/transcriptions", post(voice::transcribe).layer(axum::extract::DefaultBodyLimit::max(voice::MAX_BODY_BYTES)))
        .route("/web-push", get(web_push::configuration).put(web_push::subscribe).delete(web_push::unsubscribe))
        .route("/notifications", get(notifications::list))
        .route("/notifications/delivered", post(notifications::delivered))
        .route("/notifications/read-all", post(notifications::read_all))
        .route("/notifications/{id}/read", post(notifications::read))
        .route("/schedules", get(schedules::list))
        .route("/projects/{id}/schedules", post(schedules::create))
        .route("/schedules/{id}", get(schedules::show).patch(schedules::update))
        .route("/schedules/{id}/pause", post(schedules::pause))
        .route("/schedules/{id}/resume", post(schedules::resume))
        .route("/schedules/{id}/delete", post(schedules::delete))
        .route("/schedules/{id}/run", post(schedules::run_now))
        .route("/schedules/{id}/runs", get(schedules::runs))
        .route("/schedules/{id}/webhook", post(schedules::set_webhook))
        .route("/hooks/schedules/{id}", post(schedules::receive_hook))
        .route("/sessions/{id}/context", get(context::get_usage))
        .route("/sessions/{id}/model-input", get(context::get_model_input))
        .route("/sessions/{id}/compact", post(context::post_compact))
        .route("/sessions/{id}/rewind", post(sessions::rewind))
        .route("/sessions/{id}/followups", get(followups::get_list).post(followups::post_add))
        .route("/sessions/{id}/followups/{fid}", axum::routing::delete(followups::delete))
        .route("/sessions/{id}/followups/{fid}/start", post(followups::post_start))
        .route("/sessions/{id}/goals", get(goals::get_list).post(goals::post_add))
        .route("/sessions/{id}/goals/reorder", post(goals::post_reorder))
        .route("/sessions/{id}/goals/{goal_id}", axum::routing::patch(goals::patch))
        .route("/sessions/{id}/agent-runs", get(agents::list))
        .route("/main", get(main_chat::show))
        .route("/main/seen", post(main_chat::seen))
        .route("/main/replies", post(main_chat::reply))
        .route("/main/jobs/{id}/cancel", post(main_chat::cancel))
        .route("/agent-runs/{id}", get(agents::show))
        .route("/agent-runs/{id}/cancel", post(agents::cancel))
        .route("/sessions/{id}/tasks", get(tasks::list).post(tasks::start))
        .route("/projects/{id}/scripts", get(project_scripts::list).post(project_scripts::create))
        .route("/projects/{id}/scripts/{script}", put(project_scripts::update).delete(project_scripts::remove))
        .route("/sessions/{id}/scripts/{script}/run", post(project_scripts::run))
        .route("/projects/{id}/setup", get(project_scripts::setup_status))
        .route("/sessions/{id}/file-changes", get(changes::list))
        .route("/sessions/{id}/file-changes/page", get(changes::page))
        .route("/sessions/{id}/file-changes/ids", get(changes::group_ids))
        .route("/sessions/{id}/file-changes/undo", post(changes::undo))
        .route("/sessions/{id}/file-changes/redo", post(changes::redo))
        .route("/sessions/{id}/review", get(changes::review))
        .route("/file-changes/{id}/diff", get(changes::diff))
        .route("/projects/{id}/trash", get(storage::list_trash))
        .route("/trash/{id}/restore", post(storage::restore_trash))
        .route("/trash/{id}/delete", post(storage::delete_trash))
        .route("/tasks/{id}", get(tasks::show))
        .route("/tasks/{id}/output", get(tasks::output))
        .route("/tasks/{id}/wait", get(tasks::wait))
        .route("/tasks/{id}/cancel", post(tasks::cancel))
        .route("/projects/{id}/files", get(files::list))
        .route("/projects/{id}/files/content", get(files::content).put(files::save))
        .route("/projects/{id}/files/raw", get(files::raw))
        .route("/projects/{id}/files/op", post(files::op))
        .route("/projects/{id}/files/upload", post(files::upload).layer(axum::extract::DefaultBodyLimit::max(7 * 1024 * 1024 + 512 * 1024)))
        .route("/projects/{id}/files/ticket", post(files::ticket))
        .route("/file-tickets/{ticket}", get(files::by_ticket))
        .route("/projects/{id}/git/status", get(git::status))
        .route("/projects/{id}/git/context", get(git_context::show))
        .route("/projects/{id}/git/stashes", get(git::stashes))
        .route("/projects/{id}/git/stash-save", post(git::stash_save))
        .route("/projects/{id}/git/review", post(git::review))
        .route("/projects/{id}/git/confirm", post(git::confirm_git))
        .route("/projects/{id}/git/diff", get(git::diff))
        .route("/projects/{id}/git/log", get(git::log))
        .route("/projects/{id}/git/branches", get(git::branches).post(git::create_branch))
        .route("/projects/{id}/git/switch", post(git::switch_branch))
        .route("/projects/{id}/git/stage", post(git::stage))
        .route("/projects/{id}/git/unstage", post(git::unstage))
        .route("/projects/{id}/git/commit", post(git::commit))
        .route("/projects/{id}/git/hunks", get(git::hunks))
        .route("/projects/{id}/git/stage-hunks", post(git::stage_hunks))
        .route("/projects/{id}/git/fetch", post(git::fetch))
        .route("/projects/{id}/git/pull", post(git::pull))
        .route("/projects/{id}/git/push", post(git::push))
        .route("/projects/{id}/git/merge", post(git::merge))
        .route("/projects/{id}/worktrees", get(worktrees::list).post(worktrees::create))
        .route("/projects/{id}/worktrees/prune", post(worktrees::prune))
        .route("/worktrees/{id}", delete(worktrees::remove))
        .route("/worktrees/{id}/merge", post(worktrees::merge))
        .route("/worktrees/{id}/review", post(worktrees::review))
        .route("/worktrees/{id}/recovery", get(worktrees::recovery))
        .route("/worktrees/{id}/restore", post(worktrees::restore))
        .route("/projects/{id}/recovery", get(projects::recovery))
        .route("/projects/{id}/restore", post(projects::restore))
        .route("/sessions/{id}/worktree", post(worktrees::enter))
        .route("/projects/{id}/git/branches/rename", post(git::rename_branch))
        .route("/projects/{id}/git/commits/{rev}", get(git::show_commit))
        .route("/projects/{id}/git/compare", get(git::compare))
        .route("/sessions/search", get(sessions::search))
        .route("/sessions/{id}/find", get(sessions::find))
        .route("/recall", get(recall::get))
        .route("/memory", get(memory::list))
        .route("/sessions/{id}/delete", post(sessions::delete_permanently))
        .route("/sessions/{id}/title", post(titles::post_generate))
        .route("/sessions/{id}", get(sessions::show).patch(sessions::update))
        .route("/sessions/{id}/messages", get(sessions::messages).post(sessions::post_message))
        .route("/sessions/{id}/fork", post(sessions::fork))
        .route("/sessions/{id}/turns", get(runner::list).post(runner::create))
        .route("/sessions/{id}/tool-requests", post(approvals::create_request))
        .route("/turns/{id}", get(runner::show))
        .route("/turns/{id}/continuations", post(continuations::create))
        .route("/continuations/{id}/complete", post(continuations::complete))
        .route("/continuations/{id}/cancel", post(continuations::cancel))
        .route("/sessions/{id}/continuations", get(continuations::list))
        .route("/turns/{id}/cancel", post(runner::cancel))
        .route("/turns/{id}/retry", post(runner::retry))
        .route("/turns/{id}/acknowledge", post(runner::acknowledge))
        .route("/recovery", get(runner::recovery))
        .route("/sessions/{id}/remote-watches", get(remote_watches::list).post(remote_watches::create))
        .route("/remote-watches/{id}", get(remote_watches::show))
        .route("/remote-watches/{id}/cancel", post(remote_watches::cancel))
        .route("/remote-watches/{id}/check", post(remote_watches::check_now))
        .route("/tool-calls", get(approvals::list))
        .route("/tool-calls/{id}", get(approvals::show))
        .route("/tool-calls/{id}/decision", post(approvals::decide))
        .route("/tool-calls/{id}/answer", post(approvals::answer))
        .route("/audit", get(audit::list))
        .route("/sessions/{id}/tool-grants", get(approvals::list_grants))
        .route("/sessions/{id}/tool-grants/{tool}", axum::routing::delete(approvals::revoke_grant))
        .route("/tool-calls/{id}/cancel", post(approvals::cancel))
        .route("/tool-calls/{id}/observe", get(approvals::observe))
        .route("/tool-calls/{id}/review", post(approvals::review))
        .route("/tools", get(tools_list))
        .route("/secrets", get(models::list_secrets).post(models::create_secret))
        .route("/secrets/{id}", axum::routing::put(models::replace_secret).delete(models::delete_secret))
        .route("/model-profiles", get(models::list_profiles).post(models::create_profile))
        .route("/agent-backends", get(models::agent_backends))
        .route("/agent-backends/{protocol}/connect", post(models::connect_agent_backend))
        .route("/agent-backends/{protocol}/auth", get(agent_auth::status))
        .route("/agent-auth/alerts", get(agent_auth_watch::list))
        .route("/agent-backends/{protocol}/login", post(agent_auth::start))
        .route("/agent-backends/{protocol}/login/code", post(agent_auth::submit))
        .route("/agent-backends/{protocol}/login/cancel", post(agent_auth::cancel))
        .route("/agent-backends/{protocol}/logout", post(agent_auth::logout))
        .route("/model-profiles/{id}", axum::routing::put(models::update_profile).delete(models::delete_profile))
        .route("/model-profiles/{id}/check", post(models::check_profile))
        .route("/model-profiles/{id}/models", get(models::catalog))
        .route("/model-profiles/{id}/available-models", get(models::available_models))
        .route("/settings/registry", get(settings::get_registry))
        .route("/source-settings", get(source_settings::list))
        .route("/settings/effective", get(settings::get_effective))
        .route("/daemon-setup", get(setup::show).put(setup::complete))
        .route("/settings/{scope}/{scope_id}/{key}", axum::routing::put(settings::put))
        .route("/recent", get(workspace::list))
        .route("/recent/touch", post(workspace::touch))
        .route("/recent/{id}", axum::routing::patch(workspace::update))
        .route("/layouts/{device}", get(workspace::get_layout).put(workspace::put_layout))
        .route("/definitions", get(definitions::list))
        .route("/definitions/{kind}", post(definitions::create))
        .route("/definitions/{kind}/{id}", get(definitions::show).put(definitions::update).delete(definitions::delete))
        // 인증 없이 접근 가능한 경로(origin 검사는 handler 안에서 수행)
        .route("/health", get(web::health))
        .route("/auth/refresh", post(auth::browser_refresh))
        .route("/auth/logout", post(auth::browser_logout))
        .route("/auth/pairing", post(pairing::redeem))
        .route("/auth/pairing/claim", post(pairing::claim))
        .route("/pairings", get(pairing::list).post(pairing::create))
        .route("/pairings/{id}", axum::routing::delete(pairing::revoke))
        .route("/pairings/{id}/requests/{request_id}", post(pairing::approve).delete(pairing::reject))
        .fallback(|| async { error::ApiError::not_found("요청한 API가 없습니다") })
        .layer(axum::middleware::from_fn_with_state(app.clone(), auth::origin_guard))
        .layer(axum::middleware::from_fn_with_state(app.clone(), web::reject_when_shutting_down))
        .layer(tower_http::limit::RequestBodyLimitLayer::new(e2ee::MAX_BODY))
        .layer(axum::middleware::from_fn(web::protocol_guard))
        .layer(axum::middleware::from_fn(web::request_context))
        .layer(axum::middleware::from_fn_with_state(app.clone(), e2ee::require_encryption));
    Router::new().route("/api/e2ee", get(e2ee::upgrade))
        .nest("/api/v1", api).merge(web::static_routes(&app))
        .with_state(app)
}
