use super::*;
use futures_util::FutureExt;
use serde_json::json;
use tokio::sync::oneshot;

#[test]
fn codex_uses_every_bucket_and_does_not_duplicate_the_legacy_view() {
    let value = json!({
        "accountId":"private-account",
        "rateLimits":{"primary":{"usedPercent":99}},
        "rateLimitsByLimitId":{
            "codex":{"primary":{"usedPercent":18,"windowDurationMins":300,"resetsAt":1800000000},
                "secondary":{"usedPercent":100,"windowDurationMins":10080,"resetsAt":null},
                "credits":{"balance":"12.50","unlimited":false}},
            "review":{"limitName":"Review","primary":{"usedPercent":1,"windowDurationMins":1440}},
            "spark":{"limitName":"Spark","primary":{"usedPercent":105,"windowDurationMins":300},
                "individualLimit":{"remainingPercent":40,"resetsAt":1800000000},
                "credits":{"unlimited":true}}
        }
    });
    let limits = codex_limits(&value).unwrap();
    assert_eq!(limits.len(), 7);
    assert_eq!(limits[0].label, "5시간");
    assert_eq!(limits[0].remaining_percent, Some(82.0));
    assert_eq!(limits[0].resets_at.as_deref(), Some("2027-01-15T08:00:00Z"));
    assert_eq!(limits[1].label, "주간");
    assert_eq!(limits[1].remaining_percent, Some(0.0));
    assert_eq!(limits[2].remaining.as_deref(), Some("12.5"));
    assert_eq!(limits[3].label, "Review 1일");
    assert_eq!(limits[4].remaining_percent, Some(0.0));
    assert_eq!(limits[5].remaining_percent, Some(40.0));
    assert_eq!(limits[6].remaining.as_deref(), Some("무제한"));
    assert!(!serde_json::to_string(&limits).unwrap().contains("private-account"));
}

#[test]
fn missing_windows_are_not_full_or_zero_and_durations_are_not_assumed() {
    assert!(codex_limits(&json!({"rateLimits":{}})).unwrap().is_empty());
    let limits = codex_limits(&json!({"rateLimits":{"secondary":{"usedPercent":0,"windowDurationMins":60}}})).unwrap();
    assert_eq!(limits[0].label, "1시간");
    assert_eq!(limits[0].remaining_percent, Some(100.0));
    assert!(limits[0].resets_at.is_none());
    for value in [
        json!({}), json!({"rateLimits":"invalid"}),
        json!({"rateLimits":{"primary":{"usedPercent":null}}}),
        json!({"rateLimits":{"primary":{"usedPercent":-1}}}),
        json!({"rateLimits":{"primary":{"usedPercent":3,"resetsAt":"invalid"}}}),
        json!({"rateLimits":{"credits":{"balance":"private-secret"}}}),
    ] { assert!(codex_limits(&value).is_err()); }
}

#[test]
fn claude_puts_shared_windows_first_and_keeps_model_weekly_limits_apart() {
    let report = json!({"rate_limits":{"limits":[
        {"kind":"weekly_scoped","percent":80,"resets_at":"2026-12-02T07:00:00.491307+00:00",
            "scope":{"model":{"id":null,"display_name":"Fable"},"surface":null}},
        {"kind":"weekly_scoped","percent":30,"scope":{"model":{"display_name":"Fable"},"surface":null}},
        {"kind":"weekly_scoped","percent":55,"scope":{"model":null,"surface":{"display_name":"CLI"}}},
        {"kind":"weekly_scoped","percent":66,"scope":{"model":{"display_name":"Opus"},"surface":{"display_name":"CLI"}}},
        {"kind":"weekly_scoped","percent":101,"scope":{"model":{"display_name":"Sonnet"}}},
        {"kind":"session","percent":91,"scope":{"surface":{"display_name":"CLI"}}},
        {"kind":"weekly_all","percent":100,"resets_at":null},
        {"kind":"session","percent":12.5,"resets_at":"2026-11-20T14:00:00+09:00"},
    ]}, "session":{"private":"must-not-be-returned"}});
    let limits = claude_limits(&report).unwrap();
    assert_eq!(limits.len(), 3);
    assert_eq!(limits[0].label, "5시간");
    assert_eq!(limits[0].remaining_percent, Some(87.5));
    assert_eq!(limits[0].resets_at.as_deref(), Some("2026-11-20T05:00:00Z"));
    assert_eq!(limits[1].label, "주간");
    assert_eq!(limits[1].remaining_percent, Some(0.0));
    assert!(limits[..2].iter().all(|limit| limit.model.is_none()));
    // 제품 전용·사용률이 잘못된 모델 행은 버리고, 같은 모델은 처음 행만 쓴다.
    assert_eq!(limits[2].label, "Fable 주간");
    assert_eq!(limits[2].model.as_deref(), Some("Fable"));
    assert_eq!(limits[2].remaining_percent, Some(20.0));
    assert_eq!(limits[2].resets_at.as_deref(), Some("2026-12-02T07:00:00.491307Z"));
    let json = serde_json::to_value(&limits).unwrap();
    assert!(json[0].get("model").is_none(), "공용 한도에는 model 필드를 보내지 않는다");
    assert_eq!(json[2]["model"], "Fable");
    assert!(!json.to_string().contains("must-not-be-returned"));
}

#[test]
fn claude_does_not_invent_missing_meters_or_reuse_invalid_rows() {
    assert!(claude_limits(&json!({"rate_limits":null})).is_err());
    assert!(claude_limits(&json!({"rate_limits":{"limits":[]}})).unwrap().is_empty());
    let limits = claude_limits(&json!({"rate_limits":{"limits":[
        {"kind":"session","percent":101}, {"kind":"session","percent":null},
        {"kind":"session","percent":33,"resets_at":"invalid"},
        {"kind":"weekly_all","percent":0,"resets_at":null},
    ]}})).unwrap();
    assert_eq!(limits.len(), 1);
    assert_eq!(limits[0].label, "주간");
    assert_eq!(limits[0].remaining_percent, Some(100.0));
}

#[tokio::test]
async fn cache_is_per_provider_and_clear_removes_old_account_values() {
    let cache = Cache::default();
    let usage = sample_usage("2026-01-01T00:00:00Z");
    *cache.codex.value.lock().unwrap() = Some((Instant::now() + Duration::from_secs(60), usage.clone()));
    assert_eq!(cache.read("codex_cli", "ignored").await.checked_at, usage.checked_at);
    cache.clear("claude_code").await;
    assert!(cache.codex.snapshot().is_some());
    cache.clear("codex_cli").await;
    assert!(cache.codex.snapshot().is_none());
}

fn sample_usage(checked_at: &str) -> AccountUsage {
    AccountUsage { protocol:"codex_cli".into(), name:"Codex".into(), status:"available".into(),
        limits:vec![], checked_at:checked_at.into() }
}

#[tokio::test]
async fn display_returns_expired_usage_while_a_single_refresh_updates_it() {
    let entry = Arc::new(Entry::default());
    let old = "2026-01-01T00:00:00Z";
    let updated = "2026-01-01T00:01:00Z";
    *entry.value.lock().unwrap() = Some((Instant::now(), sample_usage(old)));
    let (finish, pending) = oneshot::channel();
    let first = entry.read_for_display(async { pending.await.unwrap() })
        .now_or_never().expect("기존 표시값은 공급자 응답을 기다리지 않는다");
    assert_eq!(first.checked_at, old);

    let second = entry.read_for_display(async { panic!("갱신이 겹쳐 실행됐다") })
        .now_or_never().expect("진행 중인 갱신도 표시를 막지 않는다");
    assert_eq!(second.checked_at, old);
    let fresh = entry.read(async { panic!("보조 작업도 진행 중인 갱신을 재사용한다") });
    tokio::pin!(fresh);
    assert!(futures_util::poll!(&mut fresh).is_pending());

    finish.send(sample_usage(updated)).unwrap_or_else(|_| panic!("진행 중인 갱신이 없다"));
    assert_eq!(fresh.await.checked_at, updated);
    assert_eq!(entry.read_for_display(async { panic!("유효한 캐시는 갱신하지 않는다") }).await.checked_at, updated);
}
