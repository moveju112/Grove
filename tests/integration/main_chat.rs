//! 메인 대화: 한 번의 답으로 여러 프로젝트에 일을 맡기고, 답변 전체를 메인에 모으며, 모델 입력은 작게 유지한다.
use crate::common;

use base64::{Engine, engine::general_purpose::STANDARD};
use common::fixture::{self, Fixture};
use common::*;
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use std::time::Duration;

const MAIN: &str = "main chat of Grove";

struct Setup { s: TestServer, f: Fixture, profile: String, main: String }

async fn setup() -> Setup {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let main = overview(&s).await["session_id"].as_str().unwrap().to_owned();
    Setup { s, f, profile, main }
}

async fn overview(s: &TestServer) -> Value {
    let (status, v) = s.get("/api/v1/main").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    v
}

fn id(v: &Value) -> String { v["id"].as_str().unwrap().to_owned() }
fn key(id: &str) -> &str { &id[id.len() - 6..] }
fn jobs(text: &str, jobs: Value) -> fixture::Step { fixture::text(&format!("{text}\n```grove-jobs\n{jobs}\n```")) }

impl Setup {
    async fn ask(&self, text: &str) -> Value {
        let (status, v) = self.s.post(&format!("/api/v1/sessions/{}/turns", self.main), json!({ "text": text, "profile_id": self.profile })).await;
        assert_eq!(status, StatusCode::ACCEPTED, "{v}");
        self.s.wait_status(v["turn"]["id"].as_str().unwrap(), "completed").await
    }

    async fn reply(&self, session: &str, text: &str) -> Value {
        let (status, v) = self.s.post("/api/v1/main/replies", json!({ "session_id": session, "text": text, "profile_id": self.profile })).await;
        assert_eq!(status, StatusCode::ACCEPTED, "{v}");
        v
    }

    async fn messages(&self) -> Vec<Value> {
        self.s.get(&format!("/api/v1/sessions/{}/messages", self.main)).await.1["items"].as_array().unwrap().clone()
    }

    async fn answers(&self, count: usize) -> Vec<Value> {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        loop {
            let found: Vec<Value> = self.messages().await.into_iter().filter(|m| m["content"]["type"] == "main_answer").map(|m| m["content"].clone()).collect();
            if found.len() >= count { return found; }
            assert!(tokio::time::Instant::now() < deadline, "답변 대기 시간 초과: {found:?}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    fn main_requests(&self) -> Vec<Value> {
        self.f.requests().into_iter().filter(|r| r.to_string().contains(MAIN)).collect()
    }
}

#[tokio::test]
async fn one_reply_splits_work_and_later_input_holds_one_line_per_answer() {
    let t = setup().await;
    let (a, b) = (id(&t.s.create_project("결제").await), id(&t.s.create_project("알림").await));
    // 숨은 프로젝트는 프로젝트 목록에 나오지 않고 보관·대화 추가도 거절한다.
    let (_, listed) = t.s.get("/api/v1/projects").await;
    assert_eq!(listed.as_array().unwrap().len(), 2, "{listed}");
    assert_eq!(t.s.post("/api/v1/projects/main/sessions", json!({})).await.0, StatusCode::CONFLICT);
    let (_, session) = t.s.get(&format!("/api/v1/sessions/{}", t.main)).await;
    assert_eq!(t.s.send(Method::PATCH, &format!("/api/v1/sessions/{}", t.main), json!({ "expected_revision": session["revision"], "archived": true })).await.0, StatusCode::CONFLICT);

    t.f.push_for(MAIN, jobs("나눠서 맡길게.", json!([
        { "project": key(&a), "title": "오류 문구", "task": "작업-가" }, { "project": "알림", "title": "푸시 묶기", "task": "작업-나" }])));
    let long = format!("결론 한 줄\n\n{}끝", "자세한 설명 ".repeat(300));
    t.f.push_for("작업-가", fixture::text(&long));
    t.f.push_for("작업-나", fixture::text("알림 답변"));
    t.ask("둘 다 고쳐 줘").await;
    let answers = t.answers(2).await;
    let first = answers.iter().find(|n| n["project_id"] == a.as_str()).unwrap();
    assert_eq!((first["status"].as_str(), first["title"].as_str(), first["text"].as_str()), (Some("completed"), Some("오류 문구"), Some(long.as_str())), "{first}");
    assert_eq!((first["model"]["profile_id"].as_str(), first["model"]["model"].as_str()), (Some(t.profile.as_str()), Some("fixture-model")), "{first}");
    assert!(answers.iter().any(|n| n["project_id"] == b.as_str() && n["text"] == "알림 답변"));
    let messages = t.messages().await;
    let reply = messages.iter().find(|m| m["role"] == "assistant").unwrap();
    assert_eq!(reply["content"]["text"], "나눠서 맡길게.");
    assert_eq!(reply["content"]["main_jobs"].as_array().unwrap().len(), 2, "{reply}");
    assert_eq!(t.f.requests().len(), 3, "메인 한 번과 작업 두 번만 호출한다");
    assert!(overview(&t.s).await["jobs"].as_array().unwrap().is_empty());

    // 다음 메인 입력에는 답변의 첫 줄만 들어가고, 맡긴 대화가 후보로 보인다.
    t.f.push_for(MAIN, fixture::text("응, 둘 다 끝났어."));
    t.ask("다 됐어?").await;
    let request = t.main_requests().pop().unwrap();
    let text = request.to_string();
    assert!(text.contains("결론 한 줄") && !text.contains("자세한 설명"), "{text}");
    assert!(text.contains(key(first["session_id"].as_str().unwrap())));
    assert!(request["tools"].as_array().is_none_or(Vec::is_empty), "메인은 도구 정의를 보내지 않는다");
    assert!(text.chars().count() < 6_000, "{}", text.chars().count());
}

#[tokio::test]
async fn reply_reaches_the_chat_without_the_main_model_and_same_project_runs_in_turn() {
    let t = setup().await;
    let (a, b) = (id(&t.s.create_project("a").await), id(&t.s.create_project("b").await));
    let (one, two) = (id(&t.s.create_session(&a).await), id(&t.s.create_session(&a).await));
    let other = id(&t.s.create_session(&b).await);
    let (gated, release) = fixture::gated_text("첫 답");
    t.f.push_for("요청-일", gated);
    t.f.push_for("요청-이", fixture::text("둘째 답"));
    t.f.push_for("요청-삼", fixture::text("셋째 답"));
    let sent = t.reply(&one, "요청-일").await;
    assert_eq!(sent["message"]["content"]["main_target"]["session_id"], one.as_str(), "{sent}");
    t.reply(&two, "요청-이").await;
    t.reply(&other, "요청-삼").await;
    // 다른 프로젝트는 기다리지 않고, 같은 프로젝트의 다음 일은 앞일이 끝날 때까지 기다린다.
    assert_eq!(t.answers(1).await[0]["text"], "셋째 답");
    let waiting = overview(&t.s).await;
    let status: Vec<_> = waiting["jobs"].as_array().unwrap().iter().map(|j| j["status"].as_str().unwrap()).collect();
    assert_eq!(status, ["running", "queued"], "{waiting}");
    // 일하는 모델은 시작할 때 정해진다.
    assert_eq!(waiting["jobs"][0]["model"]["model"], "fixture-model", "{waiting}");
    assert!(waiting["jobs"][1].get("model").is_none(), "{waiting}");
    release.send_replace(true);
    let texts: Vec<_> = t.answers(3).await.iter().map(|n| n["text"].as_str().unwrap().to_owned()).collect();
    assert_eq!(texts, ["셋째 답", "첫 답", "둘째 답"]);
    assert!(t.main_requests().is_empty());
    // 메인에서 답변을 읽은 위치까지만 일한 대화도 읽음이 된다.
    let unread = || async {
        let mut found = Vec::new();
        for session in [&one, &two, &other] {
            if t.s.get(&format!("/api/v1/sessions/{session}")).await.1["unread"] == true { found.push(session.clone()); }
        }
        found
    };
    assert_eq!(unread().await.len(), 3);
    let second = t.messages().await.iter().filter(|m| m["content"]["type"] == "main_answer").nth(1).unwrap()["seq"].clone();
    assert_eq!(t.s.post("/api/v1/main/seen", json!({ "seq": second })).await.0, StatusCode::NO_CONTENT);
    assert_eq!(unread().await, [two.clone()]);
    assert!(t.s.get("/api/v1/recent?filter=all").await.1["items"].as_array().unwrap().is_empty(), "연 적 없는 대화는 최근 목록에 넣지 않는다");
    // 대상 대화에는 사용자가 쓴 글 그대로 남고, 그 대화에서 쓰던 모델을 이어 쓴다.
    let (_, m) = t.s.get(&format!("/api/v1/sessions/{one}/messages")).await;
    assert_eq!(m["items"][0]["content"]["text"], "요청-일");
    assert_eq!(t.s.get(&format!("/api/v1/sessions/{one}")).await.1["last_model"]["profile_id"], t.profile.as_str());
}

#[tokio::test]
async fn waiting_work_can_be_cancelled_and_restart_keeps_what_never_started() {
    let mut t = setup().await;
    let a = id(&t.s.create_project("a").await);
    let sessions = [id(&t.s.create_session(&a).await), id(&t.s.create_session(&a).await), id(&t.s.create_session(&a).await)];
    let (gated, _release) = fixture::gated_text("끝나지 않음");
    t.f.push_for("요청-일", gated);
    t.f.push_for("요청-삼", fixture::text("셋째 답"));
    t.reply(&sessions[0], "요청-일").await;
    let second = t.reply(&sessions[1], "요청-이").await;
    t.reply(&sessions[2], "요청-삼").await;
    let (status, v) = t.s.post(&format!("/api/v1/main/jobs/{}/cancel", second["job"]["id"].as_str().unwrap()), json!({})).await;
    assert_eq!((status, v["status"].as_str()), (StatusCode::OK, Some("cancelled")), "{v}");
    // 첫 일이 모델을 부르기 전에 재시작하면 중단이 아니라 시작 전 취소를 검사하게 된다.
    for _ in 0..200 {
        if t.f.requests().iter().any(|r| r.to_string().contains("요청-일")) { break; }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    t.s.restart().await;
    let answers = t.answers(3).await;
    let of = |session: &str| answers.iter().find(|n| n["session_id"] == session).unwrap();
    assert_eq!(of(&sessions[1])["status"], "cancelled");
    assert!(matches!(of(&sessions[0])["status"].as_str(), Some("interrupted" | "cancelled")), "{answers:?}");
    assert_eq!(of(&sessions[2])["text"], "셋째 답");
    assert_eq!(t.f.requests().iter().filter(|r| r.to_string().contains("요청-일")).count(), 1, "중단된 일은 다시 실행하지 않는다");
}

#[tokio::test]
async fn attachments_follow_the_work_and_unknown_targets_are_reported() {
    let t = setup().await;
    let a = id(&t.s.create_project("a").await);
    let (status, file) = t.s.post("/api/v1/projects/main/attachments", json!({ "name": "note.txt", "data_base64": STANDARD.encode("첨부 본문") })).await;
    assert_eq!(status, StatusCode::CREATED, "{file}");
    t.f.push_for(MAIN, jobs("", json!([{ "project": key(&a), "title": "첨부 보기" }])));
    t.f.push(fixture::text("읽었어"));
    let (status, v) = t.s.post(&format!("/api/v1/sessions/{}/turns", t.main),
        json!({ "text": "이 파일 봐 줘", "profile_id": t.profile, "attachments": [file["id"]] })).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{v}");
    let answer = t.answers(1).await.remove(0);
    assert_eq!(answer["text"], "읽었어");
    let (_, m) = t.s.get(&format!("/api/v1/sessions/{}/messages", answer["session_id"].as_str().unwrap())).await;
    assert_eq!(m["items"][0]["content"]["text"], "이 파일 봐 줘", "쓴 글을 그대로 전한다");
    assert_eq!(m["items"][0]["content"]["attachments"][0]["project_id"], a.as_str());
    assert!(t.f.requests().last().unwrap().to_string().contains("첨부 본문"));

    // Canopy가 쓴 글은 문장마다 줄을 바꾸고 배경은 할 일 아래에 따로 적는다.
    t.f.push_for(MAIN, jobs("맡길게.", json!([{ "project": key(&a), "title": "아이콘", "about": "프로젝트 아이콘", "task": "목록에서 고르게 해 줘. 가능해?", "background": "자동 인식은 v0.1.80에 있어. 새 기능이야." }])));
    t.f.push_for("목록에서 고르게", fixture::text("돼"));
    t.ask("그렇게 해 줘").await;
    let answer = t.answers(2).await.remove(1);
    let (_, m) = t.s.get(&format!("/api/v1/sessions/{}/messages", answer["session_id"].as_str().unwrap())).await;
    assert_eq!(m["items"][0]["content"]["text"], "대상: 프로젝트 아이콘\n목록에서 고르게 해 줘.\n가능해?\n\n배경:\n자동 인식은 v0.1.80에 있어.\n새 기능이야.");

    t.f.push_for(MAIN, jobs("맡길게.", json!([{ "project": "없음", "title": "x", "task": "y" }])));
    t.ask("없는 곳에 맡겨").await;
    let text = t.messages().await.last().unwrap()["content"]["text"].as_str().unwrap().to_owned();
    assert!(text.starts_with("맡길게.") && text.contains("맡길 곳을 정하지 못한"), "{text}");
}

/// 최근 목록(`direct=true`)은 사용자가 직접 말한 대화만 담고, Canopy가 보낸 일은 순서·범위·숨김을 바꾸지 않는다.
#[tokio::test]
async fn recent_lists_only_chats_the_user_spoke_in() {
    let t = setup().await;
    let a = id(&t.s.create_project("a").await);
    let (own, newer) = (id(&t.s.create_session(&a).await), id(&t.s.create_session(&a).await));
    let touch = |session: String, project: String, reopen: bool| {
        let s = &t.s;
        async move {
            let (status, v) = s.post("/api/v1/recent/touch", json!({ "kind": "session", "project_id": project, "resource_id": session, "reopen": reopen })).await;
            assert_eq!(status, StatusCode::OK, "{v}");
            v
        }
    };
    let list = |query: &'static str| {
        let s = &t.s;
        async move {
            let (_, v) = s.get(&format!("/api/v1/recent?{query}")).await;
            v["items"].as_array().unwrap().iter().map(|i| i["resource_id"].as_str().unwrap().to_owned()).collect::<Vec<_>>()
        }
    };
    let say = |session: String, text: &'static str| {
        let s = &t.s;
        async move {
            let (status, v) = s.post(&format!("/api/v1/sessions/{session}/messages"), json!({ "text": text })).await;
            assert_eq!(status, StatusCode::CREATED, "{v}");
        }
    };
    for session in [&own, &newer] {
        say(session.clone(), "직접 쓴 말").await;
        touch(session.clone(), a.clone(), true).await;
    }
    touch(t.main.clone(), "main".into(), true).await;
    assert_eq!(list("filter=all").await, [newer.clone(), own.clone()], "Canopy는 어느 조회에도 없다");

    // 새로 맡긴 대화는 들여다봐도 최근에 없고, 탭 상태가 쓰는 전체 조회에는 있다.
    t.f.push_for(MAIN, jobs("", json!([{ "project": key(&a), "title": "맡긴 일", "task": "새-작업" }])));
    t.f.push_for("새-작업", fixture::text("새 답"));
    t.ask("맡아 줘").await;
    let handed = t.answers(1).await[0]["session_id"].as_str().unwrap().to_owned();
    touch(handed.clone(), a.clone(), false).await;
    let (gated, release) = fixture::gated_text("다시 답");
    t.f.push_for("새-작업", gated);
    t.reply(&handed, "다시-작업").await;
    running(&t, "다시-작업").await;
    t.reply(&handed, "맡긴-합친-말").await;
    t.f.push_for("새-작업", fixture::text("맡긴 합친 답"));
    release.send_replace(true);
    t.answers(2).await;
    assert!(t.f.requests().iter().any(|r| r.to_string().contains("맡긴-합친-말")));
    assert!(list("filter=all").await.contains(&handed));
    assert_eq!(list("direct=true").await, [newer.clone(), own.clone()]);

    // 직접 쓰던 대화에 Canopy가 일을 이어도 자리와 시각은 그대로고, 진행 중이어도 시간 범위 밖이면 나오지 않는다.
    let (gated, release) = fixture::gated_text("이은 답");
    t.f.push_for("이은-작업", gated);
    t.reply(&own, "이은-작업").await;
    assert_eq!(list("direct=true").await, [newer.clone(), own.clone()]);
    assert!(list("direct=true&since=2999-01-01T00:00:00Z").await.is_empty());
    // 진행 중인 일에 Canopy가 합친 말도 직접 말한 것이 아니다.
    running(&t, "이은-작업").await;
    t.reply(&own, "합친-말").await;
    t.f.push_for("이은-작업", fixture::text("합친 답"));
    release.send_replace(true);
    t.answers(3).await;
    assert_eq!(list("direct=true").await, [newer.clone(), own.clone()]);

    // Canopy에서 답을 읽어 숨긴 채 만들어진 항목도, 그 대화에 직접 말하면 최근에 나온다.
    t.f.push_for(MAIN, jobs("", json!([{ "project": key(&a), "title": "읽은 일", "task": "읽은-작업" }])));
    t.f.push_for("읽은-작업", fixture::text("읽은 답"));
    t.ask("하나 더").await;
    let read = t.answers(4).await[3]["session_id"].as_str().unwrap().to_owned();
    let seq = t.messages().await.last().unwrap()["seq"].clone();
    assert_eq!(t.s.post("/api/v1/main/seen", json!({ "seq": seq })).await.0, StatusCode::NO_CONTENT);
    assert_eq!(list("direct=true").await, [newer.clone(), own.clone()]);
    tokio::time::sleep(Duration::from_millis(5)).await;
    say(read.clone(), "직접 이어서").await;
    say(handed.clone(), "여기도").await;
    touch(read.clone(), a.clone(), false).await;
    assert_eq!(list("direct=true").await, [handed.clone(), read.clone(), newer.clone(), own.clone()]);
    // 맡긴 대화는 프로젝트의 지난 대화에서 계속 찾는다.
    let (_, all) = t.s.get(&format!("/api/v1/projects/{a}/sessions")).await;
    assert_eq!(all["items"].as_array().unwrap().len(), 4, "{all}");
}

#[tokio::test]
async fn long_idle_chat_hands_over_its_gist_to_a_new_chat() {
    let t = setup().await;
    let a = id(&t.s.create_project("a").await);
    let old = id(&t.s.create_session(&a).await);
    t.f.push(fixture::text("지난 결론"));
    for _ in 0..2 {
        assert_eq!(t.s.post(&format!("/api/v1/sessions/{old}/messages"), json!({ "text": "길".repeat(199_000) })).await.0, StatusCode::CREATED);
    }
    let (_, v) = t.s.post(&format!("/api/v1/sessions/{old}/turns"), json!({ "text": format!("지난 요청 {}", "길".repeat(19_000)), "profile_id": t.profile })).await;
    t.s.wait_status(v["turn"]["id"].as_str().unwrap(), "completed").await;
    let sid = old.clone();
    t.s.server.as_ref().unwrap().app.db.call(move |c| {
        c.execute("UPDATE turns SET updated_at='2020-01-01T00:00:00Z' WHERE session_id=?1", [sid])?;
        Ok(())
    }).await.unwrap();
    t.f.push_for(MAIN, jobs("", json!([{ "chat": key(&old), "title": "이어서", "task": "이어서-작업" }])));
    t.f.push_for("이어서-작업", fixture::text("새 답"));
    t.ask("그거 이어서 해 줘").await;
    let answer = t.answers(1).await.remove(0);
    assert_ne!(answer["session_id"], old.as_str(), "{answer}");
    let request = t.f.requests().pop().unwrap().to_string();
    assert!(request.contains("지난 결론") && request.contains("지난 요청"));
    assert!(request.chars().count() < 60_000, "지난 이력 전체를 다시 보내지 않는다");
    // 화면에는 넘긴 요지를 보이지 않는다. 이어서 말하기로 직접 고른 대화는 길어도 그대로 이어 쓴다.
    let (_, m) = t.s.get(&format!("/api/v1/sessions/{}/messages", answer["session_id"].as_str().unwrap())).await;
    assert_eq!(m["items"][0]["content"]["text"], "이어서-작업");
    t.f.push_for("직접-요청", fixture::text("직접 답"));
    t.reply(&old, "직접-요청").await;
    assert_eq!(t.answers(2).await[1]["session_id"], old.as_str());
}

async fn running(t: &Setup, marker: &str) -> Value {
    for _ in 0..500 {
        if t.f.requests().iter().any(|r| !r.to_string().contains(MAIN) && r.to_string().contains(marker)) { break; }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    overview(&t.s).await["jobs"].as_array().unwrap().iter().find(|j| j["text"].as_str().unwrap().contains(marker)).unwrap().clone()
}

#[tokio::test]
async fn a_follow_up_joins_the_running_work_and_separate_work_still_waits() {
    let t = setup().await;
    let a = id(&t.s.create_project("a").await);
    let (gated, release) = fixture::gated_text("중간 답");
    t.f.push_for(MAIN, jobs("맡길게.", json!([{ "project": key(&a), "title": "문구", "task": "작업-가" }])));
    t.f.push_for("작업-가", gated);
    t.ask("문구 고쳐 줘").await;
    let job = running(&t, "작업-가").await;
    // 이어지는 말과 별개의 일을 한 번에 나눠 맡긴다.
    t.f.push_for(MAIN, jobs("합칠게.", json!([{ "job": key(&id(&job)), "task": "덧붙임-나" }, { "project": key(&a), "title": "별개", "task": "작업-다" }])));
    t.f.push_for("작업-다", fixture::text("별개 답"));
    t.ask("영어도 해 줘. 그리고 다른 것도").await;
    let request = t.main_requests().pop().unwrap().to_string();
    assert!(request.contains("<active>") && request.contains(key(&id(&job))), "{request}");
    let handed = t.messages().await.iter().filter(|m| m["role"] == "assistant").next_back().unwrap()["content"]["main_jobs"].clone();
    assert_eq!((&handed[0]["merged"], &handed[0]["id"], handed[1]["merged"].is_null()), (&json!(true), &job["id"], true), "{handed}");
    let listed = overview(&t.s).await["jobs"].clone();
    assert_eq!(listed.as_array().unwrap().iter().map(|j| j["status"].as_str().unwrap()).collect::<Vec<_>>(), ["running", "queued"], "{listed}");
    t.f.push_for("작업-가", fixture::text("둘 다 했어"));
    release.send_replace(true);
    let answers = t.answers(2).await;
    assert_eq!(answers.iter().map(|n| n["text"].as_str().unwrap()).collect::<Vec<_>>(), ["둘 다 했어", "별개 답"]);
    assert!(t.f.requests().iter().any(|r| r.to_string().contains("덧붙임-나")));
    assert_eq!(answers[0]["session_id"], job["session_id"]);
    assert_eq!(t.main_requests().len(), 2, "합치기로 모델을 더 부르지 않는다");
    assert!(overview(&t.s).await["jobs"].as_array().unwrap().is_empty());
    // 끝난 일에 합치려 하면 그 대화에 이어서 맡긴다.
    t.f.push_for(MAIN, jobs("", json!([{ "job": key(&id(&job)), "task": "작업-라" }])));
    t.f.push_for("작업-가", fixture::text("이어서 했어"));
    t.ask("하나 더").await;
    let last = t.answers(3).await.remove(2);
    assert_eq!((last["text"].as_str(), &last["session_id"]), (Some("이어서 했어"), &job["session_id"]));
}

#[tokio::test]
async fn replies_join_waiting_or_running_work_and_undelivered_words_are_reported() {
    let t = setup().await;
    let a = id(&t.s.create_project("a").await);
    let (one, two) = (id(&t.s.create_session(&a).await), id(&t.s.create_session(&a).await));
    let (gated, release) = fixture::gated_text("첫 답");
    t.f.push_for("요청-일", gated);
    let first = t.reply(&one, "요청-일").await;
    running(&t, "요청-일").await;
    let waiting = t.reply(&two, "요청-이").await;
    let joined = t.reply(&two, "추가-이").await;
    assert_eq!((&joined["job"]["id"], joined["job"]["text"].as_str()), (&waiting["job"]["id"], Some("요청-이\n\n추가-이")), "{joined}");
    assert_eq!(t.reply(&one, "추가-일").await["job"]["id"], first["job"]["id"]);
    // 전달되기 전에 중지하면 대기열에 남겨 두지 않고 알린다.
    let (status, v) = t.s.post(&format!("/api/v1/main/jobs/{}/cancel", first["job"]["id"].as_str().unwrap()), json!({})).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    let cancelled = t.answers(1).await.remove(0);
    assert_eq!(cancelled["status"], "cancelled");
    assert!(cancelled["notice"].as_str().unwrap().contains("전달하기 전에 끝났어요"), "{cancelled}");
    assert!(t.s.get(&format!("/api/v1/sessions/{one}/followups")).await.1["items"].as_array().unwrap().is_empty());
    t.f.push_for("추가-이", fixture::text("둘째 답"));
    drop(release);
    assert_eq!(t.answers(2).await[1]["text"], "둘째 답");
    assert!(!t.f.requests().iter().any(|r| r.to_string().contains("추가-일")));
}

#[tokio::test]
async fn words_sent_while_canopy_is_answering_are_handled_together() {
    let t = setup().await;
    let (gated, release) = fixture::gated_text("응.");
    t.f.push_for(MAIN, gated);
    let (_, v) = t.s.post(&format!("/api/v1/sessions/{}/turns", t.main), json!({ "text": "말-일", "profile_id": t.profile })).await;
    for _ in 0..500 { if !t.main_requests().is_empty() { break; } tokio::time::sleep(Duration::from_millis(10)).await; }
    for text in ["말-이", "말-삼"] {
        let (status, added) = t.s.post(&format!("/api/v1/sessions/{}/followups", t.main), json!({ "kind": "steer", "text": text, "profile_id": t.profile })).await;
        assert_eq!(status, StatusCode::CREATED, "{added}");
    }
    t.f.push_for(MAIN, fixture::text("둘 다 봤어."));
    release.send_replace(true);
    t.s.wait_status(v["turn"]["id"].as_str().unwrap(), "completed").await;
    let request = t.main_requests().pop().unwrap().to_string();
    let asked = request.split("<request>").last().unwrap();
    assert!(asked.contains("말-이") && asked.contains("말-삼") && !asked.contains("말-일"), "{request}");
}

#[tokio::test]
async fn the_guide_opens_only_until_it_is_closed_or_the_user_speaks() {
    let t = setup().await;
    assert_eq!(overview(&t.s).await["guide"], true);
    assert_eq!(t.s.post("/api/v1/main/guide/close", json!({})).await.0, StatusCode::NO_CONTENT);
    assert!(overview(&t.s).await.get("guide").is_none());
    assert_eq!(t.s.post("/api/v1/main/guide/close", json!({})).await.0, StatusCode::NO_CONTENT);

    // 안내가 생기기 전부터 쓰던 사람에게는 저절로 띄우지 않는다.
    let used = setup().await;
    used.f.push_for(MAIN, fixture::text("안녕"));
    used.ask("안녕").await;
    assert!(overview(&used.s).await.get("guide").is_none());
}

#[tokio::test]
async fn a_first_time_project_works_with_the_connection_default_not_the_light_canopy_model() {
    let t = setup().await;
    let project = id(&t.s.create_project("새일").await);
    t.f.push_for(MAIN, jobs("맡길게.", json!([{ "project": key(&project), "title": "첫 일", "task": "작업-첫" }])));
    t.f.push_for("작업-첫", fixture::text("끝"));
    let (status, v) = t.s.post(&format!("/api/v1/sessions/{}/turns", t.main),
        json!({ "text": "새일 해줘", "profile_id": t.profile, "model": "light-model", "effort": "low" })).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{v}");
    let answer = t.answers(1).await.remove(0);
    let model = |marker: &str| t.f.requests().into_iter().find(|r| r.to_string().contains(marker)).unwrap().to_string();
    assert!(model(MAIN).contains("light-model"));
    assert_eq!(answer["model"]["profile_id"], t.profile.as_str(), "{answer}");
    assert_ne!(answer["model"]["model"], "light-model", "{answer}");
    assert_ne!(answer["model"]["effort"], "low", "{answer}");
}

#[tokio::test]
async fn a_first_time_project_works_with_the_model_the_user_last_used_elsewhere() {
    let t = setup().await;
    let (used, first, second, third) = (id(&t.s.create_project("쓰던곳").await), id(&t.s.create_project("첫곳").await),
        id(&t.s.create_project("둘째곳").await), id(&t.s.create_project("셋째곳").await));
    let chat = id(&t.s.create_session(&used).await);
    let speak = async |model: &str, effort: &str| {
        t.f.push_for("직접 한 말", fixture::text("응"));
        let (status, v) = t.s.post(&format!("/api/v1/sessions/{chat}/turns"),
            json!({ "text": "직접 한 말", "profile_id": t.profile, "model": model, "effort": effort })).await;
        assert_eq!(status, StatusCode::ACCEPTED, "{v}");
        t.s.wait_status(v["turn"]["id"].as_str().unwrap(), "completed").await;
    };
    let hand = async |project: &str, count: usize| {
        t.f.push_for(MAIN, jobs("맡길게.", json!([{ "project": key(project), "title": "일", "task": format!("작업-{count}") }])));
        t.f.push_for(&format!("작업-{count}"), fixture::text("끝"));
        let (status, v) = t.s.post(&format!("/api/v1/sessions/{}/turns", t.main),
            json!({ "text": "해줘", "profile_id": t.profile, "model": "light-model", "effort": "low" })).await;
        assert_eq!(status, StatusCode::ACCEPTED, "{v}");
        let model = t.answers(count).await.remove(count - 1)["model"].clone();
        (model["model"].as_str().unwrap_or_default().to_owned(), model["effort"].as_str().unwrap_or_default().to_owned())
    };
    let pair = |model: &str, effort: &str| (model.to_owned(), effort.to_owned());

    speak("heavy-model", "high").await;
    assert_eq!(hand(&first, 1).await, pair("heavy-model", "high"));
    // 맡긴 일이 쓴 모델은 사용자가 마지막에 쓴 모델을 바꾸지 않는다.
    speak("first-model", "high").await;
    assert_eq!(hand(&first, 2).await, pair("heavy-model", "high"));
    assert_eq!(hand(&second, 3).await, pair("first-model", "high"));
    // 프로젝트 기본 모델을 정했으면 그것이 먼저다.
    let (status, v) = t.s.send(reqwest::Method::PUT, &format!("/api/v1/settings/project/{third}/model.default_profile"),
        json!({ "expected_revision": 0, "value": t.profile })).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(hand(&third, 4).await.0, "fixture-model");
}
