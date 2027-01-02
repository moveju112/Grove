use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Component, Path, PathBuf};

const MAX_PREVIEW_LINES: usize = 16;
const MAX_LINE_BYTES: usize = 240;
// 수정이 많은 턴에서도 뒤쪽 수정이 파일 이름만 남지 않을 만큼 둔다.
const MAX_TURN_BYTES: usize = 96 * 1024;

#[derive(Serialize, ts_rs::TS)]
pub struct CliEditLine {
    number: u32,
    // Unified diff prefix and source text, without headers or terminal escapes.
    text: String,
}

#[derive(Serialize, ts_rs::TS)]
pub struct CliEditPreview {
    path: String,
    added: u32,
    removed: u32,
    truncated: bool,
    lines: Vec<CliEditLine>,
}

#[derive(Default)]
pub(super) struct EditPreviews {
    root: PathBuf,
    data_dir: Option<PathBuf>,
    bytes: usize,
}

impl EditPreviews {
    pub(super) fn new(context: Option<&super::CliContext>) -> Self {
        let Some(context) = context else {
            return Self::default();
        };
        Self {
            root: context.cwd.clone(),
            data_dir: context.usage_data_dir.clone(),
            bytes: 0,
        }
    }

    fn preview(&self, path: &str, deleted: bool) -> Option<CliEditPreview> {
        if self.bytes >= MAX_TURN_BYTES || !self.root.is_absolute() {
            return None;
        }
        let path = project_path(&self.root, &self.root, path)?;
        let full = self.root.join(&path);
        if self
            .data_dir
            .as_ref()
            .is_some_and(|data| full.starts_with(data))
        {
            return None;
        }
        // Match the project snapshot's file boundary, including symlinks in ancestor directories.
        // A confirmed delete can only be checked against its parent now.
        let check = if deleted { full.parent()? } else { &full };
        let root = crate::util::canonical(&self.root).ok()?;
        if crate::util::canonical(check).ok()? != root.join(check.strip_prefix(&self.root).ok()?) {
            return None;
        }
        if !deleted {
            let meta = full.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if meta.nlink() != 1 {
                    return None;
                }
            }
        }
        Some(CliEditPreview {
            path,
            added: 0,
            removed: 0,
            truncated: false,
            lines: Vec::new(),
        })
    }

    fn keep(&mut self, preview: CliEditPreview) -> Option<Value> {
        if preview.added == 0 && preview.removed == 0 {
            return None;
        }
        let preview = json!(preview);
        let size = serde_json::to_vec(&preview).ok()?.len();
        if self.bytes + size > MAX_TURN_BYTES {
            self.bytes = MAX_TURN_BYTES;
            return None;
        }
        self.bytes += size;
        Some(preview)
    }

    pub(super) fn codex_origins<'a>(&self, changes: &'a [Value]) -> Vec<&'a str> {
        changes
            .iter()
            .take(8)
            .filter(|change| {
                change["kind"]["type"] == "delete" || change["kind"]["movePath"].is_string()
            })
            .filter_map(|change| change["path"].as_str())
            .filter(|path| self.preview(path, false).is_some())
            .collect()
    }

    pub(super) fn codex(&mut self, changes: &[Value], origins: &[Value]) -> Vec<Value> {
        changes
            .iter()
            .take(8)
            .filter_map(|change| {
                let kind = change["kind"]["type"].as_str()?;
                let diff = change["diff"].as_str()?;
                let moved_to = change["kind"]["movePath"].as_str();
                let path = change["path"].as_str()?;
                let removed = kind == "delete" || moved_to.is_some();
                // The old path no longer points to a file. Check that the start event
                // saw a regular project file before displaying its deleted contents.
                if removed && !origins.iter().any(|origin| origin.as_str() == Some(path)) {
                    return None;
                }
                let mut preview = self.preview(path, removed)?;
                match kind {
                    "add" | "delete" => {
                        preview.file(diff, if kind == "add" { '+' } else { '-' })?
                    }
                    "update" => {
                        // A move also needs a visible destination within the project.
                        if let Some(to) = moved_to {
                            self.preview(to, false)?;
                        }
                        let mut hunk = diff.lines().peekable();
                        while let Some(header) = hunk.next() {
                            let Some((mut old, mut new)) = hunk_start(header) else {
                                continue;
                            };
                            while let Some(line) =
                                hunk.next_if(|line| line.starts_with([' ', '+', '-', '\\']))
                            {
                                preview.diff_line(line, &mut old, &mut new)?;
                            }
                        }
                    }
                    _ => return None,
                }
                self.keep(preview)
            })
            .collect()
    }

    pub(super) fn claude(&mut self, item: &Value, result: &Value) -> Option<Value> {
        let name = item["name"].as_str()?;
        if !matches!(name, "Edit" | "MultiEdit" | "Write") {
            return None;
        }
        let mut preview = self.preview(result["filePath"].as_str()?, false)?;
        let tool_path = item["paths"].get(0)?.as_str()?;
        if project_path(&self.root, &self.root, tool_path)? != preview.path {
            return None;
        }
        if name == "Write" && result["type"] == "create" {
            preview.file(result["content"].as_str()?, '+')?;
        } else {
            for hunk in result["structuredPatch"].as_array()? {
                let mut old = hunk["oldStart"].as_u64()?.try_into().ok()?;
                let mut new = hunk["newStart"].as_u64()?.try_into().ok()?;
                for line in hunk["lines"].as_array()? {
                    preview.diff_line(line.as_str()?, &mut old, &mut new)?;
                }
            }
        }
        self.keep(preview)
    }
}

impl CliEditPreview {
    fn file(&mut self, content: &str, sign: char) -> Option<()> {
        for (i, line) in content.lines().enumerate() {
            self.push(sign, (i + 1).try_into().ok()?, line)?;
        }
        Some(())
    }

    fn diff_line(&mut self, line: &str, old: &mut u32, new: &mut u32) -> Option<()> {
        let (sign, text) = line.split_at_checked(1)?;
        let number = match sign {
            "-" => {
                let number = *old;
                *old = old.checked_add(1)?;
                number
            }
            "+" | " " => {
                let number = *new;
                *new = new.checked_add(1)?;
                if sign == " " {
                    *old = old.checked_add(1)?;
                }
                number
            }
            "\\" if line == "\\ No newline at end of file" => return Some(()),
            _ => return None,
        };
        self.push(
            sign.as_bytes()[0] as char,
            number,
            text.strip_suffix('\r').unwrap_or(text),
        )
    }

    fn push(&mut self, sign: char, number: u32, text: &str) -> Option<()> {
        if number == 0 || text.chars().any(|c| c.is_control() && c != '\t') {
            return None;
        }
        self.added += u32::from(sign == '+');
        self.removed += u32::from(sign == '-');
        if self.lines.len() == MAX_PREVIEW_LINES {
            self.truncated = true;
        } else {
            let end = text.floor_char_boundary(MAX_LINE_BYTES.min(text.len()));
            let mut brief = String::with_capacity(end + 4);
            brief.push(sign);
            brief.push_str(&text[..end]);
            if end < text.len() {
                brief.push('…');
                self.truncated = true;
            }
            self.lines.push(CliEditLine {
                number,
                text: brief,
            });
        }
        Some(())
    }
}

fn hunk_start(line: &str) -> Option<(u32, u32)> {
    let mut parts = line.strip_prefix("@@ ")?.split_ascii_whitespace();
    let start = |range: &str, sign| {
        range
            .strip_prefix(sign)?
            .split(',')
            .next()?
            .parse::<u32>()
            .ok()
    };
    let (old, new) = (start(parts.next()?, '-')?, start(parts.next()?, '+')?);
    (parts.next()? == "@@").then_some((old, new))
}

pub(crate) fn project_path(root: &Path, cwd: &Path, path: &str) -> Option<String> {
    if path.is_empty() || path.len() > 512 || path.chars().any(char::is_control) {
        return None;
    }
    let absolute = cwd.join(Path::new(path));
    let relative = absolute.strip_prefix(root).ok()?;
    if relative.components().any(|component| match component {
        Component::Normal(name) => {
            let name = name.to_string_lossy();
            name == ".env"
                || name.starts_with(".env.")
                || matches!(&*name, ".ssh" | ".git" | ".codex" | ".claude" | ".aws")
        }
        Component::CurDir => false,
        _ => true,
    }) {
        return None;
    }
    let path = relative.to_str()?.replace(std::path::MAIN_SEPARATOR, "/");
    Some(if path.is_empty() { ".".into() } else { path })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_preview_counts_all_lines_and_bounds_utf8_excerpt_and_turn_size() {
        let root = tempfile::tempdir().unwrap();
        let source = "한".repeat(100);
        let diff = format!(
            "@@ -4,2 +7,34 @@\n  context\n-old\n+{source}\n{}",
            "+added\n".repeat(32)
        );
        std::fs::write(root.path().join("file.rs"), "updated").unwrap();
        let changes = [json!({"path":"file.rs","kind":{"type":"update"},"diff":diff})];
        let mut previews = EditPreviews {
            root: root.path().into(),
            ..Default::default()
        };
        let edit = previews.codex(&changes, &[]).pop().unwrap();
        assert_eq!(edit["added"], 33);
        assert_eq!(edit["removed"], 1);
        assert_eq!(edit["truncated"], true);
        assert_eq!(edit["lines"].as_array().unwrap().len(), MAX_PREVIEW_LINES);
        assert_eq!(edit["lines"][0], json!({"number":7,"text":"  context"}));
        assert_eq!(edit["lines"][1], json!({"number":5,"text":"-old"}));
        assert_eq!(
            edit["lines"][2],
            json!({"number":8,"text":format!("+{}…", "한".repeat(80))})
        );
        previews.bytes = MAX_TURN_BYTES - 1;
        assert!(previews.codex(&changes, &[]).is_empty());
    }

    #[test]
    fn claude_write_previews_only_confirmed_project_files() {
        let root = tempfile::tempdir().unwrap();
        let mut previews = EditPreviews {
            root: root.path().into(),
            ..Default::default()
        };
        let item = json!({"name":"Write","paths":["new.rs"]});
        let mut result = json!({"type":"create", "filePath":root.path().join("new.rs"), "content":"first\nsecond\n"});
        std::fs::write(root.path().join("new.rs"), "first\nsecond\n").unwrap();
        let edit = previews.claude(&item, &result).unwrap();
        assert_eq!(
            edit["lines"],
            json!([{"number":1,"text":"+first"},{"number":2,"text":"+second"}])
        );
        result["filePath"] = json!(".env.local");
        assert!(previews.claude(&item, &result).is_none());
        result["filePath"] = json!("../outside.rs");
        assert!(previews.claude(&item, &result).is_none());
        result["filePath"] = json!("other.rs");
        std::fs::write(root.path().join("other.rs"), "unrelated").unwrap();
        assert!(previews.claude(&item, &result).is_none());
    }

    #[test]
    fn codex_delete_requires_a_project_file_at_start() {
        let root = tempfile::tempdir().unwrap();
        let changes = [json!({"path":"deleted.rs","kind":{"type":"delete"},"diff":"deleted\n"})];
        let mut previews = EditPreviews {
            root: root.path().into(),
            ..Default::default()
        };
        let file = root.path().join("deleted.rs");
        std::fs::write(&file, "deleted\n").unwrap();
        let origins = previews
            .codex_origins(&changes)
            .into_iter()
            .map(|path| json!(path))
            .collect::<Vec<_>>();
        std::fs::remove_file(file).unwrap();
        assert!(previews.codex(&changes, &[]).is_empty());
        assert_eq!(
            previews.codex(&changes, &origins)[0]["lines"],
            json!([{"number":1,"text":"-deleted"}])
        );
    }
}
