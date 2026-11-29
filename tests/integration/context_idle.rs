//! idle 요약: idle 뒤에도 이전 대화를 요약 또는 원문으로 이어 가며, 요약 없이 모델 입력에서 빼지 않는다.
use crate::common;

use common::{TestServer, fixture::{self, Fixture}};
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};

const SUMMARY: &str = "You compress a conversation";

async fn setting(s: &TestServer, pid: &str, revision: i64, minutes: u64) {
    let (status, value) = s.send(Method::PUT, &format!("/api/v1/settings/project/{pid}/context.auto_clear_minutes"),
        json!({"expected_revision":revision,"value":minutes})).await;
    assert_eq!(status, StatusCode::OK, "{value}");
}

/// 시험 대화는 아주 짧으므로 자동 압축의 최소 대상 기준을 끈다.
async fn summarize_short_history(s: &TestServer, pid: &str) {
    let (status, value) = s.send(Method::PUT, &format!("/api/v1/settings/project/{pid}/context.compact_min_tokens"),
        json!({"expected_revision":0,"value":0})).await;
    assert_eq!(status, StatusCode::OK, "{value}");
}

async fn seed(s: &TestServer, sid: &str, profile: &str) {
    let (sid, profile) = (sid.to_string(), profile.to_string());
    s.server.as_ref().unwrap().app.db.call(move |c| {
        let tx = c.transaction()?;
        let old = "2020-01-01T00:00:00Z";
        grove::sessions::append_message(&tx, old, &sid, "user", &json!({"text":"OLD_HISTORY_FIXTURE"}), None, None)?;
        grove::sessions::append_message(&tx, old, &sid, "assistant", &json!({
            "text":"old answer","usage":{"input_tokens":90000},
            "tool_calls":[{"id":"old-read","name":"read","arguments":{"path":"old.txt"}}]
        }), None, None)?;
        grove::sessions::append_message(&tx, old, &sid, "tool", &json!({
            "provider_call_id":"old-read","name":"read","output":{"content":"OLD_TOOL_FIXTURE"},"is_error":false
        }), None, None)?;
        tx.execute("INSERT INTO cli_sessions(session_id,profile_id,native_id,updated_at) VALUES (?1,?2,'old-native-fixture',?3)",
            rusqlite::params![sid,profile,old])?;
        tx.commit()?;
        Ok(())
    }).await.unwrap();
}

async fn run(s: &TestServer, f: &Fixture, sid: &str, profile: &str, text: &str) -> Value {
    f.push(fixture::text("new answer"));
    let (status, accepted) = s.post(&format!("/api/v1/sessions/{sid}/turns"), json!({"text":text,"profile_id":profile})).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{accepted}");
    s.wait_status(accepted["turn"]["id"].as_str().unwrap(), "completed").await
}

async fn notes(s: &TestServer, sid: &str, kind: &str) -> Vec<Value> {
    let (_, history) = s.get(&format!("/api/v1/sessions/{sid}/messages")).await;
    history["items"].as_array().unwrap().iter().filter(|m| m["content"]["type"] == kind).cloned().collect()
}

fn bindings(s: &TestServer, sid: &str) -> i64 {
    let db = rusqlite::Connection::open(s.data_dir().join("grove.db")).unwrap();
    db.query_row("SELECT COUNT(*) FROM cli_sessions WHERE session_id=?1", [sid], |r| r.get(0)).unwrap()
}

#[tokio::test]
async fn idle_summary_carries_the_old_conversation_once_and_keeps_history_and_files() {
    let mut s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let project = s.create_project("context-idle").await;
    let pid = project["id"].as_str().unwrap();
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    let file = std::path::Path::new(project["root_path"].as_str().unwrap()).join("keep.txt");
    std::fs::write(&file, "user file fixture").unwrap();
    // 기본값 0은 시간 제한 없이 유지한다.
    let (_, usage) = s.get(&format!("/api/v1/sessions/{sid}/context?profile_id={profile}")).await;
    assert_eq!(usage["auto_clear_minutes"], 0);
    assert_eq!(usage["measured_input_tokens"], 90000);
    setting(&s, pid, 0, 30).await;
    summarize_short_history(&s, pid).await;
    f.push_for(SUMMARY, fixture::text("IDLE_SUMMARY_FIXTURE"));
    f.push(fixture::text("new answer"));
    let body = json!({"text":"new request","profile_id":profile});
    let path = format!("/api/v1/sessions/{sid}/turns");
    let first = s.raw(Method::POST, &path, Some(body.clone()), Some("idle-replay"), None).await;
    assert_eq!(first.status(), StatusCode::ACCEPTED);
    let accepted: Value = first.json().await.unwrap();
    let tid = accepted["turn"]["id"].as_str().unwrap();
    let turn = s.wait_status(tid, "completed").await;
    assert_eq!(turn["definition"]["context_idle"]["idle_minutes"], 30);
    let requests = f.requests();
    assert_eq!(requests.len(), 2, "요약 한 번과 요청 한 번");
    let summarized = requests[0].to_string();
    assert!(summarized.contains(SUMMARY) && summarized.contains("OLD_HISTORY_FIXTURE") && summarized.contains("OLD_TOOL_FIXTURE"));
    let sent = requests[1]["messages"].to_string();
    assert!(sent.contains("IDLE_SUMMARY_FIXTURE") && sent.contains("new request"), "{sent}");
    assert!(!sent.contains("OLD_HISTORY_FIXTURE") && !sent.contains("OLD_TOOL_FIXTURE"));
    let summaries = notes(&s, &sid, "compaction").await;
    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0]["content"]["auto"], true);
    assert!(notes(&s, &sid, "context_clear").await.is_empty(), "요약 없는 경계는 만들지 않는다");
    assert_eq!(bindings(&s, &sid), 0, "요약을 적용한 뒤에는 요약을 받은 새 native 대화로 시작한다");
    let (_, history) = s.get(&format!("/api/v1/sessions/{sid}/messages")).await;
    assert!(history.to_string().contains("OLD_HISTORY_FIXTURE") && history.to_string().contains("OLD_TOOL_FIXTURE"));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "user file fixture");
    s.restart().await;
    let replay = s.raw(Method::POST, &path, Some(body), Some("idle-replay"), None).await;
    assert_eq!(replay.status(), StatusCode::ACCEPTED);
    assert_eq!(replay.json::<Value>().await.unwrap()["turn"]["id"], tid);
    assert_eq!(notes(&s, &sid, "compaction").await.len(), 1);
    let (_, preview) = s.get(&format!("/api/v1/sessions/{sid}/model-input")).await;
    assert!(preview.to_string().contains("IDLE_SUMMARY_FIXTURE") && !preview.to_string().contains("OLD_HISTORY_FIXTURE"));
    run(&s, &f, &sid, &profile, "continue immediately").await;
    assert_eq!(notes(&s, &sid, "compaction").await.len(), 1, "각 턴이 아니라 실제 idle 뒤에만 요약한다");
    assert_eq!(f.requests().len(), 3);
    let next = f.requests()[2]["messages"].to_string();
    assert!(next.contains("IDLE_SUMMARY_FIXTURE") && next.contains("new request"));
}

#[tokio::test]
async fn idle_without_an_applied_summary_sends_the_whole_conversation_and_keeps_the_native_binding() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let project = s.create_project("context-idle-kept").await;
    let pid = project["id"].as_str().unwrap();
    setting(&s, pid, 0, 1).await;
    // 최소 대상 기준보다 짧은 대화는 요약 모델을 부르지 않는다.
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    let turn = run(&s, &f, &sid, &profile, "short history").await;
    assert_eq!(turn["definition"]["context_idle"]["idle_minutes"], 1);
    assert_eq!(f.requests().len(), 1);
    let sent = f.requests()[0]["messages"].to_string();
    assert!(sent.contains("OLD_HISTORY_FIXTURE") && sent.contains("OLD_TOOL_FIXTURE") && sent.contains("short history"));
    assert!(notes(&s, &sid, "compaction").await.is_empty() && notes(&s, &sid, "compaction_failed").await.is_empty());
    assert_eq!(bindings(&s, &sid), 1);
    summarize_short_history(&s, pid).await;
    // 빈 요약과 요약 모델 오류: 실패를 남기고 원문 그대로 진행한다.
    for (case, summary) in [("empty summary", Some(fixture::text(""))), ("summary error", None)] {
        let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
        seed(&s, &sid, &profile).await;
        if let Some(step) = summary { f.push_for(SUMMARY, step); }
        let before = f.requests().len();
        run(&s, &f, &sid, &profile, case).await;
        let requests = f.requests();
        // 공급자 오류는 재시도하므로 요약 시도 횟수는 고정하지 않는다.
        let (turn_request, attempts) = requests[before..].split_last().unwrap();
        assert!(!attempts.is_empty() && attempts.iter().all(|r| r.to_string().contains(SUMMARY)), "{case}: 요약을 시도한 뒤 요청한다");
        let sent = turn_request["messages"].to_string();
        assert!(sent.contains("OLD_HISTORY_FIXTURE") && sent.contains("OLD_TOOL_FIXTURE") && sent.contains(case), "{case}: {sent}");
        assert!(notes(&s, &sid, "compaction").await.is_empty(), "{case}");
        assert_eq!(notes(&s, &sid, "compaction_failed").await.len(), 1, "{case}");
        assert!(notes(&s, &sid, "context_clear").await.is_empty(), "{case}");
        assert_eq!(bindings(&s, &sid), 1, "{case}: 이력이 그대로면 native 대화도 그대로 재개한다");
        let (_, preview) = s.get(&format!("/api/v1/sessions/{sid}/model-input")).await;
        assert!(preview.to_string().contains("OLD_HISTORY_FIXTURE"), "{case}");
    }
}

#[tokio::test]
async fn profile_overrides_can_disable_or_enable_idle_summary_without_changing_other_profiles() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let inherited = s.fixture_profile(&f.base).await;
    let (_, disabled) = s.post("/api/v1/model-profiles", json!({
        "name":"keep","protocol":"openai","base_url":f.base,"model":"keep","options":{"auto_clear_minutes":0}
    })).await;
    let disabled = disabled["id"].as_str().unwrap();
    let (_, enabled) = s.post("/api/v1/model-profiles", json!({
        "name":"summarize","protocol":"openai","base_url":f.base,"model":"summarize","options":{"auto_clear_minutes":1}
    })).await;
    let enabled = enabled["id"].as_str().unwrap();
    let p = s.create_project("idle-overrides").await;
    let pid = p["id"].as_str().unwrap();
    setting(&s, pid, 0, 1).await;
    summarize_short_history(&s, pid).await;
    for (profile, should_summarize) in [(&*inherited, true), (disabled, false)] {
        let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
        seed(&s, &sid, profile).await;
        if should_summarize { f.push_for(SUMMARY, fixture::text("SUMMARY")); }
        run(&s, &f, &sid, profile, "current").await;
        assert_eq!(!notes(&s, &sid, "compaction").await.is_empty(), should_summarize);
        assert_eq!(f.requests().last().unwrap()["messages"].to_string().contains("OLD_HISTORY_FIXTURE"), !should_summarize);
    }
    setting(&s, pid, 1, 0).await;
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, enabled).await;
    f.push_for(SUMMARY, fixture::text("SUMMARY"));
    run(&s, &f, &sid, enabled, "current").await;
    assert_eq!(notes(&s, &sid, "compaction").await.len(), 1);
    for invalid in [json!(-1), json!(0.5), json!("1"), json!(null), json!(525601)] {
        let (status, _) = s.send(Method::PUT, &format!("/api/v1/model-profiles/{enabled}"),
            json!({"expected_revision":1,"options":{"auto_clear_minutes":invalid}})).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn idle_uses_request_finish_and_skips_active_turns_background_tasks_and_pending_input() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let project = s.create_project("idle-active").await;
    let pid = project["id"].as_str().unwrap();
    setting(&s, pid, 0, 1).await;
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    // 긴 요청이 방금 끝났으면 시작 시각이 오래돼도 아직 idle이 아니다.
    run(&s, &f, &sid, &profile, "first").await;
    let db = rusqlite::Connection::open(s.data_dir().join("grove.db")).unwrap();
    db.execute("UPDATE messages SET created_at='2020-01-01T00:00:00Z' WHERE session_id=?1",[&sid]).unwrap();
    let app = s.server.as_ref().unwrap().app.clone();
    let direct = |sid: String, profile: String, now: String| {
        let app = app.clone();
        async move {
            app.db.call(move |c| {
                let profile = grove::models::get_profile(c, &profile)?;
                grove::context::idle_elapsed(c, &now, &sid, &profile)
            }).await.unwrap()
        }
    };
    assert!(direct(sid.clone(),profile.clone(),app.now()).await.is_none());
    f.push(fixture::hang_after("working"));
    let (_, accepted) = s.post(&format!("/api/v1/sessions/{sid}/turns"),json!({"text":"busy","profile_id":profile})).await;
    let tid = accepted["turn"]["id"].as_str().unwrap();
    s.wait_status(tid,"running").await;
    let future = grove::util::fmt_time(time::OffsetDateTime::now_utc() + time::Duration::days(10));
    assert!(direct(sid.clone(),profile.clone(),future.clone()).await.is_none());
    s.post(&format!("/api/v1/turns/{tid}/cancel"),json!({})).await;
    s.wait_status(tid,"cancelled").await;
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    db.execute("INSERT INTO followups(id,session_id,kind,text,profile_id,owner_key,created_at) VALUES ('fixture-pending',?1,'queue','pending',?2,'owner','2020-01-01T00:00:00Z')",
        rusqlite::params![sid,profile]).unwrap();
    assert!(direct(sid.clone(),profile.clone(),future.clone()).await.is_none());
    db.execute("DELETE FROM followups WHERE id='fixture-pending'",[]).unwrap();
    #[cfg(unix)]
    {
        let (status, task) = s.post(&format!("/api/v1/sessions/{sid}/tasks"),
            json!({"command":"sleep 30"})).await;
        assert_eq!(status,StatusCode::CREATED,"{task}");
        assert!(direct(sid.clone(),profile.clone(),future.clone()).await.is_none());
        s.post(&format!("/api/v1/tasks/{}/cancel",task["id"].as_str().unwrap()),json!({})).await;
    }
}

#[tokio::test]
async fn clear_records_from_older_versions_no_longer_hide_history_or_stop_fork_inheritance() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let p = s.create_project("old-clear").await;
    let pid = p["id"].as_str().unwrap();
    let parent = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &parent, &profile).await;
    let (_, parent_state) = s.get(&format!("/api/v1/sessions/{parent}")).await;
    let (status, child) = s.post(&format!("/api/v1/sessions/{parent}/fork"),
        json!({"from_seq":parent_state["last_message_seq"],"inherit_context":true})).await;
    assert_eq!(status, StatusCode::CREATED, "{child}");
    let child = child["id"].as_str().unwrap().to_string();
    let app = &s.server.as_ref().unwrap().app;
    for (session, upto) in [(parent.clone(), 3), (child.clone(), 0)] {
        app.db.call(move |c| {
            grove::sessions::append_message(c, "2020-01-01T00:00:00Z", &session, "note",
                &json!({"type":"context_clear","auto":true,"upto_seq":upto,"idle_minutes":180}), None, None)?;
            Ok(())
        }).await.unwrap();
    }
    let (_, usage) = s.get(&format!("/api/v1/sessions/{parent}/context?profile_id={profile}")).await;
    assert_eq!(usage["measured_input_tokens"], 90000, "이전 기록은 사용량 기준도 끊지 않는다");
    assert!(usage["compaction"].is_null() && usage.get("cleared").is_none());
    for session in [&parent, &child] {
        run(&s, &f, session, &profile, "after old clear").await;
        let sent = f.requests().last().unwrap()["messages"].to_string();
        assert!(sent.contains("OLD_HISTORY_FIXTURE") && sent.contains("OLD_TOOL_FIXTURE") && sent.contains("after old clear"), "{sent}");
        let (_, preview) = s.get(&format!("/api/v1/sessions/{session}/model-input")).await;
        assert!(preview.to_string().contains("OLD_HISTORY_FIXTURE"));
    }
}

#[tokio::test]
async fn the_exact_idle_boundary_changes_nothing_at_acceptance_and_session_override_can_disable_it() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let project = s.create_project("idle-boundary").await;
    let pid = project["id"].as_str().unwrap();
    setting(&s, pid, 0, 1).await;
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    let app = &s.server.as_ref().unwrap().app;
    let (session, model) = (sid.clone(), profile.clone());
    app.db.call(move |c| {
        let profile = grove::models::get_profile(c, &model)?;
        assert!(grove::context::idle_elapsed(c, "2020-01-01T00:00:59Z", &session, &profile)?.is_none());
        assert_eq!(grove::context::idle_elapsed(c, "2020-01-01T00:01:00Z", &session, &profile)?, Some(1));
        let usage = grove::context::usage(c, &session, Some(&model))?;
        assert_eq!(usage["measured_input_tokens"], 90000);
        assert!(usage["compaction"].is_null());
        assert_eq!(c.query_row("SELECT COUNT(*) FROM messages WHERE session_id=?1", [&session], |r| r.get::<_, i64>(0))?, 3);
        assert_eq!(c.query_row("SELECT COUNT(*) FROM cli_sessions WHERE session_id=?1", [&session], |r| r.get::<_, i64>(0))?, 1);
        Ok(())
    }).await.unwrap();
    let (status, _) = s.send(Method::PUT, &format!("/api/v1/settings/session/{sid}/context.auto_clear_minutes"),
        json!({"expected_revision":0,"value":0})).await;
    assert_eq!(status,StatusCode::OK);
    let (session, model) = (sid.clone(), profile.clone());
    app.db.call(move |c| {
        let profile = grove::models::get_profile(c, &model)?;
        assert_eq!(grove::context::auto_clear_minutes(c, &session, Some(&profile))?, 0);
        assert!(grove::context::idle_elapsed(c, "2021-01-01T00:00:00Z", &session, &profile)?.is_none());
        Ok(())
    }).await.unwrap();
}

#[tokio::test]
async fn idle_comparison_uses_instants_instead_of_lexical_timestamp_order() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let p = s.create_project("idle-offsets").await;
    let pid = p["id"].as_str().unwrap();
    setting(&s, pid, 0, 1).await;
    let sid = s.create_session(pid).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    s.server.as_ref().unwrap().app.db.call(move |c| {
        let tx = c.transaction()?;
        for timestamp in ["2020-01-01T09:00:00+09:00","2020-01-01T00:00:30.000Z"] {
            grove::sessions::append_message(&tx,timestamp,&sid,"note",&json!({"type":"fixture"}),None,None)?;
        }
        let profile = grove::models::get_profile(&tx,&profile)?;
        assert!(grove::context::idle_elapsed(&tx,"2020-01-01T00:01:00Z",&sid,&profile)?.is_none());
        assert!(grove::context::idle_elapsed(&tx,"2020-01-01T00:01:30Z",&sid,&profile)?.is_some());
        tx.commit()?;
        Ok(())
    }).await.unwrap();
}

#[tokio::test]
async fn a_manual_summary_finishing_during_a_new_turn_does_not_reset_its_native_context() {
    let s = TestServer::start().await;
    let f = Fixture::start().await;
    let profile = s.fixture_profile(&f.base).await;
    let p = s.create_project("summary-race").await;
    let sid = s.create_session(p["id"].as_str().unwrap()).await["id"].as_str().unwrap().to_string();
    seed(&s, &sid, &profile).await;
    run(&s,&f,&sid,&profile,"recent question").await;
    let (step, release) = fixture::gated_text("STALE_SUMMARY_FIXTURE");
    f.push_for("You compress a conversation",step);
    let (client, url, token, chosen) = (s.client.clone(),format!("{}/api/v1/sessions/{sid}/compact",s.base),s.token.clone(),profile.clone());
    let summary = tokio::spawn(async move { client.post(url).bearer_auth(token).json(&json!({"profile_id":chosen})).send().await.unwrap() });
    tokio::time::timeout(std::time::Duration::from_secs(5),async {
        while !f.requests().iter().any(|r| r.to_string().contains("You compress a conversation")) {
            tokio::task::yield_now().await;
        }
    }).await.unwrap();
    f.push(fixture::hang_after("new turn working"));
    let (_, accepted) = s.post(&format!("/api/v1/sessions/{sid}/turns"),json!({"text":"new active request","profile_id":profile})).await;
    let tid = accepted["turn"]["id"].as_str().unwrap();
    s.wait_status(tid,"running").await;
    release.send(true).unwrap();
    let response = summary.await.unwrap();
    assert_eq!(response.status(),StatusCode::CONFLICT);
    let db = rusqlite::Connection::open(s.data_dir().join("grove.db")).unwrap();
    assert_eq!(db.query_row("SELECT COUNT(*) FROM cli_sessions WHERE session_id=?1",[&sid],|r|r.get::<_,i64>(0)).unwrap(),1);
    let (_, preview) = s.get(&format!("/api/v1/sessions/{sid}/model-input")).await;
    assert!(!preview.to_string().contains("STALE_SUMMARY_FIXTURE"));
    assert!(preview.to_string().contains("OLD_HISTORY_FIXTURE"));
    s.post(&format!("/api/v1/turns/{tid}/cancel"),json!({})).await;
    s.wait_status(tid,"cancelled").await;
}
