"""공식 원격이나 실사용 서비스에 쓰지 않는 릴리즈 경계 시험."""
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import push_release as push


class ReleasePush(unittest.TestCase):
    @unittest.skipUnless(shutil.which("cargo", path=push.build.env()["PATH"]), "Cargo가 필요합니다")
    def test_releases_reuse_dependency_and_rebuild_changed_archived_source(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, {"CARGO_BUILD_BUILD_DIR": "{workspace-root}/target"}):
            parent = Path(temp).resolve()
            dep = parent / "dep"
            (dep / "src").mkdir(parents=True)
            (dep / "Cargo.toml").write_text('[package]\nname="dep"\nversion="0.1.0"\nedition="2021"')
            (dep / "src/lib.rs").write_text('pub const VALUE: u8 = 3;')
            for attempt in (1, 2):
                with push.release_source(parent) as (source, _lock_fd):
                    (source / "src").mkdir()
                    (source / "Cargo.toml").write_text('[package]\nname="probe"\nversion="0.1.0"\nedition="2021"\n[dependencies]\ndep={path="../dep"}')
                    code = f'fn main() {{ println!("{{}}", dep::VALUE + {attempt}); }}'.encode()
                    with tempfile.TemporaryFile() as archive:
                        with tarfile.open(fileobj=archive, mode="w") as tar:
                            member = tarfile.TarInfo("src/main.rs")
                            member.size = len(code)
                            member.mtime = 100
                            tar.addfile(member, io.BytesIO(code))
                        archive.seek(0)
                        with tarfile.open(fileobj=archive) as tar:
                            tar.extractall(source, filter=push.fresh_member)
                    env = push.release_build_env(source, parent)
                    self.assertEqual(Path(env["CARGO_BUILD_BUILD_DIR"]), parent / "cargo-build")
                    out = subprocess.check_output(["cargo", "build", "--offline", "--message-format=json"],
                                                  cwd=source, env=env, text=True)
                    dep_result = next(row for row in map(json.loads, out.splitlines())
                                      if row["reason"] == "compiler-artifact" and row["target"]["name"] == "dep")
                    self.assertEqual(dep_result["fresh"], attempt == 2)
                    binary = source / "target/debug/probe"
                    self.assertEqual(subprocess.check_output([binary], text=True).strip(), str(3 + attempt))
            source = parent / "source"
            source.mkdir()
            (source / "notes").write_text("preserve")
            with self.assertRaises(ValueError), push.release_source(parent):
                pass
            self.assertTrue((source / "notes").exists())

    def test_external_release_cache_is_marked_to_be_trimmed_last(self):
        with tempfile.TemporaryDirectory() as temp:
            parent = Path(temp).resolve()
            external = parent / "managed/ab/0123456789abcd"
            source = parent / "source"
            source.mkdir()
            meta = json.dumps({"build_directory": str(external)})
            with patch.object(push.subprocess, "check_output", return_value=meta):
                env = push.release_build_env(source, parent)
            self.assertNotEqual(env.get("CARGO_BUILD_BUILD_DIR"), str(parent / "cargo-build"))
            self.assertTrue((external / ".prune-last").is_file())
            self.assertEqual((external / "CACHEDIR.TAG").read_text(), push.build.CACHE_TAG)

    def test_cached_package_requires_passing_rust_tests_for_the_archived_commit(self):
        commit = push.output("git", "rev-parse", "HEAD")
        version = push.tomllib.loads(push.output("git", "show", f"{commit}:Cargo.toml"))["package"]["version"]
        with tempfile.TemporaryDirectory() as temp:
            parent = Path(temp)
            dest = parent / commit
            dest.mkdir()
            calls = []
            fail_tests = True

            def run(*args, **kwargs):
                calls.append(args)
                if args[0] == "git":
                    self.assertEqual(args, ("git", "archive", commit))
                    # 버전 파일만 있는 최소 커밋 사본으로 준비·재시도 경계를 검사한다.
                    subprocess.run([*args, *push.VERSIONS], cwd=push.ROOT, check=True, **kwargs)
                elif args[0] == "npm":
                    self.assertIn(kwargs["cwd"], (parent / "source/web", parent / "source/relay"))
                else:
                    self.assertEqual(args, ("cargo", "nextest", "run", "--locked", "--no-fail-fast"))
                    self.assertEqual(kwargs["cwd"], parent / "source")
                    self.assertNotIn("GROVE_UPDATE_BINDINGS", kwargs["env"])
                    if fail_tests:
                        raise subprocess.CalledProcessError(101, args)

            with patch.object(push, "run", side_effect=run), patch.object(
                    push, "release_build_env", return_value={"GROVE_UPDATE_BINDINGS": "1"}), patch.object(
                    push, "rust_test_command", return_value=("cargo", "nextest", "run", "--locked", "--no-fail-fast")):
                with self.assertRaises(subprocess.CalledProcessError):
                    push.prepare_package(commit, version, parent)
                self.assertEqual(list(dest.iterdir()), [])
                fail_tests = False
                self.assertEqual(push.prepare_package(commit, version, parent), dest)
                self.assertEqual([args[0] for args in calls], ["git", "npm", "npm", "cargo"] * 2)
                calls.clear()
                self.assertEqual(push.prepare_package(commit, version, parent), dest)
                self.assertEqual(calls, [])

    def test_cloud_package_needs_a_passing_run_and_signs_with_the_installed_binary(self):
        from contextlib import redirect_stdout
        from io import StringIO
        commit = "c" * 40
        row = {"id": 7, "display_title": f"release-build {commit}", "status": "completed", "html_url": "https://example.invalid"}
        for conclusion in ("success", "failure"):
            with tempfile.TemporaryDirectory() as temp, self.subTest(conclusion=conclusion):
                parent = Path(temp)
                install = parent / "install"
                (install / "releases/old").mkdir(parents=True)
                (install / "current").write_text("old\n")
                (install / "releases/old/grove").touch()
                old = dict(row, conclusion=conclusion)
                # 실패한 실행은 재사용하지 않고 새로 요청한다. 새 실행도 실패하면 받지 않는다.
                listed = [old] if conclusion == "success" else [old, dict(old, id=8)]
                lists = iter(listed)
                calls = []

                def gh(path, *args):
                    calls.append((path, *args))
                    return json.dumps({"workflow_runs": [dict(row, display_title="release-build other"), next(lists)]}) if "/runs?" in path else ""

                with patch.object(push, "gh", side_effect=gh), patch.object(push, "run") as run, \
                        patch.object(push.time, "sleep"), patch.object(push.deploy, "INSTALL", str(install)), \
                        patch.object(push, "seal_package") as seal, redirect_stdout(StringIO()):
                    if conclusion == "success":
                        push.cloud_package(commit, "0.1.2", parent)
                        self.assertEqual(seal.call_args.args[1:], ("0.1.2", commit, parent / commit, install / "releases/old/grove"))
                        self.assertEqual([c.args[0] for c in run.call_args_list], ["git", "gh", "git"])
                    else:
                        with self.assertRaises(ValueError):
                            push.cloud_package(commit, "0.1.2", parent)
                        seal.assert_not_called()
                        self.assertEqual([c.args[0] for c in run.call_args_list], ["git"])
                self.assertEqual(sum("/dispatches" in c[0] for c in calls), int(conclusion == "failure"))
                for call in run.call_args_list:
                    self.assertFalse(any(str(a).endswith("refs/heads/main") for a in call.args))

    def test_version_step_only_changes_the_product_versions(self):
        self.assertEqual(push.next_patch("0.1.9"), "0.1.10")
        self.assertEqual(push.successors("0.1.27"), ("0.1.28", "0.2.0", "1.0.0"))
        for v in ("latest", "v0.1.0", "0.1.0-beta.1"):
            with self.assertRaises(ValueError):
                push.next_patch(v)
        old = push.tomllib.loads((push.ROOT / "Cargo.toml").read_text())["package"]["version"]
        edits = push.version_files(push.ROOT, old, push.next_patch(old))
        self.assertEqual(len(edits), 4)
        self.assertEqual(sum(a != b for a, b in zip((push.ROOT / "Cargo.lock").read_text().splitlines(),
                                                    edits[push.ROOT / "Cargo.lock"].splitlines())), 1)
        lock = json.loads(edits[push.ROOT / "web/package-lock.json"])
        self.assertEqual(lock["version"], lock["packages"][""]["version"])

    def test_normal_git_push_runs_once_and_fetch_dry_run_and_push_only_do_not(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "local"
            root.mkdir()
            def git(*args, **kwargs):
                subprocess.run(["git", *args], cwd=root, capture_output=True, check=True, **kwargs)
            git("init", "--bare", str(Path(temp) / "remote"))
            git("init", "-b", "main")
            git("config", "user.name", "Fixture")
            git("config", "user.email", "fixture@example.invalid")
            git("remote", "add", "origin", str(Path(temp) / "remote"))
            scripts = root / "scripts"
            scripts.mkdir()
            for name in ("git_release_hook.sh", "git_release_pre_push.sh"):
                shutil.copy(push.ROOT / "scripts" / name, scripts)
            (scripts / "push_release.py").write_text(
                "import os, subprocess\nfrom pathlib import Path\n"
                "def git(*args): subprocess.run(['git', *args], check=True, env={**os.environ, 'GROVE_RELEASE_PUSH_INTERNAL': '1'})\n"
                "count = Path('calls')\nversion = len(count.read_text().splitlines()) + 1 if count.exists() else 1\n"
                "git('commit', '--allow-empty', '-m', f'patch {version}')\n"
                "git('push', '--atomic', 'origin', 'HEAD:refs/heads/main', f'HEAD:refs/tags/v0.1.{version}')\n"
                "with count.open('a') as f: f.write('published\\n')\n"
            )
            git("add", "scripts")
            git("commit", "-m", "fixture")
            with patch.object(push, "ROOT", root):
                push.install_hook()
                push.install_hook()
            git("push", "--dry-run", "origin", "main")
            self.assertFalse((root / "calls").exists())
            git("push", "origin", "main")
            git("push", "origin", "main")
            git("fetch", "origin")
            git("commit", "--allow-empty", "-m", "second patch")
            git("push", "origin", "HEAD:main")
            git("commit", "--allow-empty", "-m", "next")
            git("push", "origin", "main", env={**os.environ, "GROVE_PUSH_ONLY": "1"})
            git("commit", "--allow-empty", "-m", "internal")
            git("push", "origin", "main", env={**os.environ, "GROVE_RELEASE_PUSH_INTERNAL": "1"})
            git("ls-remote", "--exit-code", "origin", "refs/tags/v0.1.2")
            self.assertEqual((root / "calls").read_text(), "published\npublished\n")

    def test_next_patch_and_retry_of_published_commit(self):
        from contextlib import redirect_stdout
        from io import StringIO
        for latest, head, source, expected in (
                ("0.1.0", "new", "0.1.0", "v0.1.1"),
                ("0.1.0", "new", "0.1.1", "v0.1.1"),
                ("0.1.1", "tagged", "0.1.1", "v0.1.1"),
                ("0.1.1", "next", "0.1.1", "v0.1.2"),
                ("0.1.27", "new", "1.0.0", "v1.0.0"),
                ("0.1.27", "new", "0.2.0", "v0.2.0"),
                ("1.0.0", "tagged", "1.0.0", "v1.0.0")):
            def output(*args):
                return {("branch", "--show-current"): "main",
                        ("remote", "get-url", "--push", "origin"): f"https://github.com/{push.REPO}.git",
                        ("rev-parse", "HEAD"): head,
                        ("show", "HEAD:Cargo.toml"): f'[package]\nversion = "{source}"',
                        ("status", "--porcelain", "--untracked-files=no"): ""}[args[1:]]
            message = StringIO()
            with self.subTest(head=head, source=source), patch.object(push, "output", side_effect=output), \
                    patch.object(push, "gh", side_effect=[json.dumps({"tag_name": "v" + latest}), '{"sha":"tagged"}']), \
                    redirect_stdout(message):
                push.publish(plan_only=True)
            self.assertIn(f" · {expected} · ", message.getvalue())

    def test_source_version_may_only_skip_to_the_next_minor_or_major(self):
        for source in ("1.0.1", "2.0.0", "0.3.0", "0.1.26"):
            def output(*args):
                return {("branch", "--show-current"): "main",
                        ("remote", "get-url", "--push", "origin"): f"https://github.com/{push.REPO}.git",
                        ("rev-parse", "HEAD"): "new",
                        ("show", "HEAD:Cargo.toml"): f'[package]\nversion = "{source}"'}[args[1:]]
            with self.subTest(source=source), patch.object(push, "output", side_effect=output), \
                    patch.object(push, "gh", side_effect=[json.dumps({"tag_name": "v0.1.27"}), '{"sha":"tagged"}']), \
                    self.assertRaises(ValueError):
                push.publish(plan_only=True)

    def test_skip_local_publishes_without_touching_local_install(self):
        from contextlib import nullcontext, redirect_stdout
        from io import StringIO
        def output(*args):
            return {("branch", "--show-current"): "main",
                    ("remote", "get-url", "--push", "origin"): f"https://github.com/{push.REPO}.git",
                    ("rev-parse", "HEAD"): "tagged",
                    ("show", "HEAD:Cargo.toml"): '[package]\nversion = "0.1.1"'}[args[1:]]
        for skip_local in (True, False):
            with tempfile.TemporaryDirectory() as temp, self.subTest(skip_local=skip_local):
                (Path(temp) / "dist/github-releases/tagged").mkdir(parents=True)
                (Path(temp) / "dist/github-releases/tagged/manifest.json").write_text("{}")
                gh = [json.dumps({"tag_name": "v0.1.1"}), '{"sha":"tagged"}', '{"sha":"tagged"}', json.dumps({"tag_name": "v0.1.1"})]
                signed = {"artifacts": {push.deploy.TARGET: {"sha256": "x", "size": 1}}}
                with patch.object(push, "ROOT", Path(temp)), patch.object(push, "output", side_effect=output), \
                        patch.object(push, "gh", side_effect=gh), patch.object(push, "run"), \
                        patch.object(push, "release_for", return_value={"draft": False}), \
                        patch.object(push, "package_verifier", return_value=nullcontext(None)), \
                        patch.object(push, "verify_package", return_value=signed), patch.object(push, "sync_assets"), \
                        patch.object(push.deploy, "deployment_caller", return_value=None) as caller, \
                        patch.object(push.deploy, "apply_package") as apply, redirect_stdout(StringIO()):
                    push.publish(skip_local=skip_local)
                self.assertEqual(apply.called, not skip_local)
                if skip_local:
                    caller.assert_not_called()

    def test_only_old_commit_packages_are_dropped_after_publishing(self):
        with tempfile.TemporaryDirectory() as temp:
            parent = Path(temp)
            packages = [parent / f"{i:040x}" for i in range(8)]
            for age, package in enumerate(packages):
                package.mkdir()
                os.utime(package, (1000 - age, 1000 - age))
            for name in ("source", "cargo-build"):
                (parent / name).mkdir()
                os.utime(parent / name, (1, 1))
            (parent / "source.lock").touch()
            (parent / ("f" * 40)).symlink_to(packages[0], target_is_directory=True)
            # 다시 반영하는 이전 릴리즈가 가장 오래됐어도 남긴다.
            self.assertEqual(push.old_packages(parent, packages[7]), packages[4:7])

    def test_cross_archive_must_be_aarch64_from_the_same_source_and_web(self):
        x64 = {"version": "0.1.1", "protocol": 1, "schema": 2, "source_hash": "s", "target": "linux-x64",
               "files": [{"path": "grove", "sha256": "a"}, {"path": "web/index.html", "sha256": "w"}]}
        aarch64 = b"\x7fELF\x02\x01" + bytes(12) + (183).to_bytes(2, "little")
        x86_64 = b"\x7fELF\x02\x01" + bytes(12) + (62).to_bytes(2, "little")
        cases = [(aarch64, {}, True), (x86_64, {}, False), (aarch64, {"source_hash": "other"}, False),
                 (aarch64, {"target": "linux-x64"}, False),
                 (aarch64, {"files": [{"path": "web/index.html", "sha256": "changed"}]}, False)]
        for binary, change, ok in cases:
            with tempfile.TemporaryDirectory() as temp, self.subTest(change=change, machine=binary[18]):
                archive = Path(temp, "grove-0.1.1-linux-arm64.tar.gz")
                inner = dict(x64, target="linux-arm64", files=[{"path": "grove", "sha256": "b"}, x64["files"][1]]) | change
                with tarfile.open(archive, "w:gz") as tar:
                    for name, data in (("manifest.json", json.dumps(inner).encode()), ("grove", binary)):
                        member = tarfile.TarInfo(f"grove-0.1.1-linux-arm64/{name}")
                        member.size = len(data)
                        tar.addfile(member, io.BytesIO(data))
                if ok:
                    push.verify_cross_archive(archive, "0.1.1", x64)
                else:
                    with self.assertRaises(ValueError):
                        push.verify_cross_archive(archive, "0.1.1", x64)

    def test_upload_retry_never_overwrites_a_different_asset(self):
        with tempfile.TemporaryDirectory() as temp:
            pkg = Path(temp)
            names = push.file_names("0.1.1")
            assets = []
            for name in names:
                (pkg / name).write_text(name)
                assets.append({"name": name, "digest": "sha256:" + push.build.sha256(pkg / name), "state": "uploaded"})
            draft = {"id": 1, "draft": True, "assets": assets[:-1]}
            with patch.object(push, "run") as run, patch.object(push, "gh", side_effect=[
                    json.dumps(dict(draft, assets=assets)), '{"tag_name":"v0.1.0"}']):
                push.sync_assets("v0.1.1", pkg, "0.1.1", draft)
                self.assertEqual([c.args[2] for c in run.call_args_list], ["upload", "edit"])
            assets[0]["digest"] = "different"
            with patch.object(push, "run") as run, self.assertRaises(ValueError):
                push.sync_assets("v0.1.1", pkg, "0.1.1", draft)
            run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
