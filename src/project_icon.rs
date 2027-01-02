//! 프로젝트를 추가할 때 폴더 안의 앱 아이콘을 찾는다(PROJECT-002).
//!
//! - 정해진 파일 이름(PNG·WebP)만 후보로 삼고, 큰 앱 아이콘을 작은 favicon보다 먼저 쓴다.
//! - 의존성·빌드 결과·시험·숨김 폴더, 심볼릭 링크 폴더, 안에 든 다른 저장소(화면 폴더는 예외)는 보지 않는다.
//! - 못 찾거나 읽지 못하면 글자 아이콘을 쓰며 프로젝트 등록을 막지 않는다.

use crate::project_fs::ProjectFs;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};

/// 저장할 아이콘(정규화한 PNG, sha256).
pub(crate) type Photo = (Vec<u8>, String);

/// 앞에 있을수록 먼저 쓴다.
const NAMES: &[&str] = &[
    "icon-512", "icon-512x512", "icon512", "android-chrome-512x512", "appicon", "app-icon", "app_icon", "icon-256", "icon-256x256",
    "icon-192", "icon-192x192", "icon192", "android-chrome-192x192", "apple-touch-icon", "apple-icon", "icon-180", "ic_launcher",
    "icon", "favicon-96x96", "favicon", "favicon-32x32",
];
const SKIP_DIRS: &[&str] = &[
    "node_modules", "bower_components", "vendor", "target", "dist", "build", "out", "coverage", "venv", "__pycache__", "site-packages", "pods",
    "test", "tests", "e2e", "fixtures", "examples", "docs",
];
/// 화면·서버를 따로 저장소로 둔 프로젝트에서 화면 쪽 폴더 이름. 다른 저장소라도 이 프로젝트의 일부로 본다.
const PART_DIRS: &[&str] = &["frontend", "web", "client", "app"];
/// Android의 `app/src/main/res/mipmap-*`까지.
const MAX_DEPTH: usize = 5;
/// 아주 큰 폴더에서도 등록이 늦어지지 않게 살펴볼 항목 수를 제한한다. 얕은 폴더부터 본다.
const MAX_ENTRIES: usize = 10_000;
const MAX_TRIES: usize = 8;

pub(crate) async fn detect(root: &str) -> Option<Photo> {
    let root = PathBuf::from(root);
    tokio::task::spawn_blocking(move || find(&root)).await.ok().flatten()
}

fn find(root: &Path) -> Option<Photo> {
    let fs = ProjectFs::open(root).ok()?;
    candidates(&fs).into_iter().take(MAX_TRIES).find_map(|rel| {
        let bytes = fs.read(&fs.root().join(rel), crate::icon_image::MAX_BYTES as u64).ok()?;
        let (png, _, width, height) = crate::icon_image::normalize(&bytes).ok()?;
        // 가로로 긴 로고나 여러 아이콘을 모은 그림은 작은 정사각형에 맞지 않는다.
        if width != height { return None; }
        let sha = crate::util::sha256_hex(&png);
        Some((png, sha))
    })
}

fn candidates(fs: &ProjectFs) -> Vec<PathBuf> {
    let mut found = vec![];
    let mut seen = 0;
    let mut queue = VecDeque::from([(PathBuf::new(), 0)]);
    while let Some((dir, depth)) = queue.pop_front() {
        let Ok(entries) = fs.dir.read_dir(if depth == 0 { Path::new(".") } else { &dir }) else { continue };
        let entries: Vec<_> = entries.flatten().take(MAX_ENTRIES - seen).collect();
        seen += entries.len();
        // 안에 든 다른 저장소의 아이콘은 이 프로젝트의 것이 아니다.
        let part = depth == 1 && dir.to_str().is_some_and(|name| PART_DIRS.contains(&name));
        if depth > 0 && !part && entries.iter().any(|entry| entry.file_name() == ".git") { continue; }
        let mut dirs = vec![];
        for entry in entries {
            let Ok(kind) = entry.file_type() else { continue };
            let name = entry.file_name();
            let lower = name.to_string_lossy().to_ascii_lowercase();
            if kind.is_dir() {
                if depth < MAX_DEPTH && !lower.starts_with('.') && !SKIP_DIRS.contains(&lower.as_str()) { dirs.push(dir.join(name)); }
            } else if let Some(rank) = rank(&lower) {
                found.push((rank, depth, dir.join(name)));
            }
        }
        if seen >= MAX_ENTRIES { break; }
        dirs.sort();
        queue.extend(dirs.into_iter().map(|dir| (dir, depth + 1)));
    }
    found.sort();
    found.into_iter().map(|(_, _, path)| path).collect()
}

fn rank(file_name: &str) -> Option<usize> {
    let stem = file_name.strip_suffix(".png").or_else(|| file_name.strip_suffix(".webp"))?;
    NAMES.iter().position(|name| *name == stem)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(root: &Path, rel: &str, width: u32, height: u32) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        image::RgbaImage::from_pixel(width, height, image::Rgba([10, 20, 30, 0])).save(path).unwrap();
    }

    fn size(photo: Option<Photo>) -> Option<u32> {
        photo.map(|(png, _)| image::load_from_memory(&png).unwrap().width())
    }

    #[test]
    fn prefers_app_icons_and_falls_back_past_unusable_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(find(root).is_none(), "아이콘이 없으면 글자 아이콘");
        png(root, "logo.png", 40, 40);
        assert!(find(root).is_none(), "정해진 이름만 쓴다");
        png(root, "favicon.png", 32, 32);
        assert_eq!(size(find(root)), Some(32));
        png(root, "web/static/img/apple-touch-icon.png", 180, 180);
        assert_eq!(size(find(root)), Some(180), "깊이보다 아이콘 종류가 먼저다");
        png(root, "web/public/icon-512.png", 200, 100);
        std::fs::write(root.join("appicon.png"), b"broken").unwrap();
        assert_eq!(size(find(root)), Some(180), "정사각형이 아니거나 깨진 파일은 건너뛴다");
        png(root, "client/public/icon-192.png", 192, 192);
        let (bytes, _) = find(root).unwrap();
        let icon = image::load_from_memory(&bytes).unwrap().to_rgba8();
        assert_eq!((icon.width(), icon.get_pixel(0, 0)[3]), (192, 0), "투명 배경을 유지한다");
    }

    #[test]
    fn ignores_dependencies_builds_nested_repositories_and_links_outside() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        for rel in ["node_modules/a/icon.png", "web/dist/icon-512.png", ".cache/icon.png", "tests/icon.png", "a/b/c/d/e/f/icon.png", "other/icon.png"] {
            png(&root, rel, 64, 64);
        }
        std::fs::create_dir(root.join("other/.git")).unwrap();
        png(dir.path(), "outside/icon.png", 64, 64);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.path().join("outside"), root.join("linked")).unwrap();
            std::os::unix::fs::symlink(dir.path().join("outside/icon.png"), root.join("icon.png")).unwrap();
        }
        assert!(find(&root).is_none());
        png(&root, "app/src/main/res/mipmap-xxxhdpi/ic_launcher.png", 96, 96);
        assert_eq!(size(find(&root)), Some(96));
        png(&root, "frontend/public/icon-192.png", 192, 192);
        std::fs::create_dir(root.join("frontend/.git")).unwrap();
        assert_eq!(size(find(&root)), Some(192), "따로 둔 화면 저장소는 프로젝트의 일부다");
    }
}
