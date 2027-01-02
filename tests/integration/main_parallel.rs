//! 같은 프로젝트의 별개 일: 임시 작업 폴더에서 동시에 하고, 커밋 없이 원래 폴더에 합치며, 겹치면 원래 폴더를 두고 묻는다.
use crate::common;

use common::fixture::{self, Fixture};
use common::*;
use reqwest::StatusCode;
use serde_json::{Value, json};
use std::{path::{Path, PathBuf}, process::Command, time::Duration};
use tokio::sync::watch::Sender;

const LINES: &str = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args).current_dir(root).output().unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap()
}

fn shell(command: &str) -> fixture::Step { fixture::tool_calls(&[("w", "shell", json!({ "command": command }))]) }

struct Setup { s: TestServer, f: Fixture, profile: String, project: String, root: PathBuf }

impl Setup {
    /// 커밋하지 않은 변경(dirty.txt)과 stage한 변경(staged.txt)이 있는 저장소.
    async fn new() -> Self {
        let s = TestServer::start_default_permissions().await;
        let f = Fixture::start().await;
        let profile = s.fixture_profile(&f.base).await;
        let project = s.create_project("repo").await;
        let root = PathBuf::from(project["root_path"].as_str().unwrap());
        git(&root, &["init", "-q"]);
        for (name, text) in [("shared.txt", LINES), ("dirty.txt", "처음\n"), ("staged.txt", "처음\n"), (".gitignore", "results/\n")] { std::fs::write(root.join(name), text).unwrap(); }
        git(&root, &["add", "."]);
        git(&root, &["commit", "-qm", "처음"]);
        std::fs::write(root.join("staged.txt"), "올림\n").unwrap();
        git(&root, &["add", "staged.txt"]);
        std::fs::write(root.join("dirty.txt"), "고치던 것\n").unwrap();
        s.get("/api/v1/main").await;
        Self { s, f, profile, project: project["id"].as_str().unwrap().into(), root }
    }

    async fn session(&self) -> String { self.s.create_session(&self.project).await["id"].as_str().unwrap().into() }

    async fn reply(&self, session: &str, text: &str) -> Value {
        let (status, v) = self.s.post("/api/v1/main/replies", json!({ "session_id": session, "text": text, "profile_id": self.profile })).await;
        assert_eq!(status, StatusCode::ACCEPTED, "{v}");
        v["job"].clone()
    }

    /// 원래 폴더에서 도는 첫 일. 보내면 끝난다.
    async fn busy(&self) -> Sender<bool> {
        let (gated, release) = fixture::gated_text("첫 답");
        self.f.push_for("첫-일", gated);
        self.reply(&self.session().await, "첫-일").await;
        self.until(|_| self.f.requests().iter().any(|r| r.to_string().contains("첫-일"))).await;
        release
    }

    async fn overview(&self) -> Value { self.s.get("/api/v1/main").await.1 }

    async fn until(&self, done: impl Fn(&Value) -> bool) -> Value {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
        loop {
            let v = self.overview().await;
            if done(&v) { return v; }
            assert!(tokio::time::Instant::now() < deadline, "대기 시간 초과: {v}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    async fn answers(&self, count: usize) -> Vec<Value> {
        let main = self.overview().await["session_id"].as_str().unwrap().to_owned();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
        loop {
            let (_, v) = self.s.get(&format!("/api/v1/sessions/{main}/messages")).await;
            let found: Vec<Value> = v["items"].as_array().unwrap().iter().filter(|m| m["content"]["type"] == "main_answer").map(|m| m["content"].clone()).collect();
            if found.len() >= count { return found; }
            assert!(tokio::time::Instant::now() < deadline, "답변 대기 시간 초과: {found:?}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    fn read(&self, name: &str) -> String { std::fs::read_to_string(self.root.join(name)).unwrap_or_default() }

    /// 다 쓴 임시 폴더와 Git 기록이 남지 않는다.
    async fn cleaned(&self) {
        let dir = self.s.data_dir().join("work-copies");
        for _ in 0..200 {
            if std::fs::read_dir(&dir).unwrap().next().is_none() { break; }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        assert_eq!(git(&self.root, &["worktree", "list", "--porcelain"]).matches("worktree ").count(), 1);
        assert_eq!(git(&self.root, &["for-each-ref", "refs/grove"]), "");
    }
}

#[tokio::test]
async fn separate_work_runs_at_once_and_comes_back_without_commits() {
    let t = Setup::new().await;
    let (head, release) = (git(&t.root, &["rev-parse", "HEAD"]), t.busy().await);
    // 커밋하지 않은 변경에서 시작해 그 파일도 고치고, 새 파일과 무시되는 결과 파일을 만든다.
    t.f.push_for("둘째-일", shell("cat dirty.txt staged.txt > new.txt && echo 더함 >> dirty.txt && mkdir -p results && echo 보고 > results/a.txt && ln -s /tmp node_modules && pwd > where.txt"));
    t.f.push_for("둘째-일", fixture::text("둘째 답 results/a.txt"));
    t.reply(&t.session().await, "둘째-일").await;
    assert_eq!(t.answers(1).await[0]["text"], "둘째 답 results/a.txt", "첫 일이 도는 동안 끝난다");
    assert_eq!((t.read("new.txt").as_str(), t.read("dirty.txt").as_str(), t.read("results/a.txt").as_str()), ("고치던 것\n올림\n", "고치던 것\n더함\n", "보고\n"));
    assert!(t.read("where.txt").contains("work-copies") && !t.root.join("node_modules").exists());
    assert_eq!(git(&t.root, &["rev-parse", "HEAD"]), head);
    assert_eq!(git(&t.root, &["status", "--porcelain"]), " M dirty.txt\nM  staged.txt\n?? new.txt\n?? where.txt\n", "stage한 것은 그대로다");
    assert!(t.f.requests().iter().any(|r| r.to_string().contains("<temporary_copy>")));
    t.cleaned().await;
    // 커밋처럼 폴더 전체를 다루는 일은 앞선 일을 기다린다.
    t.f.push_for("셋째-일", fixture::text("커밋 답"));
    t.reply(&t.session().await, "셋째-일 커밋해 줘").await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(t.overview().await["jobs"][1]["status"], "queued");
    release.send_replace(true);
    assert_eq!(t.answers(3).await[2]["text"], "커밋 답");
    assert!(t.overview().await["held"].is_null());
}

#[tokio::test]
async fn edits_to_the_same_file_wait_for_the_folder_and_both_remain() {
    let t = Setup::new().await;
    let release = t.busy().await;
    let (near, far) = (t.session().await, t.session().await);
    t.f.push_for("겹침-일", shell("sed -i s/^5$/다섯/ shared.txt"));
    t.f.push_for("겹침-일", fixture::text("겹침 답"));
    t.f.push_for("다름-일", shell("sed -i s/^9$/아홉/ shared.txt"));
    t.f.push_for("다름-일", fixture::text("다름 답"));
    t.reply(&near, "겹침-일").await;
    t.reply(&far, "다름-일").await;
    // 먼저 끝난 쪽은 바로 합치고, 같은 파일을 고친 다른 쪽은 원래 폴더의 일이 끝나기를 기다린다.
    t.answers(1).await;
    t.until(|v| v["jobs"].as_array().unwrap().iter().any(|j| j["merging"] == true)).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(t.answers(1).await.len(), 1);
    release.send_replace(true);
    t.answers(3).await;
    t.cleaned().await;
    assert_eq!(t.read("shared.txt"), LINES.replace('5', "다섯").replace('9', "아홉"), "다른 줄이면 둘 다 남는다");
}

#[tokio::test]
async fn conflict_keeps_the_folder_until_the_user_chooses() {
    let t = Setup::new().await;
    let release = t.busy().await;
    for marker in ["겹침-일", "겹침-이"] {
        t.f.push_for(marker, shell("sed -i s/^5$/다섯/ shared.txt && touch ready && while [ ! -e go ]; do sleep 0.02; done; rm ready go"));
        t.f.push_for(marker, fixture::text("겹침 답"));
    }
    let (first, second) = (t.session().await, t.session().await);
    let ready = || -> Vec<PathBuf> {
        std::fs::read_dir(t.s.data_dir().join("work-copies")).map(|d| d.flatten().map(|e| e.path()).filter(|p| p.join("ready").exists()).collect()).unwrap_or_default()
    };
    let first_job = t.reply(&first, "겹침-일").await;
    t.reply(&second, "겹침-이").await;
    // 도구는 프로젝트마다 하나씩 실행하므로 하나씩 놓아준다. 그 사이 원래 폴더의 같은 줄이 바뀐다.
    t.until(|v| v["jobs"].as_array().unwrap().iter().all(|j| j["status"] == "running")).await;
    std::fs::write(t.root.join("shared.txt"), LINES.replace('5', "five")).unwrap();
    for _ in 0..2 {
        t.until(|_| !ready().is_empty()).await;
        for copy in ready() { std::fs::write(copy.join("go"), "").unwrap(); while copy.join("ready").exists() { tokio::time::sleep(Duration::from_millis(5)).await; } }
    }
    // 원래 폴더에서 일이 도는 동안에는 겹친 파일을 합치지 않는다.
    t.until(|v| v["jobs"].as_array().unwrap().iter().filter(|j| j["merging"] == true).count() == 2).await;
    release.send_replace(true);
    t.answers(3).await;
    let held = t.overview().await["held"].as_array().unwrap().clone();
    assert_eq!(held.len(), 2, "{held:?}");
    assert!(held.iter().all(|h| h["state"] == "conflict" && h["files"] == json!(["shared.txt"])), "{held:?}");
    assert_eq!(t.read("shared.txt"), LINES.replace('5', "five"));

    // 정리해서 합치기: 충돌 표시를 그 대화가 풀고 합친다.
    let own = if held[0]["job_id"] == first_job["id"] { "겹침-일" } else { "겹침-이" };
    t.f.push_for(own, shell("grep -q '<<<<<<<' shared.txt && sed -i -e '/^<<<<<<<\\|^=======\\|^>>>>>>>/d' shared.txt"));
    t.f.push_for(own, fixture::text("정리했어"));
    let (status, v) = t.s.post(&format!("/api/v1/main/held/{}/resolve", held[0]["id"].as_str().unwrap()), json!({})).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{v}");
    assert_eq!(t.answers(4).await[3]["text"], "정리했어");
    let merged = t.read("shared.txt");
    assert!(merged.contains("다섯") && merged.contains("five") && !merged.contains("<<<<"), "{merged}");

    // 버리기: 원래 폴더는 그대로 두고 임시 폴더만 지운다.
    let (status, v) = t.s.post(&format!("/api/v1/main/held/{}/discard", held[1]["id"].as_str().unwrap()), json!({})).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{v}");
    t.cleaned().await;
    assert_eq!(t.read("shared.txt"), merged);
    assert!(t.overview().await["held"].is_null());
}

#[tokio::test]
async fn unfinished_work_stays_apart_and_restart_still_merges() {
    let mut t = Setup::new().await;
    let _release = t.busy().await;
    let session = t.session().await;
    t.f.push_for("멈춤-일", shell("echo 반쯤 > half.txt"));
    t.f.push_for("멈춤-일", fixture::hang_after("하는 중"));
    let job = t.reply(&session, "멈춤-일").await;
    t.until(|_| t.f.requests().iter().filter(|r| r.to_string().contains("멈춤-일")).count() == 2).await;
    t.s.restart().await;
    let held = t.until(|v| v["held"].is_array()).await["held"].clone();
    assert_eq!((&held[0]["state"], &held[0]["files"], &held[0]["job_id"]), (&json!("unfinished"), &json!(["half.txt"]), &job["id"]), "{held}");
    assert!(!t.root.join("half.txt").exists());
    // 이어서 말하면 하던 폴더에서 계속하고 끝나면 합친다.
    t.f.push_for("멈춤-일", shell("echo 마저 >> half.txt"));
    t.f.push_for("멈춤-일", fixture::text("끝냈어"));
    t.reply(&session, "계속").await;
    t.answers(3).await;
    assert_eq!(t.read("half.txt"), "반쯤\n마저\n");
    t.cleaned().await;
}
