#!/usr/bin/env python3
"""설치·업데이트 전체 흐름 시험(UPDATE). 일회용 설치 디렉터리·데이터만 쓴다.

소스를 임시 폴더에 복사해 버전·schema가 다른 실제 바이너리를 만든다.
  A = 현재 소스(0.1.0), B = 0.1.1 + migration 1개, C = 0.1.2 + migration 2개 + 웹 누락(readiness 실패 유도)
실행: python3 scripts/test_update.py [--systemd] [--deb]
"""
import hashlib
import json
import os
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import tomllib
import urllib.request
from pathlib import Path

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build  # noqa: E402

ENV = build.env()
os.umask(0o077)
TMP = tempfile.mkdtemp(prefix="gupd-", dir="/tmp")
# 빌드 산출물은 실행마다 새로 만들지 않고 이 checkout의 중간 캐시 아래에서 재사용한다(실행당 수 GB가 /tmp에 쌓이지 않게).
# 임시 소스 경로가 달라 실행마다 grove 결과가 새로 쌓인다. 저장소 target/에 두면 호스트의 캐시 정리가 닿지 않는다.
TARGET = os.path.join(json.loads(subprocess.check_output(
    ["cargo", "metadata", "--offline", "--no-deps", "--format-version", "1"], cwd=ROOT, env=ENV))["build_directory"], "update-test")
FAILS = []


def sh(cmd, check=True, **kw):
    r = subprocess.run(cmd, env=ENV, capture_output=True, text=True, **kw)
    if check and r.returncode != 0:
        raise SystemExit(f"실패: {' '.join(map(str, cmd))}\n{r.stdout}\n{r.stderr}")
    return r


def ok(cond, what):
    print(("  ✓ " if cond else "  ✗ ") + what, flush=True)
    if not cond:
        FAILS.append(what)


def variant(name, version, migrations, legacy_log=False):
    """소스 복사본을 버전·migration만 바꿔 debug 빌드한다(의존성은 공용 target에서 재사용)."""
    src = os.path.join(TMP, f"src-{name}")
    os.makedirs(src)
    for p in ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", "src", "assets"]:
        a = os.path.join(ROOT, p)
        (shutil.copytree if os.path.isdir(a) else shutil.copy2)(a, os.path.join(src, p))
    ct = Path(src, "Cargo.toml")
    manifest = ct.read_text()
    current = tomllib.loads(manifest)["package"]["version"]
    ct.write_text(manifest.replace(f'version = "{current}"', f'version = "{version}"', 1))
    st = Path(src, "src", "store.rs")
    s = st.read_text()
    # MIGRATIONS 배열의 끝(마지막 원문 문자열 뒤의 "];"). 마지막 migration 내용에 의존하지 않는다.
    marker = '    "#,\n];'
    assert s.count(marker) == 1, "migration 끝 표식을 찾지 못했습니다"
    extra = "".join(f'    r#"CREATE TABLE {m} (x INTEGER);"#,\n' for m in migrations)
    st.write_text(s.replace(marker, marker[:-3] + extra + "];"))
    if legacy_log:
        # 이전 release 흉내: 기능 목록(CAPABILITIES)에서 로그 회전 표식을 빼고 --log-file을 거부한다.
        # 두 치환 중 하나라도 맞지 않으면 픽스처가 깨진 것이므로 바로 멈춘다.
        lib = Path(src, "src", "lib.rs")
        caps = lib.read_text()
        assert caps.count('    "file_log_rotation_v1",\n') == 1, "CAPABILITIES의 file_log_rotation_v1 줄을 찾지 못했습니다"
        lib.write_text(caps.replace('    "file_log_rotation_v1",\n', ''))
        cli = Path(src, "src", "cli.rs")
        text = cli.read_text()
        arg = '"--log-file" => o.log_file = Some(PathBuf::from(val(&mut it, a)?)),'
        assert text.count(arg) == 1, "--log-file 인수 처리를 찾지 못했습니다"
        cli.write_text(text.replace(arg, '"--log-file" => return Err("legacy fixture: unsupported --log-file".into()),'))
    # 고정한 공용 target의 기존 의존성 cache를 쓴다. 임시 소스 경로 hash마다 새로 컴파일하지 않는다.
    sh(["cargo", "--config", f'build.build-dir="{TARGET}"', "build", "--offline", "--bin", "grove"], cwd=src)
    return os.path.join(TARGET, "debug", "grove")


def package(binary, out, web=True):
    v = json.loads(sh([binary, "version", "--json"]).stdout)
    top = os.path.join(TMP, "stage", f"grove-{v['version']}-{build.TARGETS['linux-x64'][0]}")
    shutil.rmtree(os.path.dirname(top), ignore_errors=True)
    os.makedirs(top)
    shutil.copy2(binary, os.path.join(top, "grove"))
    if "--deb" in sys.argv:
        licenses = Path(top, "licenses")
        licenses.mkdir()
        shutil.copyfile(Path(ROOT, "THIRD_PARTY_NOTICES.txt"), licenses / "THIRD_PARTY_NOTICES.txt")
    if web:
        shutil.copytree(os.path.join(TMP, "web-client"), os.path.join(top, "web"))
    files = []
    for base, _, fs in os.walk(top):
        for f in fs:
            p = os.path.join(base, f)
            files.append({"path": os.path.relpath(p, top), "size": os.path.getsize(p), "sha256": build.sha256(p)})
    build.dump_json(Path(top, "manifest.json"), {
        "product": "grove", "version": v["version"], "protocol": v["protocol"],
        "schema": v["schema"], "target": "linux-x64", "files": files,
    })
    build.write_tarball(out, top)
    return v


def release(v, archive, key, out, extra=None, tamper=False):
    rel = {"product": "grove", "channel": "stable", "version": v["version"], "protocol": v["protocol"], "schema": v["schema"],
           "issued_at": "2026-11-05T00:00:00Z", "artifacts": {"linux-x64": {"url": archive, "sha256": build.sha256(archive), "size": os.path.getsize(archive)}}}
    rel.update(extra or {})
    unsigned = out + ".unsigned.json"
    build.dump_json(unsigned, rel)
    sh([A, "release", "sign", "--key", key, unsigned, out])
    if tamper:
        m = build.load_json(out)
        m["signed"]["artifacts"]["linux-x64"]["url"] = "/tmp/evil.tar.gz"
        build.dump_json(out, m)
    return out


def free_port():
    with socket.socket() as so:
        so.bind(("127.0.0.1", 0))
        return so.getsockname()[1]


def api(method, path, body=None):
    tok = Path(DATA, "owner-token").read_text().strip()
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/v1{path}", method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"authorization": f"Bearer {tok}", "content-type": "application/json", "idempotency-key": str(time.time_ns())})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read() or b"null")


def health():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/v1/health", timeout=2) as response:
            return json.load(response)
    except Exception:
        return None


def upd(*args):
    r = subprocess.run([A, *args, "--install", INST], env=ENV, capture_output=True, text=True)
    try:
        body = json.loads(r.stdout) if r.stdout.strip() else None
    except json.JSONDecodeError:
        body = r.stdout
    return r.returncode, body, r.stderr


try:
    # 각 버전이 같은 웹 산출물을 사용한다. 다른 빌드의 중간 결과를 정상 패키지로 만들지 않는다.
    client = Path(TMP, "web-client")
    shutil.copytree(Path(ROOT, "web/build/client"), client)
    if not (client / "index.html").is_file():
        raise AssertionError("검증용 웹 빌드에 index.html이 없습니다")
    ENV["CARGO_TARGET_DIR"] = TARGET
    print("빌드: A·B·C(debug, 공용 target)", flush=True)
    A_src = variant("a", "0.1.0", [], legacy_log=True)
    A = os.path.join(TMP, "grove-a")
    shutil.copy2(A_src, A)
    B = variant("b", "0.1.1", ["update_probe_b"])
    shutil.copy2(B, os.path.join(TMP, "grove-b"))
    B = os.path.join(TMP, "grove-b")
    C = variant("c", "0.1.2", ["update_probe_b", "update_probe_c"])
    shutil.copy2(C, os.path.join(TMP, "grove-c"))
    C = os.path.join(TMP, "grove-c")
    D = variant("d", "0.1.3", ["update_probe_b", "update_probe_d"])
    shutil.copy2(D, os.path.join(TMP, "grove-d"))
    D = os.path.join(TMP, "grove-d")
    pa, pb, pc, pd_ = (os.path.join(TMP, f"{n}.tar.gz") for n in "abcd")
    va, vb, vc = package(A, pa), package(B, pb), package(C, pc, web=False)
    vd = package(D, pd_)
    ok((vb["schema"], vc["schema"]) == (va["schema"] + 1, va["schema"] + 2), f"schema A/B/C = {va['schema']}/{vb['schema']}/{vc['schema']}")

    keydir = os.path.join(TMP, "keys")
    os.makedirs(keydir)
    sh([A, "release", "keygen", os.path.join(keydir, "k1")])
    k1 = os.path.join(keydir, "k1")
    sh([A, "release", "keygen", os.path.join(keydir, "evil")])
    mb = release(vb, pb, k1, os.path.join(TMP, "mb.json"))
    mc = release(vc, pc, k1, os.path.join(TMP, "mc.json"))
    ma = release(va, pa, k1, os.path.join(TMP, "ma.json"))
    m_tamper = release(vb, pb, k1, os.path.join(TMP, "mt.json"), tamper=True)
    m_evil = release(vb, pb, os.path.join(keydir, "evil"), os.path.join(TMP, "me.json"))
    bad_hash = os.path.join(TMP, "bad.tar.gz")
    shutil.copy2(pb, bad_hash)
    m_badhash = release(vb, pb, k1, os.path.join(TMP, "mbh.json"))
    j = build.load_json(m_badhash)
    j["signed"]["artifacts"]["linux-x64"]["url"] = bad_hash
    with open(bad_hash, "ab") as f:
        f.write(b"x")

    INST = os.path.join(TMP, "install")
    DATA = os.path.join(TMP, "data")
    PORT = free_port()

    # 자동 검사도 일회용 키와 이 설치의 오프라인 미러만 사용한다.
    mirror = os.path.join(TMP, "mirror.json")
    ENV["GROVE_RELEASE_MIRROR"] = mirror
    ENV["GROVE_LOG_MAX_MIB"] = "2"
    with open(mirror, "w") as config:
        json.dump({"root": INST, "manifests": {"stable": mb}}, config)
    print("새 설치", flush=True)
    r = subprocess.run([A, "install", "--install", INST, "--package", pa, "--data-dir", DATA, "--listen", f"127.0.0.1:{PORT}", "--trust-key", k1 + ".pub"], env=ENV, capture_output=True, text=True)
    ok(r.returncode == 0, f"install: {r.stdout.strip()[:120]} {r.stderr.strip()[:200]}")
    r2 = subprocess.run([A, "install", "--install", INST, "--package", pa, "--data-dir", DATA, "--listen", f"127.0.0.1:{PORT}"], env=ENV, capture_output=True, text=True)
    ok(r2.returncode != 0 and "이미 설치" in r2.stderr, "중복 설치 거부")
    upd("start")
    for _ in range(100):
        if health():
            break
        time.sleep(0.1)
    ok((health() or {}).get("version") == "0.1.0", "A 실행")
    log_path = os.path.join(INST, "logs", "server.log")
    ok(os.path.isfile(log_path), "이전 release의 stderr 파일 로그 시작 호환")
    pid_path = Path(INST, "server.pid")
    pid_a = pid_path.read_text()
    code, _, err = upd("start")
    ok(code != 0 and "이미 응답" in err and pid_path.read_text() == pid_a,
       "중복 시작은 기존 process·PID·로그를 교체하지 않음")

    proj = os.path.join(TMP, "proj")
    os.makedirs(proj)
    pid = api("POST", "/projects", {"root_path": proj})["id"]
    term = api("POST", f"/projects/{pid}/terminals", {"name": "t"})

    print("확인(무중단)", flush=True)
    code, c, _ = upd("update", "check", "--manifest", mb)
    ok(code == 0 and c["kind"] == "upgrade" and c["available"] == "0.1.1", f"check upgrade: {c}")
    ok((health() or {}).get("version") == "0.1.0", "확인 중 서비스 유지")
    code, c, _ = upd("update", "check", "--manifest", ma)
    ok(c["kind"] == "same", "같은 버전 판정")

    print("서명·hash 거부", flush=True)
    code, _, err = upd("update", "apply", "--manifest", m_tamper)
    ok(code != 0 and "서명" in err, f"변조 manifest 거부: {err.strip()[:80]}")
    code, _, err = upd("update", "apply", "--manifest", m_evil)
    ok(code != 0 and "서명" in err, "신뢰하지 않는 키 거부")
    build.dump_json(m_badhash, j)  # 서명 뒤 url 변경 = 변조
    code, _, err = upd("update", "apply", "--manifest", m_badhash)
    ok(code != 0, "서명 뒤 바뀐 url 거부")
    m_badhash2 = release(vb, bad_hash, k1, os.path.join(TMP, "mbh2.json"))
    jj = build.load_json(m_badhash2)
    # 서명은 원래 파일 hash로, 실제 파일은 손상: hash 불일치
    jj["signed"]["artifacts"]["linux-x64"]["sha256"] = build.sha256(pb)
    jj["signed"]["artifacts"]["linux-x64"]["size"] = os.path.getsize(pb)
    build.dump_json(Path(TMP, "mbh2.unsigned.json"), jj["signed"])
    sh([A, "release", "sign", "--key", k1, os.path.join(TMP, "mbh2.unsigned.json"), m_badhash2])
    code, _, err = upd("update", "apply", "--manifest", m_badhash2)
    ok(code != 0 and "hash" in err, f"다운로드 hash 불일치 거부: {err.strip()[:80]}")
    ok((health() or {}).get("version") == "0.1.0" and pid_path.read_text() == pid_a, "거부된 시도는 서비스를 건드리지 않음")

    print("실행 중 작업이 있으면 보류", flush=True)
    def wait_receipt(status, timeout):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            receipts = os.path.join(INST, "receipts")
            for entry in os.listdir(receipts) if os.path.isdir(receipts) else []:
                if not entry.endswith(".json"):
                    continue
                with open(os.path.join(receipts, entry)) as f:
                    result = json.load(f)
                if result["status"] == status and result["to_version"] == vb["version"]:
                    return result
            time.sleep(0.5)
        raise AssertionError(f"자동 업데이트 결과 대기 만료: {status}")

    # 앱에서 누른 업데이트도 실행 중인 작업을 끊지 않고 기다린다.
    revision = api("GET", "/updates/settings")["settings"]["revision"]
    api("POST", "/updates/apply", {"expected_revision": revision})
    rc = wait_receipt("deferred", 20)
    for _ in range(50):
        if (phase := api("GET", "/updates/settings")["apply"]) != "running":
            break
        time.sleep(0.2)
    ok(phase == "waiting", f"앱 요청은 대기로 표시: {phase}")
    ok(rc["busy"]["running_terminals"] == 1, "자동 업데이트가 실행 중인 터미널을 기다림")
    ok((health() or {}).get("version") == "0.1.0", "보류 중 서비스 유지")
    api("POST", f"/terminals/{term['id']}/kill", {})

    print("적용", flush=True)
    for _ in range(50):
        if api("GET", "/admin/update-readiness")["idle"]:
            break
        time.sleep(0.2)
    # 이전 append 로그가 이미 꽉 찼어도 새 writer가 잘라 보관하고 시작한다.
    with open(log_path, "ab") as f:
        f.truncate(2 * 1024 * 1024)
    api("POST", "/updates/apply", {"expected_revision": revision})
    rc = wait_receipt("applied", 50)
    ok(rc["status"] == "applied", "유휴 상태에서 앱 요청으로 바로 B 적용")
    ok(api("GET", "/updates/settings")["apply"] is None, "새 서버에는 이전 요청이 남지 않음")
    h = health() or {}
    ok(h.get("version") == "0.1.1" and h.get("schema") == vb["schema"], f"B 실행 {h}")
    ok(rc and rc.get("downtime_ms", 10**9) < 30000, f"중단 시간 {rc and rc.get('downtime_ms')}ms")
    ok(api("GET", f"/projects/{pid}")["id"] == pid, "기존 데이터 유지")
    ok(os.path.getsize(log_path + ".1") == 2 * 1024 * 1024 and os.path.getsize(log_path) < 2 * 1024 * 1024,
       "기존 append 로그에서 회전 로그로 전환")
    notes = api("GET", "/notifications")
    ok(any("업데이트 완료" in n["title"] for n in notes["items"]), "결과 알림(영속)")
    ups = api("GET", "/updates")
    ok(any(u["status"] == "applied" for u in ups["items"]) and any(u["status"] == "deferred" for u in ups["items"]), "/updates 이력 조회")

    print("이미 적용됨", flush=True)
    pid_b = pid_path.read_text()
    code, rc, _ = upd("update", "apply", "--manifest", mb)
    ok(code == 0 and rc["status"] == "already" and pid_path.read_text() == pid_b, "재시도는 아무것도 반복하지 않음")

    print("다운그레이드", flush=True)
    code, _, err = upd("update", "apply", "--manifest", ma)
    ok(code != 0 and "다운그레이드" in err, "플래그 없는 다운그레이드 거부")
    code, _, err = upd("update", "apply", "--manifest", ma, "--allow-downgrade")
    ok(code != 0 and "schema" in err, "schema 다운그레이드 거부")
    ok((health() or {}).get("version") == "0.1.1", "거부 후 서비스 유지")

    print("동시 업데이트", flush=True)
    import fcntl
    with open(os.path.join(INST, "update.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        code, _, err = upd("update", "apply", "--manifest", mc)
        ok(code != 0 and "진행 중" in err, "lock 중 거부")

    print("고장 버전 → 복구", flush=True)
    code, rc, err = upd("update", "apply", "--manifest", mc, "--ready-timeout", "10")
    ok(code == 4 and rc["status"] == "rolled_back" and rc.get("restored_snapshot") is True, f"C 실패 후 되돌림: {rc and (rc.get('status'), rc.get('message'))}")
    h = health() or {}
    ok(h.get("version") == "0.1.1" and h.get("schema") == vb["schema"], f"B로 복귀 {h}")
    ok(api("GET", f"/projects/{pid}")["id"] == pid, "복구 후 데이터 유지")
    st = json.loads(subprocess.run([A, "update", "status", "--install", INST], env=ENV, capture_output=True, text=True).stdout)
    ok(st["state"]["state"] == "idle", f"상태 idle: {st['state']['state']}")
    failed = [d for d in os.listdir(os.path.join(INST, "backups")) if d.startswith("failed-")]
    ok(len(failed) == 1, "실패한 DB 보관")

    print("강제 적용(중단 대상 명시)", flush=True)
    md = release(vd, pd_, k1, os.path.join(TMP, "md.json"))
    term2 = api("POST", f"/projects/{pid}/terminals", {"name": "t2"})
    code, rc, err = upd("update", "apply", "--manifest", md, "--force")
    ok(code == 0 and rc["status"] == "applied", f"D 강제 적용: {rc and rc.get('status')}")
    kept = {Path(INST, name).read_text().strip() for name in ("current", "previous")}
    ok(set(os.listdir(os.path.join(INST, "releases"))) == kept and len(kept) == 2, "성공 뒤 현재·이전 release만 남김")
    archives = {name.split(".")[0] for name in os.listdir(os.path.join(INST, "candidates"))}
    ok(archives == {name.rsplit("-", 1)[1] for name in kept}, "성공 뒤 현재·이전 압축본만 남김")
    backups = os.listdir(os.path.join(INST, "backups"))
    ok(sum(n.startswith("pre-") and n.endswith(".db") for n in backups) == 3 and failed[0] in backups
       and not any(n.startswith("trial-") for n in backups), "최근 snapshot 3개와 실패한 DB 보존·시험 사본 정리")
    ok("강제 적용" in err and "running_terminals" in err, f"중단 대상 출력: {err.strip()[:120]}")
    t2 = [t for t in api("GET", f"/projects/{pid}/terminals")["terminals"] if t["id"] == term2["id"]]
    # 정상 종료 경로이므로 서버가 터미널을 끝내고 exited로 기록한다(비정상 종료일 때만 lost).
    ok(t2 and t2[0]["status"] in ("exited", "lost"), f"중단된 터미널은 실행 중으로 남지 않음: {t2 and t2[0]['status']}")

    print("수동 되돌리기(schema가 다르면 거부)", flush=True)
    code, _, err = upd("update", "rollback")
    ok(code != 0 and "schema" in err, f"A로 되돌리기 거부: {err.strip()[:80]}")

    upd("stop")
    ok(health() is None, "정지")
    logs = [log_path] + [log_path + f".{i}" for i in range(1, 4)]
    ok(all(os.path.getsize(p) <= 2 * 1024 * 1024 for p in logs if os.path.isfile(p)), "업데이트·실패 복구·정지 뒤 파일별 로그 상한 유지")
    text = Path(log_path).read_text()
    ok("서버 준비 완료" in text and "서버 종료 중" in text and "\x1b" not in text, "현재 서버 로그는 ANSI 없는 시작·종료 기록")

    # 압축본 및 .deb 공용 foreground 진입점: 원본 패키지·서비스 PID와 사용자 실행 사본을 구분한다.
    original = Path(TMP, "portable")
    if "--deb" in sys.argv:
        import debian
        deb = debian.package(pa, TMP, "linux-x64", va["version"], "1")
        sh(["dpkg-deb", "--extract", str(Path(TMP, deb["file"])), str(original)])
        packaged = original / "usr/bin/grove"
    else:
        with tarfile.open(pa) as archive:
            archive.extractall(original, filter="data")
        packaged, = original.glob("*/grove")
    original_digest = build.sha256(packaged)
    state_home = Path(TMP, "portable-state")
    DATA = os.path.join(TMP, "portable-data")
    PORT = free_port()
    portable_env = dict(ENV, XDG_STATE_HOME=str(state_home), GROVE_DATA_DIR=DATA)
    command = [str(packaged), "serve", "--listen", f"127.0.0.1:{PORT}"]
    for starting_version in (va["version"], vb["version"]):
        with subprocess.Popen(command, env=portable_env, stdout=subprocess.DEVNULL) as launcher:
            try:
                for _ in range(150):
                    if (health() or {}).get("version") == starting_version:
                        break
                    if launcher.poll() is not None:
                        raise AssertionError("foreground launcher 시작 실패")
                    time.sleep(0.2)
                ok((health() or {}).get("version") == starting_version, f"foreground 시작 {starting_version}")
                if starting_version == va["version"]:
                    runtime, = (state_home / "grove" / "daemon-runtimes").iterdir()
                    shutil.copyfile(Path(INST, "trusted-keys.json"), runtime / "trusted-keys.json")
                    end = time.monotonic() + 120
                    while (health() or {}).get("version") != vb["version"] and time.monotonic() < end:
                        time.sleep(0.5)
                    ok((health() or {}).get("version") == vb["version"] and launcher.poll() is None,
                       "foreground PID 유지·서명한 새 데몬 자동 기동")
                    ok(build.sha256(packaged) == original_digest, "배포 원본 보존")
                    while not any((runtime / "receipts").glob("*.json")):
                        if time.monotonic() >= end:
                            raise AssertionError("foreground 적용 receipt 대기 만료")
                        time.sleep(0.2)
            finally:
                launcher.terminate()
                launcher.wait(timeout=75)
        ok(health() is None, "foreground 종료 시 자식 데몬도 종료")

    if "--systemd" in sys.argv:
        # 두 일회성 unit만 쓴다. holder의 의존성으로 중지와 재시작 사이에도 시험 unit 정의를 유지한다.
        unit = f"grove-test{os.getpid()}.service"
        holder = f"grove-holder{os.getpid()}.service"
        system_install = Path(TMP, "systemd-install")
        DATA, PORT = os.path.join(TMP, "systemd-data"), free_port()
        sh([A, "install", "--install", str(system_install), "--package", pa, "--data-dir", DATA,
            "--listen", f"127.0.0.1:{PORT}", "--trust-key", k1 + ".pub", "--service", f"systemd-user:{unit}"])
        started = []
        try:
            run = ["systemd-run", "--user", "--quiet", "--collect", "--property=RuntimeMaxSec=240"]
            sh([*run, "--unit", unit, "--property=UMask=0077", "--setenv=GROVE_RELEASE_MIRROR=" + mirror,
                sys.executable, str(Path(ROOT, "scripts/user_service.py")), "run", "--apply",
                "--config", str(system_install / "install.json"), "--unit", unit])
            started.append(unit)
            sh([*run, "--unit", holder, "--property=Wants=" + unit, "sleep", "210"])
            started.append(holder)
            end = time.monotonic() + 120
            while time.monotonic() < end:
                if (health() or {}).get("version") == vb["version"] and any(
                    json.loads(p.read_text())["status"] == "applied" for p in (system_install / "receipts").glob("*.json")
                ):
                    break
                time.sleep(0.5)
            else:
                raise AssertionError("systemd 사용자 서비스의 자동 전환을 확인하지 못했습니다")
            ok(True, "systemd 사용자 서비스가 유휴 상태에서 중지·갱신·재시작됨")
        finally:
            for name in reversed(started):
                sh(["systemctl", "--user", "stop", name], check=False)
except BaseException as e:  # 중단도 실패로 기록한다(성공으로 보고하지 않음)
    FAILS.append(f"예외로 중단: {e!r}")
    raise
finally:
    if FAILS:
        print(f"\n실패 {len(FAILS)}건:\n  " + "\n  ".join(FAILS))
        print(f"(조사용으로 남김: {TMP})")
    else:
        try:
            subprocess.run([os.path.join(TMP, "grove-a"), "stop", "--install", os.path.join(TMP, "install")], env=ENV, capture_output=True, timeout=60)
        except Exception:
            pass
        shutil.rmtree(TMP, ignore_errors=True)
        print("\n모두 통과")
sys.exit(1 if FAILS else 0)
