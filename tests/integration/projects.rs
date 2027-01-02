//! 프로젝트 제거(보관)와 실제 디렉터리 삭제 분리(PROJECT-003).
use crate::common;

use common::*;
use reqwest::{Method, StatusCode};
use serde_json::json;

/// PROJECT-001: 숨김을 포함한 서버 폴더 둘러보기와 기존 폴더 등록.
#[tokio::test]
async fn browse_dirs_and_register_only_existing_folders() {
    let s = TestServer::start().await;
    let base = s.make_project_dir("browse");
    std::fs::create_dir(base.join("alpha")).unwrap();
    std::fs::create_dir(base.join(".hidden")).unwrap();
    std::fs::write(base.join("file.txt"), "x").unwrap();
    let q = |p: &std::path::Path, extra: &str| format!("/api/v1/fs/dirs?path={}{extra}", urlencode(&p.to_string_lossy()));
    let (st, v) = s.get(&q(&base, "")).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let names: Vec<&str> = v["entries"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap()).collect();
    assert_eq!(names, vec![".hidden", "alpha"], "숨김 폴더도 기본으로 표시하고 파일은 제외한다");
    assert_eq!(v["parent"].as_str().unwrap(), base.canonicalize().unwrap().parent().unwrap().to_str().unwrap());
    let (_, v) = s.get(&q(&base, "&hidden=false")).await;
    assert_eq!(v["entries"].as_array().unwrap().len(), 2);
    let (st, _) = s.get(&q(&base.join("nope"), "")).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    let (st, _) = s.get("/api/v1/fs/dirs?path=relative/dir").await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let r = s.raw(Method::GET, &q(&base, ""), None, None, Some("bad-token")).await;
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED, "인증 필요");

    // 없는 경로는 만들지 않는다. 이전 클라이언트의 create 플래그도 부작용을 만들지 않는다.
    let new = base.join("fresh");
    let (st, _) = s.post("/api/v1/projects", json!({ "root_path": new })).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    assert!(!new.exists());
    let (st, v) = s.post("/api/v1/projects", json!({ "root_path": new, "create": true })).await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "{v}");
    assert!(!new.exists());
    let deep = base.join("missing-parent").join("child");
    let (st, v) = s.post("/api/v1/projects", json!({ "root_path": deep, "create": true })).await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "{v}");
    assert!(!base.join("missing-parent").exists(), "상위 폴더까지 만들지 않는다");
    // 기존 폴더는 정상 등록한다.
    let (st, v) = s.post("/api/v1/projects", json!({ "root_path": base.join("alpha") })).await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(v["name"], "alpha");
}

/// PROJECT-002: 아이콘 설정·해제와 이름순·최근 활동순 정렬.
#[tokio::test]
async fn project_icon_and_sort_by_recent_activity() {
    let s = TestServer::start().await;
    let a = s.create_project("aaa").await;
    let b = s.create_project("bbb").await;
    let (aid, bid) = (a["id"].as_str().unwrap().to_string(), b["id"].as_str().unwrap().to_string());
    assert!(a["icon"].is_null());
    let (st, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{aid}"), json!({ "expected_revision": a["revision"], "icon": "🌱" })).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["icon"], "🌱");
    assert_eq!(v["name"], "aaa", "이름은 그대로");
    let (st, _) = s.send(Method::PATCH, &format!("/api/v1/projects/{aid}"), json!({ "expected_revision": v["revision"], "icon": "123456789" })).await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "너무 긴 아이콘 거부");
    // icon 필드 없이 이름만 바꾸면 아이콘 유지, null이면 해제
    let (_, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{aid}"), json!({ "expected_revision": v["revision"], "name": "aaa2" })).await;
    assert_eq!(v["icon"], "🌱");
    let (_, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{aid}"), json!({ "expected_revision": v["revision"], "icon": null })).await;
    assert!(v["icon"].is_null(), "{v}");

    let order = |v: &serde_json::Value| v.as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
    let (_, v) = s.get("/api/v1/projects?sort=name").await;
    assert_eq!(order(&v), vec![aid.clone(), bid.clone()]);
    // bbb에 대화 활동이 생기면 최근 활동순에서 앞
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    s.create_session(&bid).await;
    let (_, v) = s.get("/api/v1/projects?sort=recent").await;
    assert_eq!(order(&v), vec![bid.clone(), aid.clone()], "{v}");
    let pb = v.as_array().unwrap().iter().find(|p| p["id"] == bid.as_str()).unwrap();
    assert_ne!(pb["last_activity_at"], pb["updated_at"], "대화 활동 시각이 반영된다");
    let (st, _) = s.get("/api/v1/projects?sort=size").await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn project_photo_is_revisioned_and_only_the_current_png_is_served() {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let server = TestServer::start().await;
    let project = server.create_project("photo").await;
    let path = format!("/api/v1/projects/{}", project["id"].as_str().unwrap());
    let revision = &project["revision"];
    let patch = |body| server.send(Method::PATCH, &path, body);

    let (status, _) = patch(json!({ "expected_revision": revision, "icon_color": 50 })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = patch(json!({ "expected_revision": revision, "icon_photo_base64": "YnJva2Vu" })).await;
    assert!(!status.is_success());
    let (status, saved) = patch(json!({ "expected_revision": revision, "icon_color": 2,
        "icon_photo_base64": STANDARD.encode(include_bytes!("../fixtures/images/animated.gif")) })).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["icon_color"], 2);
    let photo = format!("{path}/icon/{}", saved["icon_photo_sha256"].as_str().unwrap());
    let denied = server.raw(Method::GET, &photo, None, None, Some("")).await;
    assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);
    let (status, _) = patch(json!({ "expected_revision": revision, "icon_photo_base64": null })).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let image = server.raw(Method::GET, &photo, None, None, None).await;
    assert_eq!(image.status(), StatusCode::OK);
    assert_eq!(image.headers()["content-type"], "image/png");
    assert!(image.bytes().await.unwrap().starts_with(b"\x89PNG\r\n\x1a\n"));

    let (status, reset) = patch(json!({ "expected_revision": saved["revision"], "icon_photo_base64": null, "icon_color": null })).await;
    assert_eq!(status, StatusCode::OK);
    assert!(reset.get("icon_photo_sha256").is_none());
    assert!(reset.get("icon_color").is_none());
    assert_eq!(server.get(&photo).await.0, StatusCode::NOT_FOUND);
}

/// 폴더에 앱 아이콘이 있으면 추가할 때 바로 쓰고, 사용자가 지우면 글자 아이콘으로 돌아간다.
#[tokio::test]
async fn adding_a_project_uses_the_app_icon_in_its_folder() {
    let server = TestServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("web/public")).unwrap();
    image::RgbaImage::from_pixel(192, 192, image::Rgba([0, 0, 0, 0])).save(dir.path().join("web/public/icon-192.png")).unwrap();
    let (status, project) = server.post("/api/v1/projects", json!({ "root_path": dir.path() })).await;
    assert_eq!(status, StatusCode::CREATED, "{project}");
    let path = format!("/api/v1/projects/{}", project["id"].as_str().unwrap());
    let photo = format!("{path}/icon/{}", project["icon_photo_sha256"].as_str().unwrap());
    let image = server.raw(Method::GET, &photo, None, None, None).await;
    assert_eq!(image.status(), StatusCode::OK);
    assert!(image.bytes().await.unwrap().starts_with(b"\x89PNG\r\n\x1a\n"));
    let (status, reset) = server.send(Method::PATCH, &path, json!({ "expected_revision": project["revision"], "icon_photo_base64": null })).await;
    assert_eq!(status, StatusCode::OK, "{reset}");
    assert!(reset.get("icon_photo_sha256").is_none());
}

/// 등록한 뒤 폴더에 생긴 아이콘도 목록에서 골라 저장한다. 압축되지 않는 큰 그림도 저장 한도 안이어야 한다.
#[tokio::test]
async fn an_existing_project_picks_an_icon_from_its_folder() {
    let server = TestServer::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (_, project) = server.post("/api/v1/projects", json!({ "root_path": dir.path() })).await;
    let path = format!("/api/v1/projects/{}", project["id"].as_str().unwrap());
    let (status, empty) = server.get(&format!("{path}/icon-candidates")).await;
    assert_eq!((status, &empty["items"]), (StatusCode::OK, &json!([])), "{empty}");
    let mut seed = 1u32;
    image::RgbaImage::from_fn(256, 256, |_, _| {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        image::Rgba(seed.to_be_bytes())
    }).save(dir.path().join("logo.png")).unwrap();
    let (status, found) = server.get(&format!("{path}/icon-candidates")).await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(found["items"][0]["path"], "logo.png");
    let (status, saved) = server.send(Method::PATCH, &path, json!({ "expected_revision": project["revision"], "icon_photo_base64": found["items"][0]["png_base64"] })).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert!(saved["icon_photo_sha256"].is_string());
    let (status, _) = server.get("/api/v1/projects/missing/icon-candidates").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

/// PROJECT-008: 작업공간 고정과 색상 라벨의 생성·다중 할당·이름/색 수정·충돌 거절·삭제 영향.
#[tokio::test]
async fn pin_and_labels_create_assign_edit_and_delete() {
    let s = TestServer::start().await;
    let a = s.create_project("aaa").await;
    let b = s.create_project("bbb").await;
    let (aid, bid) = (a["id"].as_str().unwrap().to_string(), b["id"].as_str().unwrap().to_string());
    let order = |v: &serde_json::Value| v.as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
    // 고정한 프로젝트가 맨 위, 고정만 바꾸면 활동 시각은 그대로
    let (st, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{bid}"), json!({ "expected_revision": b["revision"], "pinned": true })).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert!(v["pinned_at"].is_string());
    assert_eq!(v["updated_at"], b["updated_at"]);
    let (_, list) = s.get("/api/v1/projects?sort=name").await;
    assert_eq!(order(&list), vec![bid.clone(), aid.clone()]);
    let pinned_at = v["pinned_at"].clone();
    let (_, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{bid}"), json!({ "expected_revision": v["revision"], "pinned": true })).await;
    assert_eq!(v["pinned_at"], pinned_at, "다시 고정해도 순서 유지");

    // 만들고 바로 할당
    let (st, urgent) = s.post("/api/v1/labels", json!({ "name": "  Urgent  ", "color": "red", "project_id": aid })).await;
    assert_eq!(st, StatusCode::CREATED, "{urgent}");
    assert_eq!(urgent["name"], "Urgent");
    assert_eq!(urgent["project_count"], 1);
    let uid = urgent["id"].as_str().unwrap().to_string();
    let (st, e) = s.post("/api/v1/labels", json!({ "name": "urgent", "color": "sky" })).await;
    assert_eq!((st, e["error"]["code"].as_str()), (StatusCode::CONFLICT, Some("label_name_taken")));
    let (st, e) = s.post("/api/v1/labels", json!({ "name": "x", "color": "#fff" })).await;
    assert_eq!(st, StatusCode::BAD_REQUEST, "{e}");
    let (st, e) = s.post("/api/v1/labels", json!({ "name": "   ", "color": "red" })).await;
    assert_eq!(e["error"]["code"], "label_name_empty", "{st}");
    let (_, front) = s.post("/api/v1/labels", json!({ "name": "Frontend", "color": "sky" })).await;
    let fid = front["id"].as_str().unwrap().to_string();
    // 다중 할당·재전송은 같은 결과
    for _ in 0..2 {
        let (st, p) = s.send(Method::PUT, &format!("/api/v1/projects/{aid}/labels/{fid}"), json!({ "assigned": true })).await;
        assert_eq!(st, StatusCode::OK, "{p}");
        let mut got: Vec<_> = p["labels"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        got.sort();
        let mut want = vec![uid.clone(), fid.clone()];
        want.sort();
        assert_eq!(got, want);
    }
    s.send(Method::PUT, &format!("/api/v1/projects/{bid}/labels/{uid}"), json!({ "assigned": true })).await;
    // 이름 바꾸기 충돌은 병합하지 않고 거절, 색도 함께 적용되지 않는다
    let (st, e) = s.send(Method::PATCH, &format!("/api/v1/labels/{fid}"), json!({ "expected_revision": front["revision"], "name": "URGENT", "color": "amber" })).await;
    assert_eq!((st, e["error"]["code"].as_str()), (StatusCode::CONFLICT, Some("label_name_taken")));
    let (_, labels) = s.get("/api/v1/labels").await;
    let f = labels.as_array().unwrap().iter().find(|l| l["id"] == fid.as_str()).unwrap();
    assert_eq!((f["name"].as_str(), f["color"].as_str()), (Some("Frontend"), Some("sky")));
    // 대소문자만 바꾸는 이름 변경과 색 변경은 할당을 유지한다
    let (st, v) = s.send(Method::PATCH, &format!("/api/v1/labels/{uid}"), json!({ "expected_revision": urgent["revision"], "name": "Priority", "color": "amber" })).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!((v["name"].as_str(), v["color"].as_str(), v["project_count"].as_i64()), (Some("Priority"), Some("amber"), Some(2)));
    let (st, _) = s.send(Method::PATCH, &format!("/api/v1/labels/{uid}"), json!({ "expected_revision": urgent["revision"], "color": "red" })).await;
    assert_eq!(st, StatusCode::CONFLICT, "오래된 revision");
    // 할당 해제
    let (_, p) = s.send(Method::PUT, &format!("/api/v1/projects/{aid}/labels/{fid}"), json!({ "assigned": false })).await;
    assert_eq!(p["labels"], json!([uid]));
    // 삭제: 할당이 모두 사라지고 영향 수를 돌려준다
    let (st, d) = s.send(Method::DELETE, &format!("/api/v1/labels/{uid}?expected_revision={}", v["revision"]), json!({})).await;
    assert_eq!(st, StatusCode::OK, "{d}");
    assert_eq!(d["affected_project_count"], 2);
    let (_, list) = s.get("/api/v1/projects").await;
    assert!(list.as_array().unwrap().iter().all(|p| p["labels"] == json!([])), "{list}");
    // 보관된 프로젝트에는 붙일 수 없다
    let (_, cur) = s.get(&format!("/api/v1/projects/{aid}")).await;
    s.send(Method::PATCH, &format!("/api/v1/projects/{aid}"), json!({ "expected_revision": cur["revision"], "archived": true })).await;
    let (st, e) = s.send(Method::PUT, &format!("/api/v1/projects/{aid}/labels/{fid}"), json!({ "assigned": true })).await;
    assert_eq!((st, e["error"]["code"].as_str()), (StatusCode::CONFLICT, Some("archived")));
}

fn urlencode(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~/".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

#[tokio::test]
async fn archive_removes_from_list_but_never_touches_directory() {
    let s = TestServer::start().await;
    let p = s.create_project("keep").await;
    let id = p["id"].as_str().unwrap().to_string();
    let root = std::path::PathBuf::from(p["root_path"].as_str().unwrap());
    std::fs::write(root.join("important.txt"), "data").unwrap();
    let sid = s.create_session(&id).await["id"].as_str().unwrap().to_string();

    let (st, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{id}"), json!({ "expected_revision": p["revision"], "archived": true })).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    // 디렉터리·파일 그대로
    assert_eq!(std::fs::read_to_string(root.join("important.txt")).unwrap(), "data");
    // 목록에서 빠지고 보관 목록에 있음
    let (_, list) = s.get("/api/v1/projects").await;
    assert!(list.as_array().unwrap().iter().all(|x| x["id"] != id.as_str()));
    let (_, arch) = s.get("/api/v1/projects?archived=true").await;
    assert!(arch.as_array().unwrap().iter().any(|x| x["id"] == id.as_str()));
    // 보관 중에는 실행 요청을 받지 않는다
    let (st, _) = s.post(&format!("/api/v1/projects/{id}/sessions"), json!({})).await;
    assert!(st.is_client_error());
    // 같은 경로 재등록은 중복으로 거부(복원으로 되살린다)
    let (st, e) = s.post("/api/v1/projects", json!({ "root_path": root })).await;
    assert_eq!(st, StatusCode::CONFLICT, "{e}");
    // 복원하면 대화 이력도 그대로
    let (st, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{id}"), json!({ "expected_revision": v["revision"], "archived": false })).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    let (st, sess) = s.get(&format!("/api/v1/sessions/{sid}")).await;
    assert_eq!(st, StatusCode::OK);
    assert!(sess["archived_at"].is_null());
    // 디렉터리를 밖에서 지우면 프로젝트는 남고 사용 불가로 표시된다(서버가 지우거나 다시 만들지 않음)
    std::fs::remove_dir_all(&root).unwrap();
    let (_, pv) = s.get(&format!("/api/v1/projects/{id}")).await;
    assert_eq!(pv["available"], false);
    assert!(!root.exists());
}

#[tokio::test]
async fn permanent_session_delete_requires_archive_title_and_no_dependents() {
    use common::fixture::{self, Fixture};
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let prof = s.fixture_profile(&f.base).await;
    let p = s.create_project("del").await;
    let pid = p["id"].as_str().unwrap().to_string();
    let (_, sv) = s.post(&format!("/api/v1/projects/{pid}/sessions"), json!({ "title": "지울 대화" })).await;
    let sid = sv["id"].as_str().unwrap().to_string();
    f.push(fixture::text("답"));
    let (_, t) = s.post(&format!("/api/v1/sessions/{sid}/turns"), json!({ "text": "질문", "profile_id": prof })).await;
    s.wait_status(t["turn"]["id"].as_str().unwrap(), "completed").await;
    s.post("/api/v1/recent/touch", json!({ "kind": "session", "project_id": pid, "resource_id": sid })).await;
    // API가 없어진 뒤에도 이전 버전에서 남긴 내용은 영구 삭제 범위에 포함한다.
    let legacy_key = format!("session:{sid}");
    let (legacy_sid, legacy_pid) = (sid.clone(), pid.clone());
    s.server.as_ref().unwrap().app.db.call(move |c| {
        c.execute("INSERT INTO drafts(resource_key,text,revision,device_name,updated_at) VALUES(?1,'legacy',1,'old','t')", [legacy_key])?;
        c.execute("INSERT INTO goals(id,session_id,title,status,position,created_at,updated_at) VALUES('g',?1,'legacy','pending',1,'t','t')", [&legacy_sid])?;
        c.execute("INSERT INTO remote_watches(id,project_id,session_id,title,url,status_pointer,success_values,failure_values,interval_secs,deadline_at,status,created_at,updated_at) VALUES('w',?1,?2,'legacy','https://example.com','/s','[]','[]',60,'t','watching','t','t')", [&legacy_pid, &legacy_sid])?;
        Ok(())
    }).await.unwrap();
    // 분기 대화
    let (_, fork) = s.post(&format!("/api/v1/sessions/{sid}/fork"), json!({ "from_seq": 1, "inherit_context": true })).await;
    let fid = fork["id"].as_str().unwrap().to_string();

    let del = |id: String, title: &'static str| {
        let s = &s;
        async move {
            let (_, cur) = s.get(&format!("/api/v1/sessions/{id}")).await;
            s.post(&format!("/api/v1/sessions/{id}/delete"), json!({ "expected_revision": cur["revision"], "confirm_title": title })).await
        }
    };
    let archive = |id: String| {
        let s = &s;
        async move {
            let (_, cur) = s.get(&format!("/api/v1/sessions/{id}")).await;
            s.send(Method::PATCH, &format!("/api/v1/sessions/{id}"), json!({ "expected_revision": cur["revision"], "archived": true })).await
        }
    };
    let (st, e) = del(sid.clone(), "지울 대화").await;
    assert_eq!((st, e["error"]["code"].clone()), (StatusCode::CONFLICT, json!("not_archived")));
    archive(sid.clone()).await;
    let (st, _) = del(sid.clone(), "다른 제목").await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, e) = del(sid.clone(), "지울 대화").await;
    assert_eq!(e["error"]["details"]["reason"], "forks", "{st} {e}");
    // 분기 대화 먼저 삭제
    archive(fid.clone()).await;
    let ftitle: &'static str = Box::leak(fork["title"].as_str().unwrap().to_string().into_boxed_str());
    let (st, e) = del(fid.clone(), ftitle).await;
    assert_eq!(st, StatusCode::OK, "{e}");
    let (st, e) = del(sid.clone(), "지울 대화").await;
    assert_eq!(st, StatusCode::OK, "{e}");
    let (st, _) = s.get(&format!("/api/v1/sessions/{sid}")).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    let (_, hits) = s.get("/api/v1/sessions/search?q=%EC%A7%88%EB%AC%B8&body=true&status=archived").await;
    assert_eq!(hits["total"], 0);
    let db = rusqlite::Connection::open(s.data_dir().join("grove.db")).unwrap();
    for (table, col) in [("messages", "session_id"), ("turns", "session_id"), ("tool_calls", "session_id"), ("goals", "session_id"), ("remote_watches", "session_id"), ("events", "session_id"), ("recent_items", "resource_id")] {
        let n: i64 = db.query_row(&format!("SELECT COUNT(*) FROM {table} WHERE {col} = ?1"), [&sid], |r| r.get(0)).unwrap();
        assert_eq!(n, 0, "{table}에 남음");
    }
    assert_eq!(db.query_row("SELECT COUNT(*) FROM drafts WHERE resource_key = ?1", [format!("session:{sid}")], |r| r.get::<_, i64>(0)).unwrap(), 0);
    let ok: String = db.query_row("PRAGMA foreign_key_check", [], |r| r.get(0)).unwrap_or_else(|_| "ok".into());
    assert_eq!(ok, "ok");
}

#[tokio::test]
async fn relink_moved_folder_keeps_history_and_rejects_conflicts() {
    let s = TestServer::start().await;
    let p = s.create_project("old").await;
    let other = s.create_project("other").await;
    let id = p["id"].as_str().unwrap().to_string();
    let sid = s.create_session(&id).await["id"].as_str().unwrap().to_string();
    let old = std::path::PathBuf::from(p["root_path"].as_str().unwrap());
    let moved = s.dir.path().join("projects").join("moved");
    std::fs::rename(&old, &moved).unwrap();
    let (_, pv) = s.get(&format!("/api/v1/projects/{id}")).await;
    assert_eq!(pv["available"], false);
    // 실행 요청은 거부(경로 없음)
    let (st, _) = s.post(&format!("/api/v1/projects/{id}/sessions"), json!({})).await;
    assert_eq!(st, StatusCode::GONE);
    // 없는 경로·다른 프로젝트 경로·오래된 revision 거부
    let (st, _) = s.send(Method::PATCH, &format!("/api/v1/projects/{id}"), json!({ "expected_revision": pv["revision"], "root_path": "/no/such/dir" })).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    let (st, e) = s.send(Method::PATCH, &format!("/api/v1/projects/{id}"), json!({ "expected_revision": pv["revision"], "root_path": other["root_path"] })).await;
    assert_eq!((st, e["error"]["code"].clone()), (StatusCode::CONFLICT, json!("already_exists")));
    // 다시 연결
    let (st, v) = s.send(Method::PATCH, &format!("/api/v1/projects/{id}"), json!({ "expected_revision": pv["revision"], "root_path": moved })).await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["available"], true);
    assert_eq!(v["root_path"], std::fs::canonicalize(&moved).unwrap().to_string_lossy().as_ref());
    let (st, _) = s.get(&format!("/api/v1/sessions/{sid}")).await;
    assert_eq!(st, StatusCode::OK);
    let (st, _) = s.post(&format!("/api/v1/projects/{id}/sessions"), json!({})).await;
    assert_eq!(st, StatusCode::CREATED);
}
