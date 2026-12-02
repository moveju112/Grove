use super::*;
use rusqlite::params;

const NOW: &str = "2026-12-01T00:00:00Z";

fn at(value: &str) -> OffsetDateTime { crate::util::parse_time(value).unwrap() }
fn signed_in(expires_at: Option<&str>) -> Seen { Seen::SignedIn { expires_at: expires_at.map(str::to_owned), recovered: false } }
fn rec(alert: Alert, expires_at: Option<&str>) -> Record { Record { alert, expires_at: expires_at.map(str::to_owned) } }

#[test]
fn alerts_fire_once_per_state_change() {
    let now = at(NOW);
    let far = Some("2026-12-30T00:00:00Z");
    let soon = Some("2026-12-03T12:00:00Z");
    assert_eq!(next(None, &signed_in(far), now), Some((rec(Alert::SignedIn, far), false)));
    assert_eq!(next(Some(&rec(Alert::SignedIn, far)), &signed_in(far), now), None);
    assert_eq!(next(Some(&rec(Alert::SignedIn, far)), &signed_in(soon), now), Some((rec(Alert::Expiring, soon), true)));
    // CLI가 만료 시각을 조금 옮겨도 같은 만료 예정 상태라 다시 알리지 않는다.
    let moved = Some("2026-12-03T13:00:00Z");
    assert_eq!(next(Some(&rec(Alert::Expiring, soon)), &signed_in(moved), now), Some((rec(Alert::Expiring, moved), false)));
    assert_eq!(next(Some(&rec(Alert::Expiring, soon)), &Seen::SignedOut, now), Some((rec(Alert::SignedOut, None), true)));
    assert_eq!(next(Some(&rec(Alert::SignedOut, None)), &Seen::SignedOut, now), None);
    assert_eq!(next(Some(&rec(Alert::SignedOut, None)), &Seen::Rejected { expires_at: far.map(str::to_owned) }, now), None);
    assert_eq!(next(Some(&rec(Alert::SignedOut, None)), &signed_in(far), now), Some((rec(Alert::SignedIn, far), false)));
    // 만료 시각을 모르는 로그인(Codex·API 키)은 만료 예정으로 보지 않는다.
    assert_eq!(next(None, &signed_in(None), now), Some((rec(Alert::SignedIn, None), false)));
    assert_eq!(next(None, &Seen::SignedOut, now), Some((rec(Alert::SignedOut, None), true)));
}

#[test]
fn rejected_login_stays_until_a_new_login_or_success() {
    let now = at(NOW);
    let far = Some("2026-12-30T00:00:00Z");
    let rejected = rec(Alert::Rejected, far);
    assert_eq!(next(Some(&rec(Alert::SignedIn, far)), &Seen::Rejected { expires_at: far.map(str::to_owned) }, now), Some((rejected.clone(), true)));
    assert_eq!(next(Some(&rejected), &Seen::Rejected { expires_at: far.map(str::to_owned) }, now), None);
    // 토큰이 폐기돼도 CLI는 같은 로그인을 보고한다.
    assert_eq!(next(Some(&rejected), &signed_in(far), now), None);
    let renewed = Some("2027-01-01T00:00:00Z");
    assert_eq!(next(Some(&rejected), &signed_in(renewed), now), Some((rec(Alert::SignedIn, renewed), false)));
    assert_eq!(next(Some(&rejected), &Seen::SignedIn { expires_at: far.map(str::to_owned), recovered: true }, now), Some((rec(Alert::SignedIn, far), false)));
    assert_eq!(next(Some(&rejected), &Seen::SignedOut, now), Some((rec(Alert::SignedOut, None), false)), "이미 알린 원인");
}

#[test]
fn expiring_message_counts_whole_days_left() {
    let now = at(NOW);
    let message = |expires_at| super::message("claude_code", &rec(Alert::Expiring, Some(expires_at)), now);
    assert_eq!(message("2026-12-03T23:00:00Z"), ("Claude Code 로그인 만료 예정".into(), "3일 안에 로그인이 만료돼요. Grove에서 다시 로그인하세요.".into()));
    assert_eq!(message("2026-12-01T05:00:00Z").1, "하루 안에 로그인이 만료돼요. Grove에서 다시 로그인하세요.");
    assert_eq!(super::message("codex_cli", &rec(Alert::Rejected, None), now).0, "Codex 로그인 필요");
}

fn database(dir: &std::path::Path) -> Connection {
    let c = Connection::open_in_memory().unwrap();
    crate::vault::register(&c, dir).unwrap();
    for migration in crate::store::MIGRATIONS { c.execute_batch(migration).unwrap(); }
    // 등록 기기 행 없이 전송 대기열만 확인한다.
    c.pragma_update(None, "foreign_keys", false).unwrap();
    c.execute("INSERT INTO model_profiles(id,name,protocol,base_url,model,enabled,created_at,updated_at) VALUES('claude','Claude','claude_code','','default',1,'t','t')", []).unwrap();
    c.execute("INSERT INTO web_push_subscriptions(endpoint,root_id,token_id,p256dh,auth,scope,server,vibrate) VALUES('https://push.invalid/1','root','token','key',grove_encrypt('auth'),'https://grove.invalid/','00',0)", []).unwrap();
    c
}

fn count(c: &Connection, sql: &str) -> i64 { c.query_row(sql, [], |row| row.get(0)).unwrap() }

#[test]
fn recording_persists_dedupes_and_enqueues_account_push() {
    let dir = tempfile::tempdir().unwrap();
    let mut c = database(dir.path());
    assert_eq!(record(&mut c, NOW, "codex_cli", &Seen::SignedOut, false).unwrap(), None, "연결하지 않은 계정");
    let soon = Some("2026-12-02T12:00:00Z".to_owned());
    let expiring = Seen::SignedIn { expires_at: soon.clone(), recovered: false };
    assert_eq!(record(&mut c, NOW, "claude_code", &expiring, false).unwrap(), Some((Alert::Expiring, true)));
    assert_eq!(record(&mut c, NOW, "claude_code", &expiring, false).unwrap(), Some((Alert::Expiring, false)));
    assert_eq!(count(&c, "SELECT count(*) FROM notifications WHERE kind='agent_auth' AND ref_id='claude_code' AND project_id IS NULL"), 1);
    assert_eq!(count(&c, "SELECT count(*) FROM web_push_outbox"), 1);
    let payload: String = c.query_row("SELECT grove_decrypt(payload) FROM web_push_outbox", [], |row| row.get(0)).unwrap();
    let payload: serde_json::Value = serde_json::from_str(&payload).unwrap();
    assert_eq!((payload["account"].as_str(), payload["expiring"].as_bool()), (Some("claude_code"), Some(true)));
    assert!(payload["tag"].as_str().unwrap().starts_with("notification:"));
    assert_eq!(alerts(&c).unwrap(), vec![AgentAuthAlert { protocol: "claude_code".into(), state: "expiring".into(), expires_at: soon.clone() }]);

    // 직접 로그아웃한 계정은 상태만 맞추고 배너 목록에도 넣지 않는다.
    assert_eq!(record(&mut c, NOW, "claude_code", &Seen::SignedOut, true).unwrap(), Some((Alert::SignedOut, true)));
    assert_eq!(count(&c, "SELECT count(*) FROM notifications"), 1);
    assert_eq!(signed_out(&c).unwrap(), vec!["claude_code".to_owned()]);
    assert!(alerts(&c).unwrap().is_empty());
    assert!(count(&c, "SELECT count(*) FROM events WHERE kind='agent_auth.changed'") >= 2);
}

#[test]
fn alerts_follow_connected_accounts_and_carry_notification() {
    let dir = tempfile::tempdir().unwrap();
    let mut c = database(dir.path());
    let far = Some("2026-12-30T00:00:00Z".to_owned());
    record(&mut c, NOW, "claude_code", &Seen::SignedIn { expires_at: far.clone(), recovered: false }, false).unwrap();
    record(&mut c, NOW, "claude_code", &Seen::Rejected { expires_at: far.clone() }, false).unwrap();
    // 알린 거절이 로그아웃으로 바뀌면 다시 알리지 않지만 배너는 유지한다.
    assert_eq!(record(&mut c, NOW, "claude_code", &Seen::SignedOut, false).unwrap(), Some((Alert::SignedOut, true)));
    assert_eq!(count(&c, "SELECT count(*) FROM notifications"), 1);
    assert_eq!(alerts(&c).unwrap(), vec![AgentAuthAlert { protocol: "claude_code".into(), state: "signed_out".into(), expires_at: None }]);
    c.execute("UPDATE model_profiles SET enabled=0", []).unwrap();
    assert!(alerts(&c).unwrap().is_empty(), "비활성 계정의 알림은 보이지 않는다");
    forget_disconnected(&c).unwrap();
    c.execute("UPDATE model_profiles SET enabled=1", []).unwrap();
    assert!(alerts(&c).unwrap().is_empty(), "다시 연결해도 이전 기록을 되살리지 않는다");
    assert_eq!(count(&c, "SELECT count(*) FROM agent_auth_alerts"), 0);
}

#[test]
fn a_completed_turn_after_rejection_clears_it() {
    let dir = tempfile::tempdir().unwrap();
    let mut c = database(dir.path());
    let far = Some("2026-12-30T00:00:00Z".to_owned());
    record(&mut c, NOW, "claude_code", &Seen::SignedIn { expires_at: far.clone(), recovered: false }, false).unwrap();
    assert_eq!(record(&mut c, NOW, "claude_code", &Seen::Rejected { expires_at: far.clone() }, false).unwrap(), Some((Alert::Rejected, true)));
    let later = "2026-12-01T01:00:00Z";
    let seen = Seen::SignedIn { expires_at: far.clone(), recovered: false };
    assert_eq!(record(&mut c, later, "claude_code", &seen, false).unwrap(), Some((Alert::Rejected, false)));
    c.execute_batch("INSERT INTO projects(id,name,root_path,created_at,updated_at) VALUES('p','p','/fixture','t','t');
        INSERT INTO sessions(id,project_id,title,created_at,updated_at) VALUES('s','p','s','t','t');
        INSERT INTO messages(id,session_id,seq,role,content,created_at) VALUES('m','s',1,'user','{}','t');").unwrap();
    // 거절을 기록한 시각과 같은 때 끝난 턴은 회복으로 보지 않는다.
    c.execute("INSERT INTO turns(id,session_id,status,request_message_id,profile_id,owner_epoch,created_at,updated_at) VALUES('old','s','completed','m','claude','e',?1,?1)", params![NOW]).unwrap();
    assert_eq!(record(&mut c, later, "claude_code", &seen, false).unwrap(), Some((Alert::Rejected, false)));
    c.execute("INSERT INTO turns(id,session_id,status,request_message_id,profile_id,owner_epoch,created_at,updated_at) VALUES('t','s','completed','m','claude','e',?1,?1)", params![later]).unwrap();
    assert_eq!(record(&mut c, "2026-12-01T02:00:00Z", "claude_code", &seen, false).unwrap(), Some((Alert::SignedIn, true)));
    assert_eq!(count(&c, "SELECT count(*) FROM notifications"), 1);
}
