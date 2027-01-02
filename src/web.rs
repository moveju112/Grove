//! 동일 origin 정적 웹앱 제공(WEB-012)과 health·종료 중 접수 차단.

use crate::App;
use crate::error::ApiError;
use axum::Json;
use axum::Router;
use axum::extract::{MatchedPath, Request, State};
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde_json::json;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;

pub async fn health(State(app): State<App>) -> Json<serde_json::Value> {
    let db_ok = app.db.call(|c| Ok(c.query_row("SELECT 1", [], |r| r.get::<_, i64>(0))?)).await.is_ok();
    Json(json!({
        "status": if app.db.recovery_reason().is_some() { "recovery_required" } else if app.is_shutting_down() { "stopping" } else if db_ok { "ready" } else { "degraded" },
        "storage_error": app.db.recovery_reason(),
        "version": crate::VERSION,
        "protocol": crate::PROTOCOL_VERSION,
        "capabilities": crate::CAPABILITIES,
        "db": db_ok,
        "schema": app.db.schema_version(),
        // 서버 공개키는 이미 연결 링크에 실려 공개되는 값이다. 로그인 전 화면이 링크가 이 서버의 것인지 대조한다.
        "e2ee_key": app.e2ee.public_key(),
        // 진단용(UI-031): 실행 중인 빌드 대상
        "target": format!("{}-{}", std::env::consts::ARCH, std::env::consts::OS),
    }))
}

/// 종료가 시작되면 새 상태 변경 요청을 받지 않는다(ARCH-012). 조회는 허용한다.
pub async fn reject_when_shutting_down(State(app): State<App>, req: Request, next: Next) -> Response {
    if req.uri().path() != "/health"
        && let Some(error) = app.db.recovery_error()
    {
        return error.into_response();
    }
    if app.is_shutting_down() && req.method() != Method::GET {
        return ApiError::new(axum::http::StatusCode::SERVICE_UNAVAILABLE, "shutting_down", "서버가 종료 중입니다")
            .retryable()
            .into_response();
    }
    next.run(req).await
}

pub const PROTOCOL_HEADER: &str = "x-grove-protocol";
/// 요청에 필요한 기능 목록(쉼표 구분). 없으면 기능 검사를 하지 않는다(CLI·도구 호환).
pub const REQUIRE_HEADER: &str = "x-grove-require";
pub const REQUEST_ID_HEADER: &str = "x-request-id";

/// 요청 ID는 실행 중복 방지 키가 아니다(NET-003). UUID만 받아 로그 주입·임의 데이터 반사를 막는다.
/// 응답 대기 timeout으로 서버의 변경 처리를 중단하지 않는다. 취소는 자원별 cancel API가 담당한다.
pub async fn request_context(mut req: Request, next: Next) -> Response {
    use tracing::Instrument;
    let began = std::time::Instant::now();
    // 요청의 실제 URI·query·비표준 method 대신 서버에 등록된 템플릿과 고정 분류만 기록한다.
    let route = req.extensions().get::<MatchedPath>().cloned();
    let transport = if req.extensions().get::<crate::e2ee::Encrypted>().is_some() { "encrypted" } else { "http" };
    let method = match *req.method() {
        Method::GET => "GET", Method::HEAD => "HEAD", Method::POST => "POST", Method::PATCH => "PATCH",
        Method::PUT => "PUT", Method::DELETE => "DELETE", Method::OPTIONS => "OPTIONS", _ => "other",
    };
    let id = req.headers().get(REQUEST_ID_HEADER)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| uuid::Uuid::parse_str(s).ok())
        .unwrap_or_else(uuid::Uuid::new_v4)
        .to_string();
    let header_id = HeaderValue::from_str(&id).expect("UUID header");
    req.headers_mut().insert(REQUEST_ID_HEADER, header_id.clone());
    let span = tracing::info_span!("http_request", request_id = %id, method);
    let mut response = next.run(req).instrument(span).await;
    // Axum extractor·라우터·body limit의 비정형 오류도 공통 형태로 만든다. 원문은 노출하지 않는다.
    let status = response.status();
    let is_json = response.headers().get(header::CONTENT_TYPE)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|h| h.split(';').next() == Some("application/json"));
    if !is_json && (status.is_client_error() || status.is_server_error()) {
        let (code, message) = match status {
            StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY => ("invalid_request", "요청 형식이 올바르지 않습니다"),
            StatusCode::NOT_FOUND => ("not_found", "요청한 API가 없습니다"),
            StatusCode::METHOD_NOT_ALLOWED => ("method_not_allowed", "허용되지 않는 요청 방식입니다"),
            StatusCode::PAYLOAD_TOO_LARGE => ("payload_too_large", "요청 본문이 너무 큽니다"),
            StatusCode::UNSUPPORTED_MEDIA_TYPE => ("unsupported_media_type", "지원하지 않는 요청 형식입니다"),
            _ => ("http_error", "HTTP 요청을 처리하지 못했습니다"),
        };
        let headers = response.headers().clone();
        response = ApiError::new(status, code, message).into_response();
        for (name, value) in &headers {
            if name != header::CONTENT_TYPE && name != header::CONTENT_LENGTH {
                response.headers_mut().insert(name.clone(), value.clone());
            }
        }
    }
    response.headers_mut().insert(REQUEST_ID_HEADER, header_id);
    let elapsed_ms = began.elapsed().as_millis() as u64;
    let route = route.as_ref().map(MatchedPath::as_str).unwrap_or("unmatched");
    let status_code = status.as_u16();
    // 스트리밍은 전체 수명이 아니라 응답 헤더까지의 소요 시간이다.
    if status.is_server_error() {
        tracing::warn!(request_id = %id, method, route, transport, status = status_code, elapsed_ms, "API 응답");
    } else if elapsed_ms >= 500 {
        tracing::info!(request_id = %id, method, route, transport, status = status_code, elapsed_ms, "느린 API 응답");
    } else {
        tracing::debug!(request_id = %id, method, route, transport, status = status_code, elapsed_ms, "API 응답");
    }
    response
}

/// 클라이언트·서버 protocol 호환(DEC-014, WEB-022).
/// - 모든 API 응답에 서버 protocol을 붙여 오래 열린 탭이 불일치를 알게 한다.
/// - 클라이언트가 다른 protocol을 밝히고 보낸 변경 요청은 실행하지 않는다(헤더가 없으면 CLI·도구로 보고 허용).
pub async fn protocol_guard(req: Request, next: Next) -> Response {
    let sent = req.headers().get(PROTOCOL_HEADER).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u32>().ok());
    if let Some(p) = sent
        && p != crate::PROTOCOL_VERSION
        && req.method() != Method::GET
    {
        let mut r = ApiError::conflict("protocol_mismatch", "화면 버전이 서버와 맞지 않아 요청을 실행하지 않았습니다. 새로고침하세요")
            .with_details(json!({ "client_protocol": p, "server_protocol": crate::PROTOCOL_VERSION }))
            .into_response();
        r.headers_mut().insert(PROTOCOL_HEADER, HeaderValue::from(crate::PROTOCOL_VERSION));
        return r;
    }
    // 기능 협상(NET-001): 클라이언트가 밝힌 기능 중 이 서버에 없는 것이 있으면 실행하지 않는다.
    let missing: Vec<String> = req
        .headers()
        .get(REQUIRE_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').map(str::trim).filter(|c| !c.is_empty() && !crate::CAPABILITIES.contains(c)).map(String::from).collect())
        .unwrap_or_default();
    if !missing.is_empty() {
        let mut r = ApiError::conflict("capability_missing", "이 서버는 요청한 기능을 지원하지 않습니다. 서버를 업데이트하세요")
            .with_details(json!({ "missing": missing, "server_capabilities": crate::CAPABILITIES }))
            .into_response();
        r.headers_mut().insert(PROTOCOL_HEADER, HeaderValue::from(crate::PROTOCOL_VERSION));
        return r;
    }
    let mut r = next.run(req).await;
    r.headers_mut().insert(PROTOCOL_HEADER, HeaderValue::from(crate::PROTOCOL_VERSION));
    r
}

/// index.html의 인라인 스크립트만 hash로 허용하는 CSP. `unsafe-inline` 스크립트는 허용하지 않는다.
pub fn csp_for(index_html: &str) -> String {
    use base64::Engine;
    use sha2::{Digest, Sha256};
    let re = regex::Regex::new(r"(?s)<script(?P<attrs>[^>]*)>(?P<body>.*?)</script>").expect("regex");
    let mut hashes = vec![];
    for c in re.captures_iter(index_html) {
        if c["attrs"].contains("src=") {
            continue;
        }
        let digest = Sha256::digest(c["body"].as_bytes());
        hashes.push(format!("'sha256-{}'", base64::engine::general_purpose::STANDARD.encode(digest)));
    }
    format!(
        "default-src 'self'; script-src 'self' {}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; \
         connect-src 'self'; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        hashes.join(" ")
    )
}

/// 웹 산출물이 실행 중에 교체되어도 맞는 CSP를 쓰도록 index.html의 mtime·크기가 바뀌면 다시 계산한다.
struct CspCache {
    path: std::path::PathBuf,
    cur: std::sync::Mutex<Option<((std::time::SystemTime, u64), HeaderValue)>>,
}

impl CspCache {
    fn get(&self) -> Option<HeaderValue> {
        let meta = std::fs::metadata(&self.path).ok();
        let stamp = meta.as_ref().map(|m| (m.modified().unwrap_or(std::time::UNIX_EPOCH), m.len()));
        let mut g = self.cur.lock().expect("csp cache");
        if let (Some(s), Some((cs, v))) = (stamp, g.as_ref()) {
            if s == *cs {
                return Some(v.clone());
            }
        }
        let html = std::fs::read_to_string(&self.path).unwrap_or_default();
        let v = HeaderValue::from_str(&csp_for(&html)).ok()?;
        if let Some(s) = stamp {
            *g = Some((s, v.clone()));
        }
        Some(v)
    }
}

pub fn normalize_base(input: &str) -> Result<String, String> {
    let input = input.trim();
    if input.starts_with("//") || input.chars().any(|c| matches!(c, ':' | '?' | '#' | '\\' | '%') || c.is_control()) {
        return Err("GROVE_WEB_BASE는 URL이 아닌 안전한 경로여야 합니다".into());
    }
    let parts: Vec<_> = input.split('/').filter(|s| !s.is_empty()).collect();
    if parts.iter().any(|s| matches!(*s, "." | "..")) || parts.first() == Some(&"api") {
        return Err("GROVE_WEB_BASE의 예약 경로 또는 상대 경로는 사용할 수 없습니다".into());
    }
    Ok(if parts.is_empty() { "/".into() } else { format!("/{}/", parts.join("/")) })
}

/// 문서·service worker·manifest는 수정 시각으로 재검증하지 않는다. 같은 초에 바뀌었거나 더 먼저 빌드한 판으로 되돌린
/// 배포에 304를 보내면 브라우저가 이전 화면에 머문다. 크고 내용이 바뀌지 않는 글꼴·이미지만 재검증한다.
async fn always_send_shell(mut req: Request) -> Request {
    let extension = req.uri().path().rsplit('/').next().and_then(|name| name.rsplit_once('.')).map(|(_, ext)| ext);
    if !matches!(extension, Some("woff2" | "png" | "svg")) {
        req.headers_mut().remove(header::IF_MODIFIED_SINCE);
    }
    req
}

pub fn static_routes(app: &App) -> Router<App> {
    let Some(dir) = app.cfg.web_dir.clone() else {
        return Router::new();
    };
    let index = dir.join("index.html");
    let csp_cache = std::sync::Arc::new(CspCache { path: index.clone(), cur: std::sync::Mutex::new(None) });
    // 이름에 내용 hash가 있는 자산만 빌드가 함께 만든 .br·.gz 사본으로 보낸다. 사본이 없거나 브라우저가 받지 않으면 원본을 보낸다.
    // 해시된 자산은 장기 cache, 나머지(index, sw, manifest)는 매번 재검증
    let assets = Router::new()
        .nest_service("/assets", ServeDir::new(dir.join("assets")).precompressed_br().precompressed_gzip())
        .layer(SetResponseHeaderLayer::overriding(header::VARY, HeaderValue::from_static("accept-encoding")))
        .layer(SetResponseHeaderLayer::overriding(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable")));
    let files = ServeDir::new(&dir).fallback(ServeFile::new(index));
    let rest = Router::new()
        .route_service("/", files.clone())
        .route_service("/{*path}", files)
        .layer(axum::middleware::map_request(always_send_shell))
        .layer(SetResponseHeaderLayer::overriding(header::CACHE_CONTROL, HeaderValue::from_static("no-cache")));
    let routes = Router::new()
        .route("/api", axum::routing::any(|| async { crate::error::ApiError::not_found("요청한 API가 없습니다") }))
        .route("/api/{*path}", axum::routing::any(|| async { crate::error::ApiError::not_found("요청한 API가 없습니다") }))
        .merge(assets)
        .merge(rest)
        .layer(SetResponseHeaderLayer::if_not_present(header::CONTENT_SECURITY_POLICY, move |_: &axum::http::Response<_>| csp_cache.get()))
        .layer(SetResponseHeaderLayer::if_not_present(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::if_not_present(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")));
    if app.cfg.web_base == "/" {
        routes
    } else {
        Router::new().nest(&app.cfg.web_base, routes)
    }
}
