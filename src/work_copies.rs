//! 같은 프로젝트의 별개 일을 동시에 하기 위한 임시 작업 폴더(Canopy 전용).
//!
//! - 원래 폴더에서 다른 일이 도는 동안만 만든다. 커밋하지 않은 변경까지 그대로 복사해 시작하고, 일이 끝나면 고친 내용만
//!   원래 폴더에 커밋하지 않은 변경으로 합친 뒤 지운다. 사용자의 index·브랜치·커밋은 바꾸지 않는다.
//! - 시작할 때의 내용(base)을 공통 조상으로 3-way merge한다. 이미 합친 뒤 다시 실행해도 결과가 같아, 도중에 서버가 꺼져도 다시 합치면 된다.
//! - 합칠 수 없으면 원래 폴더를 건드리지 않고 복사본을 남긴 채 사용자에게 묻는다.
//! - 사용자가 관리하는 워크스페이스(`worktrees`)와 별개다. 프로젝트의 워크스페이스 모드나 목록에 나타나지 않는다.

use crate::App;
use crate::error::{ApiError, ApiResult};
use crate::git::{GitOut, fail};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::Duration;

const DIR: &str = "work-copies";
/// 한 프로젝트에서 원래 폴더 말고 더 쓰는 폴더 수.
pub(crate) const MAX_PER_PROJECT: i64 = 3;
/// 복사에 드는 시간과 디스크의 상한. 넘으면 차례로 한다.
const MAX_FILES: usize = crate::worktrees::LARGE_REPO_FILES;
const MAX_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_UNTRACKED_BYTES: u64 = 200 * 1024 * 1024;

#[derive(Debug, Clone)]
pub(crate) struct WorkCopy {
    pub id: String,
    pub project_id: String,
    pub session_id: String,
    pub root: PathBuf,
    pub path: PathBuf,
    pub base: String,
    /// active(일하는 중) · merging(합칠 차례) · conflict(겹쳐서 물어보는 중) · unfinished(끝내지 못함) · done(지우면 됨)
    pub status: String,
}

const COLS: &str = "id,project_id,session_id,root,path,base,status";

fn from_row(r: &Row) -> rusqlite::Result<WorkCopy> {
    Ok(WorkCopy {
        id: r.get(0)?, project_id: r.get(1)?, session_id: r.get(2)?, root: PathBuf::from(r.get::<_, String>(3)?),
        path: PathBuf::from(r.get::<_, String>(4)?), base: r.get(5)?, status: r.get(6)?,
    })
}

/// 합치지 못해 사용자의 선택을 기다리는 일.
#[derive(Debug, Serialize, ts_rs::TS)]
pub struct HeldWork {
    pub id: String,
    /// 이 선택을 보일 답변의 일.
    pub job_id: String,
    /// conflict(같은 곳을 고쳐 합치지 못함) · unfinished(끝내지 못함)
    pub state: String,
    /// conflict면 겹친 파일, unfinished면 고친 파일.
    pub files: Vec<String>,
}

pub(crate) fn held(c: &Connection) -> ApiResult<Vec<HeldWork>> {
    let mut st = c.prepare("SELECT w.id,w.job_id,w.status,w.files FROM work_copies w WHERE w.status IN ('conflict','unfinished') AND w.files IS NOT NULL \
        AND NOT EXISTS(SELECT 1 FROM main_jobs j WHERE j.session_id=w.session_id AND j.status IN ('queued','running')) ORDER BY w.created_at")?;
    Ok(st.query_map([], |r| Ok(HeldWork {
        id: r.get(0)?, job_id: r.get(1)?, state: r.get(2)?, files: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default(),
    }))?.collect::<Result<_, _>>()?)
}

pub(crate) fn get(c: &Connection, id: &str) -> ApiResult<WorkCopy> {
    c.query_row(&format!("SELECT {COLS} FROM work_copies WHERE id=?1"), [id], from_row).optional()?
        .ok_or_else(|| ApiError::not_found("남아 있는 작업이 없습니다"))
}

/// 이 대화가 일하는 복사본. 자식 에이전트는 부모의 폴더에서 함께 일한다.
pub(crate) fn of_session(c: &Connection, session: &str) -> ApiResult<Option<WorkCopy>> {
    let mut id = session.to_owned();
    for _ in 0..8 {
        if let Some(copy) = c.query_row(&format!("SELECT {COLS} FROM work_copies WHERE session_id=?1 AND status!='done'"), [&id], from_row).optional()? {
            return Ok(Some(copy));
        }
        match c.query_row("SELECT parent_session_id FROM agent_runs WHERE child_session_id=?1", [&id], |r| r.get(0)).optional()? {
            Some(parent) => id = parent,
            None => break,
        }
    }
    Ok(None)
}

pub(crate) fn count(c: &Connection, project: &str) -> ApiResult<i64> {
    Ok(c.query_row("SELECT COUNT(*) FROM work_copies WHERE project_id=?1 AND status IN ('active','merging')", [project], |r| r.get(0))?)
}

/// 원래 폴더에서 일하는 대화가 있는지.
pub(crate) fn folder_busy(c: &Connection, project: &str) -> ApiResult<bool> {
    Ok(c.query_row(
        "SELECT EXISTS(SELECT 1 FROM turns t JOIN sessions s ON s.id=t.session_id WHERE s.project_id=?1 AND t.status IN ('queued','running','awaiting_approval') \
         AND s.worktree_id IS NULL AND NOT EXISTS(SELECT 1 FROM work_copies w WHERE w.status!='done' AND (w.session_id=s.id \
             OR w.session_id=(SELECT parent_session_id FROM agent_runs WHERE child_session_id=s.id))))", [project], |r| r.get(0))?)
}

/// 커밋·배포처럼 원래 폴더 전체를 다루는 일이 도는지. 도는 동안에는 합치지 않아 그 일에 섞이지 않게 한다.
fn exclusive_running(c: &Connection, project: &str) -> ApiResult<bool> {
    Ok(c.query_row(
        "SELECT EXISTS(SELECT 1 FROM main_jobs j WHERE j.project_id=?1 AND j.status='running' AND j.parallel=0 \
         AND NOT EXISTS(SELECT 1 FROM work_copies w WHERE w.session_id=j.session_id AND w.status!='done'))", [project], |r| r.get(0))?)
}

pub(crate) fn insert(tx: &Connection, now: &str, created: &Created, project: &str, session: &str, job: &str) -> ApiResult<()> {
    tx.execute(
        "INSERT INTO work_copies (id,project_id,session_id,job_id,root,path,base,status,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,'active',?8)",
        params![created.id, project, session, job, created.root.to_string_lossy(), created.path.to_string_lossy(), created.base, now],
    )?;
    Ok(())
}

/// 복사본에서 이어서 일을 시작한다.
pub(crate) fn resume(tx: &Connection, id: &str, job: &str, base: Option<&str>) -> ApiResult<()> {
    tx.execute("UPDATE work_copies SET status='active',files=NULL,job_id=?2,base=COALESCE(?3,base) WHERE id=?1", params![id, job, base])?;
    Ok(())
}

/// 복사본에서 일하던 턴이 끝났다. 잘 끝났으면 합칠 차례로 두고 true를 돌려준다.
pub(crate) fn on_turn_finished(c: &Connection, turn: &str, completed: bool) -> ApiResult<bool> {
    let session: String = c.query_row("SELECT session_id FROM turns WHERE id=?1", [turn], |r| r.get(0))?;
    let changed = c.execute("UPDATE work_copies SET status=?2,files=NULL WHERE session_id=?1 AND status IN ('active','conflict','unfinished')",
        params![session, if completed { "merging" } else { "unfinished" }])?;
    Ok(changed > 0 && completed)
}

/// 답변에 적힌 복사본 경로를 원래 폴더로 바꾼다. 복사본은 합친 뒤 사라진다.
pub(crate) fn rewrite_paths(c: &Connection, session: &str, content: &mut Value) -> ApiResult<()> {
    fn visit(value: &mut Value, from: &str, to: &str) {
        match value {
            Value::String(text) if text.contains(from) => *text = text.replace(from, to),
            Value::Array(items) => items.iter_mut().for_each(|item| visit(item, from, to)),
            Value::Object(map) => map.values_mut().for_each(|item| visit(item, from, to)),
            _ => {}
        }
    }
    if let Some(copy) = of_session(c, session)? { visit(content, &copy.path.to_string_lossy(), &copy.root.to_string_lossy()); }
    Ok(())
}

/// 복사본에서 일하는 모델에만 보내는 안내.
pub(crate) fn notice(root: &Path, conflicts: &[String]) -> String {
    let mut text = format!("<temporary_copy>\nOther work is running in the project folder `{0}`, so you work in a temporary copy: your current directory. \
        It started with the same files, including uncommitted changes. When you finish, Grove merges your file edits back into the project folder by itself. \
        Edit files only here, never in `{0}`. Do not commit, push, switch branches, deploy or start long-running servers here; if the user wants that, say it can be asked for after this work is merged. \
        Files ignored by Git (dependencies, build output, .env) are not copied. Read them from `{0}` when you need them, avoid a full reinstall or rebuild, \
        and say in your answer which checks you could not run.\n", root.display());
    if !conflicts.is_empty() {
        text.push_str(&format!("The project folder changed the same places while you worked. Those changes are now merged into this copy and these files contain conflict markers:\n{}\n\
            Resolve every marker so that both changes keep working.\n", conflicts.iter().map(|f| format!("- {f}")).collect::<Vec<_>>().join("\n")));
    }
    text.push_str("</temporary_copy>\n\n");
    text
}

// ---------------- Git ----------------

/// 사용자의 hook·서명·이름 설정에 기대지 않고, 필요하면 별도 index를 쓴다.
async fn run(dir: &Path, args: &[&str], index: Option<&Path>) -> ApiResult<GitOut> {
    let mut all = vec!["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "user.name=Grove", "-c", "user.email=grove@localhost",
        "-c", "rerere.enabled=false", "-c", "gc.auto=0", "-c", "advice.detachedHead=false", "-c", "core.safecrlf=false"];
    all.extend(args);
    let mut cmd = crate::git::command(dir, &all, false);
    if let Some(index) = index { cmd.env("GIT_INDEX_FILE", index); }
    let out = tokio::time::timeout(Duration::from_secs(60), cmd.output()).await
        .map_err(|_| ApiError::internal("git 명령이 60초 안에 끝나지 않았습니다"))?
        .map_err(|e| ApiError::internal(format!("git 실행 실패: {e}")))?;
    Ok(GitOut { code: out.status.code().unwrap_or(-1), stdout: out.stdout, stderr: String::from_utf8_lossy(&out.stderr).trim().to_string() })
}

async fn ok(dir: &Path, args: &[&str], index: Option<&Path>) -> ApiResult<Vec<u8>> {
    let out = run(dir, args, index).await?;
    if out.code != 0 { return Err(fail(&out, args[0])); }
    Ok(out.stdout)
}

async fn line(dir: &Path, args: &[&str], index: Option<&Path>) -> ApiResult<String> {
    Ok(String::from_utf8_lossy(&ok(dir, args, index).await?).trim().to_string())
}

fn names(raw: &[u8]) -> Vec<String> {
    raw.split(|b| *b == 0).filter(|s| !s.is_empty()).map(|s| String::from_utf8_lossy(s).into_owned()).collect()
}

async fn changed(dir: &Path, from: &str, to: &str) -> ApiResult<Vec<String>> {
    Ok(names(&ok(dir, &["diff", "--name-only", "--no-renames", "-z", from, to], None).await?))
}

/// 폴더의 지금 내용(무시하지 않는 새 파일 포함)을 commit 객체로 남긴다. 폴더·index·브랜치는 그대로다.
async fn snapshot(dir: &Path, scratch: &Path, parent: &str) -> ApiResult<String> {
    let index = scratch.join(format!("{}.index", crate::util::new_id()));
    let result = async {
        // 기존 index의 파일 시각을 이어 써 바뀌지 않은 파일을 다시 읽지 않는다.
        let current = dir.join(line(dir, &["rev-parse", "--git-path", "index"], None).await?);
        if current.is_file() { std::fs::copy(&current, &index).map_err(|e| ApiError::internal(format!("index 복사 실패: {e}")))?; }
        ok(dir, &["add", "-A", "--", "."], Some(&index)).await?;
        // 일하면서 원래 폴더의 의존성 등을 가리키게 한 절대 경로 링크는 결과물이 아니다.
        for entry in names(&ok(dir, &["diff", "--cached", "--raw", "--no-renames", "--diff-filter=A", "-z", parent], Some(&index)).await?).chunks(2) {
            if let [meta, path] = entry && meta.starts_with(":000000 120000")
                && std::fs::read_link(dir.join(path)).is_ok_and(|target| target.is_absolute()) {
                ok(dir, &["rm", "--cached", "-q", "--", path], Some(&index)).await?;
            }
        }
        let tree = line(dir, &["write-tree"], Some(&index)).await?;
        line(dir, &["commit-tree", &tree, "-p", parent, "-m", "Grove work copy"], None).await
    }.await;
    let _ = std::fs::remove_file(&index);
    result
}

fn reference(id: &str) -> String { format!("refs/grove/work-copies/{id}") }

pub(crate) struct Created {
    pub id: String,
    pub root: PathBuf,
    pub path: PathBuf,
    pub base: String,
}

fn scratch(app: &App) -> ApiResult<PathBuf> {
    let dir = app.cfg.data_dir.join(DIR);
    crate::store::private_dir(&dir).map_err(|e| ApiError::internal(format!("작업 폴더: {e}")))?;
    crate::util::canonical(&dir).map_err(|e| ApiError::internal(format!("작업 폴더: {e}")))
}

/// 복사해서 일해도 되는 프로젝트인지. Git이 아니거나 크거나 안에 다른 저장소가 있으면 아니다.
async fn possible(root: &Path) -> ApiResult<bool> {
    let top = run(root, &["rev-parse", "--show-toplevel"], None).await?;
    if top.code != 0 || crate::util::canonical(Path::new(String::from_utf8_lossy(&top.stdout).trim())).ok() != crate::util::canonical(root).ok() { return Ok(false); }
    if run(root, &["rev-parse", "--verify", "-q", "HEAD"], None).await?.code != 0 { return Ok(false); }
    if !ok(root, &["ls-files", "-u"], None).await?.is_empty() { return Ok(false); }
    let (tracked, untracked) = (names(&ok(root, &["ls-files", "-z"], None).await?), names(&ok(root, &["ls-files", "--others", "--exclude-standard", "-z"], None).await?));
    // 이름 끝의 `/`는 안에 있는 다른 저장소다.
    if tracked.len() + untracked.len() > MAX_FILES || untracked.iter().any(|path| path.ends_with('/')) { return Ok(false); }
    let root = root.to_path_buf();
    let sizes = tokio::task::spawn_blocking(move || {
        let size = |paths: &[String]| paths.iter().filter_map(|path| std::fs::symlink_metadata(root.join(path)).ok()).map(|m| m.len()).sum::<u64>();
        (size(&tracked), size(&untracked))
    }).await.map_err(|e| ApiError::internal(e.to_string()))?;
    Ok(sizes.0 <= MAX_BYTES && sizes.1 <= MAX_UNTRACKED_BYTES)
}

/// 원래 폴더의 지금 내용으로 복사본을 만든다. 복사해서 일할 수 없는 프로젝트면 None.
pub(crate) async fn create(app: &App, project: &str, root: &Path) -> ApiResult<Option<Created>> {
    let lock = app.repo_locks.get(project);
    let _guard = lock.lock().await;
    if !possible(root).await? { return Ok(None); }
    let (id, scratch) = (crate::util::new_id(), scratch(app)?);
    let head = line(root, &["rev-parse", "HEAD"], None).await?;
    let base = snapshot(root, &scratch, &head).await?;
    if ok(root, &["ls-tree", "-r", "-z", &base], None).await?.split(|b| *b == 0).any(|entry| entry.starts_with(b"160000 ")) { return Ok(None); }
    let created = Created { path: scratch.join(&id), id, root: root.to_path_buf(), base };
    let made = async {
        let path = created.path.to_string_lossy();
        ok(root, &["update-ref", &reference(&created.id), &created.base], None).await?;
        ok(root, &["worktree", "add", "-q", "--detach", "--no-checkout", "--", &path, &head], None).await?;
        ok(&created.path, &["read-tree", "--reset", "-u", &created.base], None).await?;
        // 커밋하지 않은 변경은 복사본에서도 커밋하지 않은 변경으로 보인다.
        ok(&created.path, &["reset", "-q"], None).await
    }.await;
    if let Err(error) = made {
        delete(&created.id, &created.root, &created.path).await;
        return Err(error);
    }
    Ok(Some(created))
}

/// 만든 폴더와 Git 기록을 지운다. 지우지 못하면 false이며 다음에 다시 지운다.
pub(crate) async fn delete(id: &str, root: &Path, path: &Path) -> bool {
    if root.is_dir() {
        let _ = run(root, &["worktree", "remove", "--force", "--force", "--", &path.to_string_lossy()], None).await;
        let _ = run(root, &["update-ref", "-d", &reference(id)], None).await;
    }
    let target = path.to_path_buf();
    tokio::task::spawn_blocking(move || match std::fs::remove_dir_all(&target) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => false,
        _ => true,
    }).await.unwrap_or(false)
}

/// 복사본에서 `other`를 합친다. 겹친 파일이 있으면 그 목록을 돌려주고, keep이면 충돌 표시를 남긴다.
async fn merge(copy: &Path, mine: &str, other: &str, keep: bool) -> ApiResult<Result<String, Vec<String>>> {
    let head = line(copy, &["rev-parse", "HEAD"], None).await?;
    ok(copy, &["reset", "-q", "--hard", mine], None).await?;
    let out = run(copy, &["merge", "-q", "--no-ff", "--no-edit", other], None).await?;
    let result = if out.code == 0 {
        Ok(line(copy, &["rev-parse", "HEAD"], None).await?)
    } else {
        let files = names(&ok(copy, &["diff", "--name-only", "--diff-filter=U", "-z"], None).await?);
        if files.is_empty() {
            let _ = run(copy, &["reset", "-q", "--hard", mine], None).await;
            ok(copy, &["reset", "-q", &head], None).await?;
            return Err(fail(&out, "merge"));
        }
        Err(files)
    };
    if !keep { ok(copy, &["reset", "-q", "--hard", mine], None).await?; }
    ok(copy, &["reset", "-q", &head], None).await?;
    Ok(result)
}

enum Outcome {
    /// 합쳤거나 고친 것이 없다. 복사본의 지금 내용이 다음 공통 조상이 된다.
    Merged(String),
    Conflict(Vec<String>),
    Wait,
}

async fn integrate(app: &App, copy: &WorkCopy) -> ApiResult<Outcome> {
    let lock = app.repo_locks.get(&copy.project_id);
    let _guard = lock.lock().await;
    let scratch = scratch(app)?;
    let mine = snapshot(&copy.path, &scratch, &copy.base).await?;
    let edited = changed(&copy.path, &copy.base, &mine).await?;
    if edited.is_empty() { return Ok(Outcome::Merged(mine)); }
    let project = copy.project_id.clone();
    let root = app.db.call(move |c| crate::projects::active_root(c, &project)).await?;
    if root != copy.root { return Err(ApiError::conflict("project_changed", "프로젝트 경로가 바뀌었습니다")); }
    let _resource = app.project_resources.write_guard(app, &copy.project_id).await?;
    let project = copy.project_id.clone();
    let (exclusive, busy) = app.db.call(move |c| Ok((exclusive_running(c, &project)?, folder_busy(c, &project)?))).await?;
    if exclusive { return Ok(Outcome::Wait); }
    let theirs = snapshot(&root, &scratch, &copy.base).await?;
    let others: std::collections::HashSet<String> = changed(&root, &copy.base, &theirs).await?.into_iter().collect();
    let (from, to) = if edited.iter().any(|path| others.contains(path)) {
        // 같은 파일을 고친 일이 아직 돌면 방금 읽은 내용으로 덮어쓸 수 있으므로 끝날 때까지 기다린다.
        if busy { return Ok(Outcome::Wait); }
        match merge(&copy.path, &mine, &theirs, false).await? {
            Ok(merged) => (theirs, merged),
            Err(files) => return Ok(Outcome::Conflict(files)),
        }
    } else { (copy.base.clone(), mine.clone()) };
    let patch = scratch.join(format!("{}.patch", copy.id));
    let patch_arg = patch.to_string_lossy();
    let applied = async {
        ok(&root, &["diff", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--no-renames", &format!("--output={patch_arg}"), &from, &to], None).await?;
        if std::fs::metadata(&patch).is_ok_and(|m| m.len() == 0) { return Ok(true); }
        // 하나라도 맞지 않으면 아무 파일도 바꾸지 않는다.
        let out = run(&root, &["apply", "--binary", "--whitespace=nowarn", "--", &patch_arg], None).await?;
        if out.code != 0 { tracing::info!(reason = out.stderr, "복사본의 변경을 원래 폴더에 적용하지 못했습니다"); }
        Ok::<_, ApiError>(out.code == 0)
    }.await;
    let _ = std::fs::remove_file(&patch);
    Ok(if applied? { Outcome::Merged(mine) } else { Outcome::Conflict(edited) })
}

/// 겹친 일을 정리하기 전에 원래 폴더의 지금 내용을 복사본에 합친다. 새 공통 조상과 충돌 표시가 남은 파일을 돌려준다.
pub(crate) async fn refresh(app: &App, copy: &WorkCopy) -> ApiResult<(String, Vec<String>)> {
    let lock = app.repo_locks.get(&copy.project_id);
    let _guard = lock.lock().await;
    let scratch = scratch(app)?;
    let mine = snapshot(&copy.path, &scratch, &copy.base).await?;
    let theirs = snapshot(&copy.root, &scratch, &copy.base).await?;
    let files = merge(&copy.path, &mine, &theirs, true).await?.err().unwrap_or_default();
    ok(&copy.root, &["update-ref", &reference(&copy.id), &theirs], None).await?;
    Ok((theirs, files))
}

/// 답변이 가리키는 무시된 파일(예: `results/`)은 합치기에 들어가지 않으므로 원래 폴더에 없을 때만 옮긴다.
async fn deliver_ignored(copy: &WorkCopy, answer: String) -> ApiResult<()> {
    if answer.is_empty() { return Ok(()); }
    let files = names(&ok(&copy.path, &["ls-files", "--others", "--ignored", "--exclude-standard", "-z"], None).await?);
    let (from, to) = (copy.path.clone(), copy.root.clone());
    tokio::task::spawn_blocking(move || {
        for file in files.iter().filter(|file| answer.contains(file.as_str())) {
            let (source, target) = (from.join(file), to.join(file));
            if !std::fs::symlink_metadata(&source).is_ok_and(|m| m.is_file()) || std::fs::symlink_metadata(&target).is_ok() { continue; }
            if let Err(error) = target.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::copy(&source, &target)) {
                tracing::warn!(%error, "결과 파일을 원래 폴더로 옮기지 못했습니다");
            }
        }
    }).await.map_err(|e| ApiError::internal(e.to_string()))
}

// ---------------- 합치기와 정리 ----------------

/// 끝난 일을 합치고 다 쓴 복사본을 지운다. 기다리거나 물어봐야 하는 것은 그대로 둔다.
pub(crate) async fn settle(app: &App) -> ApiResult<()> {
    let copies: Vec<WorkCopy> = app.db.call(|c| {
        let mut st = c.prepare(&format!("SELECT {COLS} FROM work_copies w WHERE (status IN ('merging','done') OR (status='unfinished' AND files IS NULL)) \
            AND NOT EXISTS(SELECT 1 FROM turns t WHERE t.session_id=w.session_id AND t.status IN ('queued','running','awaiting_approval') AND w.status!='done') ORDER BY created_at"))?;
        Ok(st.query_map([], from_row)?.collect::<Result<_, _>>()?)
    }).await?;
    for copy in copies {
        match copy.status.as_str() {
            "done" => remove(app, &copy).await?,
            "unfinished" => {
                let files = async {
                    let mine = snapshot(&copy.path, &scratch(app)?, &copy.base).await?;
                    changed(&copy.path, &copy.base, &mine).await
                }.await.unwrap_or_default();
                let (id, now) = (copy.id.clone(), app.now());
                app.db.call(move |c| {
                    let tx = c.transaction()?;
                    tx.execute("UPDATE work_copies SET files=?2,status=?3 WHERE id=?1 AND status='unfinished' AND files IS NULL",
                        params![id, json!(files).to_string(), if files.is_empty() { "done" } else { "unfinished" }])?;
                    crate::main_chat::held_changed(&tx, &now, &id)?;
                    tx.commit()?;
                    Ok(())
                }).await?;
            }
            _ => {
                let outcome = match integrate(app, &copy).await {
                    Ok(outcome) => outcome,
                    Err(error) => {
                        tracing::warn!(code = error.code, "끝난 일을 원래 폴더에 합치지 못했습니다");
                        Outcome::Conflict(vec![])
                    }
                };
                if matches!(outcome, Outcome::Wait) { continue; }
                if matches!(outcome, Outcome::Merged(_)) {
                    let session = copy.session_id.clone();
                    let answer = app.db.call(move |c| Ok(c.query_row("SELECT COALESCE(json_extract(content,'$.text'),'') FROM message_history \
                        WHERE session_id=?1 AND role='assistant' AND rewound_at IS NULL ORDER BY seq DESC LIMIT 1", [session], |r| r.get(0)).optional()?)).await?;
                    if let Err(error) = deliver_ignored(&copy, answer.unwrap_or_default()).await { tracing::warn!(code = error.code, "결과 파일을 확인하지 못했습니다"); }
                }
                let (done, now) = (copy.clone(), app.now());
                app.db.call(move |c| {
                    let tx = c.transaction()?;
                    match outcome {
                        Outcome::Merged(mine) => {
                            // 합치는 사이 이 대화에 새 요청이 시작됐으면 복사본을 계속 쓰고 그 뒤에 다시 합친다.
                            tx.execute("UPDATE work_copies SET base=?2,status=CASE WHEN EXISTS(SELECT 1 FROM turns t WHERE t.session_id=work_copies.session_id \
                                AND t.status IN ('queued','running','awaiting_approval')) THEN 'active' ELSE 'done' END WHERE id=?1", params![done.id, mine])?;
                        }
                        Outcome::Conflict(files) => { tx.execute("UPDATE work_copies SET status='conflict',files=?2 WHERE id=?1", params![done.id, json!(files).to_string()])?; }
                        Outcome::Wait => unreachable!("기다리는 일은 위에서 넘긴다"),
                    }
                    crate::main_chat::finish_settled(&tx, &now, &done.session_id)?;
                    tx.commit()?;
                    Ok(())
                }).await?;
                let id = copy.id.clone();
                if let Ok(copy) = app.db.call(move |c| get(c, &id)).await && copy.status == "done" { remove(app, &copy).await?; }
            }
        }
        app.notify_events().await;
    }
    Ok(())
}

async fn remove(app: &App, copy: &WorkCopy) -> ApiResult<()> {
    let session = copy.session_id.clone();
    if app.db.call(move |c| crate::tasks::running_in_session(c, &session)).await? > 0 { return Ok(()); }
    let lock = app.repo_locks.get(&copy.project_id);
    let _guard = lock.lock().await;
    if delete(&copy.id, &copy.root, &copy.path).await {
        let id = copy.id.clone();
        app.db.call(move |c| { c.execute("DELETE FROM work_copies WHERE id=?1 AND status='done'", [id])?; Ok(()) }).await?;
    }
    Ok(())
}

/// 기록 없이 남은 폴더(만드는 도중 종료, 대화·프로젝트 삭제)를 시작할 때 지운다.
pub(crate) async fn sweep(app: &App) -> ApiResult<()> {
    let dir = app.cfg.data_dir.join(DIR);
    if !dir.is_dir() { return Ok(()); }
    let known: std::collections::HashSet<String> = app.db.call(|c| Ok(c.prepare("SELECT id FROM work_copies")?
        .query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?)).await?;
    for entry in std::fs::read_dir(&dir).map_err(|e| ApiError::internal(e.to_string()))?.flatten() {
        let (name, path) = (entry.file_name().to_string_lossy().into_owned(), entry.path());
        if known.contains(&name) { continue; }
        if path.is_dir() {
            // 복사본의 `.git` 파일이 원래 저장소를 가리킨다.
            let root = std::fs::read_to_string(path.join(".git")).ok()
                .and_then(|text| Some(PathBuf::from(text.trim().strip_prefix("gitdir:")?.trim()).ancestors().nth(3)?.to_path_buf())).unwrap_or_default();
            delete(&name, &root, &path).await;
        } else { let _ = std::fs::remove_file(path); }
    }
    Ok(())
}
