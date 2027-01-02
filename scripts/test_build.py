"""변경 영향 규칙 시험(BUILD-042). 실행: python3 -m unittest scripts/test_build.py"""
import os
from pathlib import Path
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402


class Environment(unittest.TestCase):
    def test_explicit_shared_toolchain_and_cache_are_preserved(self):
        with patch.dict(os.environ, {"CARGO_HOME": "/shared/cargo",
                                    "RUSTUP_HOME": "/shared/rustup",
                                    "CARGO_TARGET_DIR": "/shared/target",
                                    "PATH": "/usr/bin"}, clear=True):
            result = build.env()
        self.assertEqual(result["CARGO_HOME"], "/shared/cargo")
        self.assertEqual(result["RUSTUP_HOME"], "/shared/rustup")
        self.assertEqual(result["CARGO_TARGET_DIR"], "/shared/target")
        self.assertEqual(result["PATH"].split(os.pathsep)[0], "/shared/cargo/bin")

    def test_unconfigured_checkout_uses_repository_toolchain(self):
        with patch.dict(os.environ, {"PATH": "/usr/bin"}, clear=True):
            result = build.env()
        self.assertEqual(result["CARGO_HOME"], os.path.join(build.DEV, "cargo"))
        self.assertEqual(result["RUSTUP_HOME"], os.path.join(build.DEV, "rustup"))

    def test_host_wide_job_limit_does_not_slow_grove_builds(self):
        with patch.dict(os.environ, {"CARGO_BUILD_JOBS": "2"}), patch.object(build, "default_jobs", return_value=8):
            self.assertEqual(build.env()["CARGO_BUILD_JOBS"], "8")

    def test_release_binary_uses_cargo_reported_shared_target(self):
        metadata = json.dumps({"target_directory": "/shared/cargo-target"})
        with patch.object(build, "run"), patch.object(build, "out", return_value=metadata):
            binary = build.build_server("linux-x64", 2)
        self.assertEqual(binary, "/shared/cargo-target/x86_64-unknown-linux-gnu/release/grove")

    def test_concurrent_target_uses_fixed_paths_inside_the_shared_cache(self):
        metadata = json.dumps({"target_directory": "/release/target", "build_directory": "/cache/release"})
        with patch.object(build, "run") as run, patch.object(build, "out", return_value=metadata):
            binary = build.build_server("linux-arm64", 2, isolated=True)
        self.assertEqual(binary, "/release/target/parallel-linux-arm64/aarch64-unknown-linux-gnu/release/grove")
        extra = run.call_args.kwargs["extra_env"]
        self.assertEqual(extra["CARGO_TARGET_DIR"], "/release/target/parallel-linux-arm64")
        self.assertEqual(extra["CARGO_BUILD_BUILD_DIR"], "/cache/release/parallel-linux-arm64")

    def test_targets_build_concurrently_only_with_enough_memory(self):
        with patch.object(build, "memory_gb", return_value=30):
            self.assertTrue(build.concurrent_release_builds(2))
            self.assertFalse(build.concurrent_release_builds(1))
        with patch.object(build, "memory_gb", return_value=8):
            self.assertFalse(build.concurrent_release_builds(2))


class Plan(unittest.TestCase):
    def scope(self, *files):
        return build.plan_for(list(files))

    def test_docs_only_builds_nothing(self):
        p = self.scope("TODO.md", "migration/RULEBOOK.md", "README.md")
        self.assertEqual(p["scope"], "none")
        self.assertEqual(p["builds"], [])

    def test_ui_only_does_not_rebuild_server(self):
        p = self.scope("web/app/components/SessionView.tsx", "web/app/app.css")
        self.assertEqual(p["builds"], ["web"])
        self.assertNotIn("rust", p["tests"])

    def test_server_only_does_not_rebuild_web_but_runs_e2e(self):
        p = self.scope("src/runner.rs")
        self.assertEqual(p["builds"], ["server"])
        self.assertIn("e2e", p["tests"])
        self.assertIn("ts_bindings", p["tests"], "서버 타입 변경이 생성 타입과 어긋나는지 확인")

    def test_protocol_change_builds_both(self):
        for f in ("web/app/api/generated.ts", "src/lib.rs"):
            p = self.scope(f)
            self.assertEqual(p["scope"], "protocol", f)
            self.assertEqual(set(p["builds"]), {"server", "web"})

    def test_lockfiles_and_toolchain_mean_everything(self):
        for f in ("Cargo.lock", "web/package-lock.json", "rust-toolchain.toml", "scripts/build.py"):
            self.assertEqual(self.scope(f)["scope"], "all", f)

    def test_unknown_paths_widen_to_all(self):
        self.assertEqual(self.scope("weird/thing.bin")["scope"], "all")

    def test_server_plus_web_is_full(self):
        self.assertEqual(set(self.scope("src/x.rs", "web/app/y.tsx")["builds"]), {"server", "web"})


class Scan(unittest.TestCase):
    def test_detects_personal_paths_secrets_and_dev_files(self):
        import tempfile

        d = tempfile.mkdtemp()
        Path(d, "ok.txt").write_text("hello")
        Path(d, "leak.js").write_text(f"x='{build.ROOT}/src'")
        Path(d, "key.txt").write_text("-----BEGIN PRIVATE KEY-----")
        Path(d, "app.js.map").write_text("{}")
        # 형식 정의(접두어·파일 이름)는 비밀이 아니다
        Path(d, "login.js").write_text("if(t.startsWith('grv_'))x(); see owner-token file")
        Path(d, "tok.txt").write_text("grv_01a1aaaf-f2b4-7207.abcdefghijklmnopqrstuvwxyz012345")
        bad = "\n".join(build.scan(d))
        self.assertNotIn("login.js", bad)
        self.assertIn("tok.txt: 비밀정보", bad)
        self.assertIn("leak.js: 개인 경로", bad)
        self.assertIn("key.txt: 비밀정보", bad)
        self.assertIn("app.js.map: 개발 파일", bad)
        self.assertFalse(any(line.startswith("ok.txt") for line in bad.splitlines()), bad)


class Verification(unittest.TestCase):
    def execute(self, *args, fail=None):
        calls = []

        def run(step, cmd, **kwargs):
            calls.append((step, cmd, kwargs))
            if step == fail:
                raise SystemExit(23)
            return 0

        metadata = '{"target_directory": "/tmp/grove-custom-target"}'
        with patch.dict(os.environ), patch.object(build, "run", side_effect=run), patch.object(build, "out", return_value=metadata) as out, \
                patch.object(build, "e2e_workers", return_value=1), redirect_stdout(StringIO()) as output:
            try:
                build.main(["test", *args])
            except SystemExit as e:
                return calls, e.code, output.getvalue()
            if "--dry-run" in args:
                out.assert_not_called()
        return calls, 0, output.getvalue()

    def test_scope_is_required_before_running_anything(self):
        calls, code, _ = self.execute()
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])

    def test_rust_selection_does_not_run_unrelated_checks(self):
        calls, code, _ = self.execute("--rust", "storage", "worktrees")
        self.assertEqual(code, 0)
        self.assertEqual([cmd for _, cmd, _ in calls], [
            ["cargo", "nextest", "run", "--test", "integration", "-E", "(binary(integration) & test(/^(storage|worktrees)::/))"],
        ])

    def test_standalone_and_integration_targets_are_selected_together(self):
        calls, code, _ = self.execute("--rust", "deps", "pairing", "--lib", "--filter", "restart")
        self.assertEqual(code, 0)
        self.assertEqual(calls[0][1], [
            "cargo", "nextest", "run", "--lib", "--test", "deps", "--test", "integration",
            "-E", "kind(lib) | binary(deps) | (binary(integration) & test(/^(pairing)::/))", "restart"])

    def test_unknown_rust_target_is_rejected_before_running(self):
        calls, code, _ = self.execute("--rust", "no_such_target")
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])

    def test_library_filter_is_passed_to_cargo(self):
        calls, code, _ = self.execute("--lib", "--filter", "config::tests")
        self.assertEqual(code, 0)
        self.assertEqual(calls[0][1], ["cargo", "nextest", "run", "--lib", "-E", "kind(lib)", "config::tests"])

    def test_filter_without_rust_scope_is_rejected(self):
        calls, code, _ = self.execute("--filter", "config")
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])

    def test_web_selection_does_not_compile_rust(self):
        calls, code, _ = self.execute("--vitest", "app/state/capabilities.test.ts", "--typecheck")
        self.assertEqual(code, 0)
        self.assertEqual([cmd for _, cmd, _ in calls], [
            ["npm", "run", "typecheck"],
            ["npx", "vitest", "run", "app/state/capabilities.test.ts"],
        ])

    def test_e2e_builds_debug_and_uses_that_exact_binary(self):
        calls, code, _ = self.execute("--e2e", "e2e/worktrees.spec.ts")
        self.assertEqual(code, 0)
        self.assertEqual([cmd for _, cmd, _ in calls], [
            ["cargo", "build", "--bin", "grove"],
            ["npm", "run", "build"],
            ["npx", "playwright", "test", "e2e/worktrees.spec.ts"],
        ])
        expected = os.path.join("/tmp/grove-custom-target", "debug", "grove.exe" if os.name == "nt" else "grove")
        self.assertEqual(calls[-1][2]["extra_env"]["GROVE_BIN"], expected)
        self.assertEqual(calls[-1][2]["extra_env"]["GROVE_E2E_FAST"], "1")
        self.assertNotIn("--release", [arg for _, cmd, _ in calls for arg in cmd])

    def test_selected_regression_keeps_original_policy(self):
        with patch.dict(os.environ, {"GROVE_E2E_FAST": "1"}):
            calls, code, _ = self.execute("--e2e", "e2e/scroll.spec.ts", "--e2e-regression")
        self.assertEqual(code, 0)
        self.assertEqual(calls[-1][1], ["npx", "playwright", "test", "e2e/scroll.spec.ts"])
        self.assertEqual(calls[-1][2]["extra_env"]["GROVE_E2E_FAST"], "0")

    def test_relay_selection_builds_once_and_uses_isolated_browser_tmp(self):
        calls, code, _ = self.execute("--e2e", "e2e/encrypted.spec.ts", "--relay-e2e", "mobile-relay.spec.ts")
        self.assertEqual(code, 0)
        self.assertEqual([name for name, _, _ in calls].count("server debug build"), 1)
        self.assertEqual([name for name, _, _ in calls].count("web build"), 1)
        self.assertEqual(calls[-1][1], ["npx", "playwright", "test", "-c", "playwright.relay.config.ts", "mobile-relay.spec.ts"])
        self.assertTrue(calls[-1][2]["extra_env"]["TMPDIR"].startswith("/tmp/gpr-"))

    def test_relay_without_file_runs_all_relay_scenarios_but_not_full(self):
        calls, code, _ = self.execute("--relay-e2e")
        self.assertEqual(code, 0)
        self.assertEqual(calls[-1][1], ["npx", "playwright", "test", "-c", "playwright.relay.config.ts"])
        calls, code, _ = self.execute("--full", "--relay-e2e")
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])

    def test_regression_mode_requires_selected_e2e(self):
        for args in [[], ["--typecheck"], ["--full"]]:
            with self.subTest(args=args):
                calls, code, _ = self.execute(*args, "--e2e-regression")
                self.assertEqual(code, 2)
                self.assertEqual(calls, [])

    def test_repeat_requires_selected_e2e_and_disables_retries(self):
        for args in [["--typecheck", "--e2e-repeat", "5"], ["--e2e", "e2e/scroll.spec.ts", "--e2e-repeat", "1"]]:
            with self.subTest(args=args):
                calls, code, _ = self.execute(*args)
                self.assertEqual((calls, code), ([], 2))
        calls, code, _ = self.execute("--e2e", "e2e/scroll.spec.ts", "--e2e-repeat", "5")
        self.assertEqual(code, 0)
        self.assertEqual(calls[-1][1], ["npx", "playwright", "test", "e2e/scroll.spec.ts", "--repeat-each", "5", "--retries", "0"])

    def test_full_is_explicit_and_covers_all_suites(self):
        calls, code, _ = self.execute("--full")
        self.assertEqual(code, 0)
        self.assertEqual(calls[0][1], ["cargo", "nextest", "run", "--no-fail-fast"])
        self.assertIn(["npx", "vitest", "run"], [cmd for _, cmd, _ in calls])
        self.assertEqual(calls[-1][1], ["npx", "playwright", "test"])
        self.assertEqual(calls[-1][2]["extra_env"]["GROVE_E2E_FAST"], "0")

    def test_full_cannot_be_misreported_with_a_filter(self):
        calls, code, _ = self.execute("--full", "--lib", "--filter", "config")
        self.assertEqual(code, 2)
        self.assertEqual(calls, [])

    def test_failure_preserves_exit_code_and_reports_unrun_checks(self):
        calls, code, output = self.execute("--full", fail="rust tests")
        self.assertEqual(code, 23)
        self.assertEqual(len(calls), 1)
        self.assertIn("미실행", output)
        self.assertIn("e2e", output)

    def test_failed_debug_build_never_launches_e2e(self):
        calls, code, output = self.execute("--e2e", "e2e/worktrees.spec.ts", fail="server debug build")
        self.assertEqual(code, 23)
        self.assertEqual(len(calls), 1)
        self.assertIn("미실행", output)

    def test_dry_run_has_no_build_or_test_side_effects(self):
        calls, code, output = self.execute("--rust", "api", "--dry-run")
        self.assertEqual(code, 0)
        self.assertEqual(calls, [])
        self.assertIn("cargo nextest run --test integration -E '(binary(integration) & test(/^(api)::/))'", output)

    def test_e2e_dry_run_displays_policy_without_running(self):
        for args, mode in [
            (["--e2e", "e2e/scroll.spec.ts"], "1"),
            (["--e2e", "e2e/scroll.spec.ts", "--e2e-regression"], "0"),
            (["--full"], "0"),
        ]:
            with self.subTest(args=args):
                calls, code, output = self.execute(*args, "--dry-run")
                self.assertEqual(code, 0)
                self.assertEqual(calls, [])
                self.assertIn(f"e2e: GROVE_E2E_FAST={mode} npx playwright test", output)

    def test_real_child_failure_keeps_its_exit_status(self):
        with redirect_stdout(StringIO()), self.assertRaises(SystemExit) as raised:
            build.run("intentional failure", [sys.executable, "-c", "raise SystemExit(23)"])
        self.assertEqual(raised.exception.code, 23)
        self.assertEqual(build.LOG[-1]["exit"], 23)


class ParallelE2e(unittest.TestCase):
    """실제 서버·브라우저 대신 파일 이름대로 통과·실패하는 대역으로 실행 순서와 판정을 확인한다."""

    STUB = (
        "import os, re, sys\n"
        "log, target = sys.argv[1], sys.argv[5]\n"
        "seen = open(log).read().splitlines() if os.path.exists(log) else []\n"
        "open(log, 'a').write(' '.join(sys.argv[5:-2]) + '\\n')\n"
        "bad = 'broken' in target or ('loaded' in target and not any('loaded' in line for line in seen))\n"
        "print('  1 failed' if bad else '  1 passed (1.0s)')\n"
        "raise SystemExit(int(bad))\n"
    )

    def execute(self, files, *, workers=2, fast="0", repeat=None):
        args = build.argparse.Namespace(e2e_repeat=repeat)
        with tempfile.TemporaryDirectory(prefix="grove-par-") as tmp:
            log = os.path.join(tmp, "log")
            with patch.object(build, "e2e_workers", return_value=workers), patch.object(build, "e2e_files", return_value=files), \
                    patch.object(build, "e2e_isolated", side_effect=lambda cmd: [sys.executable, "-c", self.STUB, log, *cmd]), \
                    redirect_stdout(StringIO()) as output, patch("sys.stderr", new_callable=StringIO):
                try:
                    build.run_e2e(args, ["npx", "playwright", "test"], tmp, {"GROVE_E2E_FAST": fast})
                    code = 0
                except SystemExit as e:
                    code = e.code
            return code, output.getvalue(), Path(log).read_text().splitlines()

    def test_every_file_runs_once_when_all_pass(self):
        code, _, ran = self.execute(["a.spec.ts", "b.spec.ts", "c.spec.ts"])
        self.assertEqual(code, 0)
        self.assertEqual(sorted(ran), [r"(^|/)a\.spec\.ts$", r"(^|/)b\.spec\.ts$", r"(^|/)c\.spec\.ts$"])

    def test_load_sensitive_failure_is_rerun_alone_and_named(self):
        code, output, ran = self.execute(["loaded.spec.ts", "b.spec.ts"])
        self.assertEqual(code, 0)
        self.assertEqual(len(ran), 3)
        self.assertIn("단독 재실행에서 통과(부하에 민감한 시험): loaded.spec.ts", output)

    def test_confirmed_failure_fails_the_step_after_the_other_files(self):
        code, _, ran = self.execute(["broken.spec.ts", "b.spec.ts", "c.spec.ts"])
        self.assertEqual(code, 1)
        self.assertEqual(len(ran), 4)

    def test_common_failure_is_not_rerun_file_by_file(self):
        files = [f"broken{i}.spec.ts" for i in range(build.E2E_RECHECK_FILES + 1)]
        code, _, ran = self.execute(files)
        self.assertEqual(code, 1)
        self.assertEqual(len(ran), len(files))

    def test_fast_mode_stops_after_a_confirmed_failure_but_resumes_after_a_recovered_one(self):
        rest = [f"z{i}.spec.ts" for i in range(30)]
        code, _, ran = self.execute(["broken.spec.ts", *rest], fast="1")
        self.assertEqual(code, 1)
        self.assertLess(len(ran), len(rest))
        code, _, ran = self.execute(["loaded.spec.ts", *rest], fast="1")
        self.assertEqual(code, 0)
        self.assertEqual(len(ran), len(rest) + 2)

    def test_repeats_are_split_and_a_failure_is_never_hidden(self):
        code, _, ran = self.execute(["a.spec.ts"], repeat=5)
        self.assertEqual(code, 0)
        self.assertEqual(sorted(line.split()[2] for line in ran), ["2", "3"])
        code, _, ran = self.execute(["loaded.spec.ts"], repeat=5)
        self.assertEqual(code, 1)
        self.assertEqual(len(ran), 2)


class PlaywrightPolicy(unittest.TestCase):
    def test_loaded_config_applies_fast_mode_only_when_explicit(self):
        # --list로 실제 설정을 읽되 서버·브라우저·실모델은 실행하지 않는다.
        web = os.path.join(build.ROOT, "web")
        with tempfile.TemporaryDirectory(prefix="grove-policy-") as tmp:
            config = os.path.join(tmp, "playwright.config.ts")
            with open(config, "w") as f:
                f.write(
                    f"import original from {json.dumps(os.path.join(web, 'playwright.config.ts'))};\n"
                    "console.log('GROVE_POLICY=' + JSON.stringify({"
                    "timeout: original.timeout, expect: original.expect?.timeout,"
                    "maxFailures: original.maxFailures, retries: original.retries}));\n"
                    f"export default {{ ...original, testDir: {json.dumps(os.path.join(web, 'e2e'))},"
                    "globalSetup: undefined, globalTeardown: undefined };\n"
                )
            for mode, expected in [
                ("1", {"timeout": 20_000, "expect": 3_000, "maxFailures": 1, "retries": 0}),
                ("0", {"timeout": 60_000}),
                (None, {"timeout": 60_000}),
            ]:
                with self.subTest(mode=mode):
                    e = dict(os.environ)
                    e.pop("GROVE_E2E_FAST", None)
                    if mode is not None:
                        e["GROVE_E2E_FAST"] = mode
                    result = subprocess.run(
                        ["node", os.path.join(web, "node_modules", "@playwright", "test", "cli.js"),
                         "test", "--config", config, "--list", "scroll.spec.ts"],
                        cwd=web, env=e, capture_output=True, text=True, timeout=20,
                    )
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    policy = next(line.removeprefix("GROVE_POLICY=") for line in result.stdout.splitlines()
                                  if line.startswith("GROVE_POLICY="))
                    self.assertEqual(json.loads(policy), expected)


if __name__ == "__main__":
    unittest.main()
