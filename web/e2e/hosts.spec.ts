import { expect, test as base, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finishSetup, apiCall, ensureProjects, issueTestPairing, login, openSettings, registerBrowser } from "./helpers";
import { configurePairing } from "./global-setup";

type Remote = { origin: string; token: string; projectId: string };
const test = base.extend<{}, { remote: Remote }>({
    remote: [async ({}, use) => {
        const work = mkdtempSync(join(tmpdir(), "grove-hosts-"));
        const data = join(work, "data");
        const root = new URL("../..", import.meta.url).pathname;
        const origin = "http://127.0.0.1:17743";
        configurePairing(process.env.GROVE_BIN!, data);
        const child = spawn(process.env.GROVE_BIN!, ["serve", "--listen", "127.0.0.1:17743", "--data-dir", data], {
            // 같은 브라우저 문서가 두 데몬에 암호화 연결하는 시험을 위해 기본 서버 origin을 허용한다.
            env: { ...process.env, GROVE_WEB_DIR: join(root, "web/build/client"), GROVE_LOG: "warn", GROVE_ALLOWED_ORIGINS: "http://127.0.0.1:17741" },
            stdio: ["ignore", "inherit", "inherit"],
        });
        try {
            await expect.poll(async () => {
                try { return (await fetch(origin + "/api/v1/health")).ok; }
                catch { return false; }
            }, { timeout: 20_000 }).toBe(true);
            const token = readFileSync(join(data, "owner-token"), "utf8").trim();
            const response = await fetch(origin + "/api/v1/projects", {
                method: "POST",
                headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": "remote-project" },
                body: JSON.stringify({ root_path: work, name: "원격 전용 프로젝트" }),
            });
            expect(response.status).toBe(201);
            const project = await response.json() as { id: string };
            await use({ origin, token, projectId: project.id });
        } finally {
            const exited = once(child, "exit");
            child.kill("SIGTERM");
            await exited;
            rmSync(work, { recursive: true });
        }
    }, { scope: "worker" }],
});

async function openHosts(page: Page) {
    if (await page.getByRole("banner").count()) {
        await openSettings(page, "local");
        await page.getByRole("button", { name: "기기·연결", exact: true }).click();
    }
    await page.getByRole("button", { name: /^호스트 선택:/ }).click();
    return page.getByRole("dialog", { name: "호스트 관리" });
}

test("로그인 전 호스트 등록·수정·삭제·영속화와 좁은 화면의 키보드 복귀", async ({ page }) => {
    await page.goto("/");
    await page.locator("html[data-hydrated=true]").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    let dialog = await openHosts(page);
    await dialog.getByLabel("별명", { exact: true }).fill("집 서버");
    await dialog.getByLabel("서버 주소", { exact: true }).fill("https://user:secret@example.test");
    await dialog.getByRole("button", { name: "호스트 추가", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("인증 정보");
    expect(await page.evaluate(() => localStorage.getItem("grove.hosts.v1"))).toBeNull();
    await dialog.getByLabel("서버 주소", { exact: true }).fill("https://EXAMPLE.test:443/");
    await dialog.getByRole("button", { name: "호스트 추가", exact: true }).click();
    await expect(dialog.getByTestId("host-row")).toContainText("https://example.test");
    await dialog.getByRole("button", { name: "수정", exact: true }).click();
    await dialog.getByLabel("별명", { exact: true }).fill("이름 변경");
    await dialog.getByLabel("별명", { exact: true }).press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.closest("dialog") !== null);
    expect(focused).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^호스트 선택:/ })).toBeFocused();
    await page.reload();
    dialog = await openHosts(page);
    await expect(dialog.getByTestId("host-row")).toContainText("이름 변경");
    await dialog.getByRole("button", { name: "삭제", exact: true }).click();
    await expect(dialog.getByText("등록한 호스트가 없습니다.")).toBeVisible();
    await expect(dialog).toHaveJSProperty("scrollWidth", await dialog.evaluate((d) => d.clientWidth));
});

test("두 실제 서버의 인증·지연 응답·이벤트·초안이 섞이지 않고 독립적으로 재접속한다", async ({ page, context, remote }) => {
    // 두 번째 실제 서버를 띄우고 양쪽을 여러 번 다시 읽어 빠른 실행의 20초 한도를 넘는다.
    test.setTimeout(60_000);
    const { a } = await ensureProjects();
    const title = `로컬 호스트 대화 ${Date.now()}`;
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title }).click();
    const view = page.getByTestId("session-view");
    await view.getByLabel("메시지 입력").fill("로컬 호스트에서만 보이는 초안");
    const dialog = await openHosts(page);
    await dialog.getByLabel("별명", { exact: true }).fill("다른 서버");
    await dialog.getByLabel("서버 주소", { exact: true }).fill(remote.origin);
    await dialog.getByRole("button", { name: "호스트 추가", exact: true }).click();

    let release!: () => void;
    let received!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const pending = new Promise<void>((resolve) => { received = resolve; });
    await page.route("**/api/v1/projects?sort=*", async (route) => {
        const response = await route.fetch();
        received();
        await held;
        await route.fulfill({ response });
    });
    try {
        await apiCall("PATCH", `/projects/${a.id}`, { expected_revision: (await apiCall<{ revision: number }>("GET", `/projects/${a.id}`)).revision, name: "로컬 지연 결과" });
        await pending;
        const opened = context.waitForEvent("page");
        await dialog.getByRole("link", { name: "새 탭에서 열기" }).click();
        const other = await opened;
        await other.locator("html[data-hydrated=true]").waitFor();
        expect(new URL(other.url()).origin).toBe(remote.origin);
        expect(await other.evaluate(() => window.opener === null)).toBe(true);
        await expect(other.getByRole("button", { name: "페어링 링크·QR로 등록" })).toBeVisible();
        await registerBrowser(other, remote.origin, remote.token);
        await other.reload();
        await finishSetup(other);
        await expect(other.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
        await expect(other.getByTestId("project-row")).toContainText("원격 전용 프로젝트");
        release();
        await expect(page.getByTestId("project-row").filter({ hasText: "로컬 지연 결과" })).toBeVisible();
        await expect(other.getByText("로컬 지연 결과", { exact: true })).toHaveCount(0);
        await expect(other.getByText(title, { exact: true })).toHaveCount(0);
        await expect(other.getByText("로컬 호스트에서만 보이는 초안", { exact: true })).toHaveCount(0);
        const remoteCopies = await other.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("grove.draft.") || key.startsWith("grove.hosts.")).map(([, value]) => value).join(""));
        expect(remoteCopies).not.toContain("로컬 호스트에서만 보이는 초안");
        expect(remoteCopies).not.toContain("다른 서버");
        await expect(dialog.getByTestId("host-row")).toContainText("최근 열기:");
        await dialog.getByRole("button", { name: "닫기", exact: true }).click();
        await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
        await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title }).click();

        // 같은 hostname·다른 port에서도 양쪽 refresh 쿠키가 유지된다.
        await page.reload();
        await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
        await expect(page.getByTestId("session-view").getByLabel("메시지 입력")).toHaveValue("");
        await other.reload();
        await expect(other.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
        await expect(other.getByTestId("project-row")).toContainText("원격 전용 프로젝트");
        const remoteDialog = await openHosts(other);
        await expect(remoteDialog.getByText("등록한 호스트가 없습니다.")).toBeVisible();
        await remoteDialog.getByRole("button", { name: "닫기", exact: true }).click();

        // 한 호스트의 API 연결 실패·복구는 다른 호스트의 인증·stream을 건드리지 않는다.
        await other.route("**/api/v1/auth/refresh", (route) => route.abort("connectionrefused"));
        await other.reload();
        await expect(other.getByTestId("auth-recovery")).toBeVisible();
        await expect(other.getByRole("button", { name: "페어링 링크·QR로 등록", exact: true })).toHaveCount(0);
        await expect(page.getByTestId("conn")).toHaveText("연결됨");
        await expect(page.getByTestId("session-view").getByLabel("메시지 입력")).toHaveValue("");
        await other.unrouteAll();
        await other.reload();
        await expect(other.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
    } finally {
        release();
        await page.unrouteAll({ behavior: "wait" });
    }
});

async function remoteCall<T>(remote: Remote, method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(remote.origin + "/api/v1" + path, {
        method, headers: { authorization: `Bearer ${remote.token}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    expect(response.ok).toBe(true);
    return await response.json() as T;
}

/// 공개키 확인 화면을 지난 뒤 비밀번호·소유자 승인으로 이 브라우저를 등록한다.
async function pairEncrypted(page: Page, call: <T>(method: string, path: string, body?: unknown) => Promise<T>, pairingId: string, password: string, allowDaemon = false) {
    await page.getByRole("button", { name: "서버 확인 후 연결" }).click();
    await page.getByRole("button", { name: "연결", exact: true }).click();
    await page.getByLabel("비밀번호", { exact: true }).fill(password);
    await page.getByRole("button", { name: "연결 요청", exact: true }).click();
    const code = await page.getByTestId("pairing-code").innerText();
    let requestId = "";
    await expect.poll(async () => {
        const pairs = await call<{ id: string; requests: { id: string; verification_code: string }[] }[]>("GET", "/pairings");
        requestId = pairs.find((pair) => pair.id === pairingId)?.requests.find((request) => request.verification_code === code)?.id ?? "";
        return requestId;
    }).not.toBe("");
    await call("POST", `/pairings/${pairingId}/requests/${requestId}`, {});
    await finishSetup(page, allowDaemon);
    await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
}

test.describe("공개 웹 여러 데몬", () => {
    // 공개 웹(Pages)에는 CSP가 없어 여러 데몬의 암호화 주소에 연결한다. 데몬이 직접 내려주는 문서는 connect-src 'self'라서
    // 이 시험에서는 공개 웹처럼 CSP를 적용하지 않는다.
    test.use({ bypassCSP: true });
test("공개 웹 한 브라우저에 두 데몬을 등록하고 다시 페어링 없이 전환하며 탭마다 연 데몬을 유지한다", async ({ page, context, remote }) => {
    // 두 데몬의 페어링·승인·초기 설정과 세 번의 문서 재로드를 한 흐름으로 확인한다.
    test.setTimeout(60_000);
    const { a } = await ensureProjects();
    const password = "multi daemon test-only password";
    const localKey = (await apiCall<{ key: string }>("GET", "/e2ee/identity")).key;
    const remoteKey = (await remoteCall<{ key: string }>(remote, "GET", "/e2ee/identity")).key;
    const localPairing = await issueTestPairing("multi-local", password);
    await page.goto("/#" + new URLSearchParams({ connect: "ws://127.0.0.1:17741/api/e2ee", key: localKey, pairing: localPairing.code }));
    await pairEncrypted(page, apiCall, localPairing.id, password);
    const projects = page.getByTestId("project-row");
    await expect(projects.filter({ hasText: a.name }).first()).toBeVisible();

    // 설정의 데몬 관리에서 두 번째 데몬의 연결 링크를 더한다.
    const remotePairing = await issueTestPairing("multi-remote", password, remote.origin, remote.token);
    await openSettings(page, "local");
    await page.getByRole("button", { name: "기기·연결", exact: true }).click();
    await page.getByRole("button", { name: "데몬 선택: 데몬 1" }).click();
    const dialog = page.getByRole("dialog", { name: "데몬 관리" });
    await dialog.getByLabel("연결 링크", { exact: true }).fill("https://grove.choondoggy.com/#" + new URLSearchParams({ connect: "ws://127.0.0.1:17743/api/e2ee", key: remoteKey, pairing: remotePairing.code }));
    await dialog.getByRole("button", { name: "데몬 추가", exact: true }).click();
    await pairEncrypted(page, (method, path, body) => remoteCall(remote, method, path, body), remotePairing.id, password, true);
    await expect(projects.filter({ hasText: "원격 전용 프로젝트" })).toBeVisible();
    await expect(projects.filter({ hasText: a.name })).toHaveCount(0);

    // 연결 상태 카드에서 바로 전환한다. 두 데몬 모두 다시 등록하지 않는다.
    const open = async (target: Page, name: string) => {
        await target.getByRole("button", { name: "업데이트 확인", exact: true }).click();
        await target.getByRole("button", { name: `${name} 열기`, exact: true }).click();
        await expect(target.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
    };
    await open(page, "데몬 1");
    await expect(projects.filter({ hasText: a.name }).first()).toBeVisible();
    await expect(projects.filter({ hasText: "원격 전용 프로젝트" })).toHaveCount(0);

    // 새 탭은 마지막에 고른 데몬으로 열리고, 그 탭에서 바꿔도 기존 탭은 다시 로드해도 자기 데몬을 유지한다.
    const other = await context.newPage();
    await other.goto("/");
    await expect(other.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
    await expect(other.getByTestId("project-row").filter({ hasText: a.name }).first()).toBeVisible();
    await open(other, "데몬 2");
    await expect(other.getByTestId("project-row").filter({ hasText: "원격 전용 프로젝트" })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
    await expect(projects.filter({ hasText: a.name }).first()).toBeVisible();
    await expect(page.getByTestId("pairing-code")).toHaveCount(0);
    await other.close();
});
});
