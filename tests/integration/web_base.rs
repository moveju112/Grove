use crate::common;

use common::{TestServer, config};
use reqwest::{Method, StatusCode};

#[test]
fn deployment_base_is_a_safe_path() {
    for (input, expected) in [("", "/"), ("/", "/"), (" grove ", "/grove/"), ("/a//b/", "/a/b/")] {
        assert_eq!(grove::web::normalize_base(input).unwrap(), expected);
    }
    for input in ["//host", "https://host", "/api", "/api/v1", "/a/../b", "/a/./b", "/%2e", "/a?b", "/a#b", "/a\\b", "/a\nb"] {
        assert!(grove::web::normalize_base(input).is_err(), "{input:?}");
    }
}

#[tokio::test]
async fn static_mount_preserves_api_and_asset_boundaries() {
    for base in ["/", "/grove/"] {
        let dir = tempfile::tempdir().unwrap();
        let web = dir.path().join("web");
        std::fs::create_dir_all(web.join("assets")).unwrap();
        std::fs::write(web.join("index.html"), "<!doctype html><title>fixture</title>").unwrap();
        std::fs::write(web.join("assets/app.js"), "/* fixture */").unwrap();
        let mut cfg = config(&dir.path().join("data"));
        cfg.web_dir = Some(web);
        cfg.web_base = base.into();
        let server = TestServer::start_with(dir, cfg).await;
        for path in [base.to_string(), format!("{base}nested/path")] {
            let response = server.raw(Method::GET, &path, None, None, None).await;
            assert_eq!(response.status(), StatusCode::OK, "{path}");
            assert!(response.text().await.unwrap().contains("<title>fixture</title>"));
        }
        for path in ["/api".to_string(), "/api/not-found".into(), "/api/v1/not-found".into(), format!("{base}api/not-found"), format!("{base}assets/missing.js")] {
            let response = server.raw(Method::GET, &path, None, None, None).await;
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
            assert!(!response.text().await.unwrap().contains("<title>fixture</title>"));
        }
        let (status, _) = server.get("/api/v1/auth/whoami").await;
        assert_eq!(status, StatusCode::OK);
        if base != "/" {
            assert_eq!(server.raw(Method::GET, "/", None, None, None).await.status(), StatusCode::NOT_FOUND);
        }
    }
}

/// 미리 압축한 사본은 브라우저가 받을 수 있을 때만 보내고, 형식은 원본과 같다.
#[tokio::test]
async fn hashed_assets_use_precompressed_copies_only_when_accepted() {
    let dir = tempfile::tempdir().unwrap();
    let web = dir.path().join("web");
    std::fs::create_dir_all(web.join("assets")).unwrap();
    for (file, body) in [("index.html", "shell"), ("assets/app.js", "original"), ("assets/app.js.br", "brotli"), ("assets/app.js.gz", "gzip"), ("assets/only.js", "only")] {
        std::fs::write(web.join(file), body).unwrap();
    }
    let mut cfg = config(&dir.path().join("data"));
    cfg.web_dir = Some(web);
    let server = TestServer::start_with(dir, cfg).await;
    for (path, accept, encoding, body) in [
        ("app.js", "gzip, deflate, br", Some("br"), "brotli"), ("app.js", "gzip, deflate", Some("gzip"), "gzip"),
        ("app.js", "identity", None, "original"), ("only.js", "gzip, br", None, "only"),
    ] {
        let response = reqwest::Client::new().get(format!("{}/assets/{path}", server.base)).header("accept-encoding", accept).send().await.unwrap();
        let header = |name: &str| response.headers().get(name).map(|value| value.to_str().unwrap().to_owned());
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(header("content-encoding").as_deref(), encoding, "{path} {accept}");
        assert_eq!(header("vary").as_deref(), Some("accept-encoding"));
        assert!(header("content-type").unwrap().contains("javascript"), "{path} {accept}");
        assert!(header("cache-control").unwrap().contains("immutable"));
        assert_eq!(response.text().await.unwrap(), body);
    }
}

/// 수정 시각이 더 이르거나 같은 초에 바뀐 배포(되돌리기 포함)도 브라우저가 새 화면으로 받아야 한다.
#[tokio::test]
async fn shell_documents_ignore_modification_time_validators() {
    let dir = tempfile::tempdir().unwrap();
    let web = dir.path().join("web");
    std::fs::create_dir_all(web.join("fonts")).unwrap();
    for file in ["index.html", "sw.js", "manifest.webmanifest", "fonts/a.woff2"] {
        std::fs::write(web.join(file), "fixture").unwrap();
    }
    let mut cfg = config(&dir.path().join("data"));
    cfg.web_dir = Some(web);
    let server = TestServer::start_with(dir, cfg).await;
    let get = async |path: &str| {
        let later = "Fri, 01 Jan 2100 00:00:00 GMT";
        reqwest::Client::new().get(format!("{}{path}", server.base)).header("if-modified-since", later).send().await.unwrap().status()
    };
    for path in ["/", "/nested/path", "/index.html", "/sw.js", "/manifest.webmanifest"] {
        assert_eq!(get(path).await, StatusCode::OK, "{path}");
    }
    // 내용이 바뀌지 않는 큰 글꼴은 다시 받지 않는다.
    assert_eq!(get("/fonts/a.woff2").await, StatusCode::NOT_MODIFIED);
}
