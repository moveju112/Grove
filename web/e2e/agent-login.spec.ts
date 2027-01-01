import { test, expect, type Page } from "@playwright/test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { apiCall, login, openSettings, registerBrowser, state } from "./helpers";

test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "격리된 CLI 인증 fixture 필요");
test.use({ trace: "retain-on-failure" });
const cli = (name: string) => join(state().cliDir!, name);
test.beforeEach(() => { for (const name of ["claude-auth", "codex-auth"]) writeFileSync(cli(name), "out"); });
test.afterEach(() => {
    for (const name of ["claude-auth", "codex-auth"]) writeFileSync(cli(name), "in");
    rmSync(cli("claude-expires"), { force: true });
});

// 놓아줄 때까지 끝나지 않는 Claude 대화를 실행해 둔다.
async function holdClaudeTurn() {
    const marker = randomUUID();
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: mkdtempSync(join(state().projA, "claude-login-")) });
    const profile = await apiCall<{ id: string }>("POST", "/agent-backends/claude_code/connect");
    const send = async (text: string) => {
        const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: text });
        const { turn } = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, { text, profile_id: profile.id, tools: false });
        return async () => (await apiCall<{ status: string }>("GET", `/turns/${turn.id}`)).status;
    };
    const status = await send(`fixture-followup-${marker}`);
    await expect.poll(() => existsSync(cli(`followup-ready-${marker}`))).toBe(true);
    return { send, status, release: () => writeFileSync(cli(`followup-release-${marker}`), "") };
}

// 설정의 계정 로그인 칸을 연다.
async function openLogin(page: Page) {
    await openSettings(page);
    await page.getByRole("searchbox", { name: "설정 검색", exact: true }).fill("모델 프로필");
    await openAccounts(page);
}

// 모델 프로필 설정이 보일 때 계정 로그인 칸을 연다.
async function openAccounts(page: Page) {
    const profiles = page.locator('[data-testid="setting-profiles"]:visible');
    await profiles.getByRole("button", { name: "CLI 에이전트 연결", exact: true }).click();
    await profiles.getByRole("button", { name: "에이전트 계정 로그인", exact: true }).click();
}

test("등록 기기가 모바일에서 Codex 공식 인증을 시작하고 재접속·취소·재로그인·로그아웃한다", async ({ page }, info) => {
    // 알림 확인·재접속·취소·재로그인·로그아웃을 한 흐름으로 확인한다.
    test.setTimeout(60_000);
    const name = `codex-login-${Date.now()}`;
    const profile = await apiCall<{ id: string }>("POST", "/model-profiles", { name, protocol: "codex_cli", base_url: "", model: "default" });
    try {
        await apiCall("GET", "/agent-backends/codex_cli/auth");
        await expect.poll(async () => (await apiCall<{ items: { protocol: string; state: string }[] }>("GET", "/agent-auth/alerts")).items
            .some((alert) => alert.protocol === "codex_cli" && alert.state === "signed_out")).toBe(true);
        await page.setViewportSize({ width: 390, height: 844 });
        await login(page);
        const notice = page.getByTestId("account-notice").filter({ hasText: "Codex" });
        await expect(notice).toContainText("Codex 로그인이 필요해요");
        await openLogin(page);
        const codex = page.getByRole("region", { name: "Codex 계정", exact: true });
        // 로그인 칸이 보이는 동안 같은 계정 알림이 칸을 덮지 않는다.
        await expect(notice).toHaveCount(0);
        await expect(codex.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인 필요");
        await codex.getByRole("button", { name: "로그인", exact: true }).click();
        await expect(codex.getByLabel("기기 인증 코드")).toHaveText("ABCD-12345");
        await expect(codex.getByText("OpenAI 페이지에 코드 입력", { exact: true })).toBeVisible();
        const openai = codex.getByRole("link", { name: /^OpenAI 인증 페이지 열기/ });
        await expect(openai).toHaveAttribute("href", "https://auth.openai.com/codex/device");
        await expect(openai).toHaveAttribute("referrerpolicy", "no-referrer");
        await expect(codex.getByLabel("일회용 인증 코드")).toHaveCount(0);
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await codex.getByRole("button", { name: "복사", exact: true }).click();
        await expect(codex.getByText("기기 코드를 복사했어요.")).toBeVisible();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("ABCD-12345");
        await codex.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("codex-login-mobile.png") });
        const attempt = await apiCall<{ attempt: { id: string } }>("GET", "/agent-backends/codex_cli/auth");
        const start = readFileSync(cli("codex-login-start"), "utf8");
        await apiCall("POST", "/agent-backends/codex_cli/login", { id: attempt.attempt.id, previous_id: null });
        expect(readFileSync(cli("codex-login-start"), "utf8")).toBe(start);
        await page.reload();
        await openSettings(page);
        await page.getByRole("searchbox", { name: "설정 검색", exact: true }).fill("모델 프로필");
        // 다시 연 설정에서는 같은 계정을 쓰는 프로필 행 중 하나만 진행 중인 로그인을 대화상자로 이어 보여 준다.
        const resumed = page.getByRole("dialog", { name: "Codex 로그인", exact: true });
        await expect(resumed.getByLabel("기기 인증 코드")).toHaveText("ABCD-12345");
        const pid = Number(readFileSync(cli("codex-login-pid"), "utf8"));
        await resumed.getByRole("button", { name: "인증 취소", exact: true }).click();
        await expect(resumed).toHaveCount(0);
        await expect.poll(() => {
            try { process.kill(pid, 0); return false; }
            catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return true; throw error; }
        }).toBe(true);
        await openAccounts(page);
        await expect(codex.getByText("로그인 취소됨", { exact: true })).toBeVisible();
        await expect(codex.getByRole("link")).toHaveCount(0);
        await codex.getByRole("button", { name: "로그인", exact: true }).click();
        await expect(codex.getByLabel("기기 인증 코드")).toBeVisible();
        writeFileSync(cli("approve-codex"), "approve");
        await expect(codex.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인됨");
        page.on("dialog", (dialog) => void dialog.accept());
        await codex.getByRole("button", { name: "로그아웃", exact: true }).click();
        await expect(codex.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인 필요");
        // 직접 로그아웃은 기록만 맞추므로 뒤이은 상태 확인도 로그인 필요 알림을 다시 만들지 않는다.
        const codexNotices = async () => (await apiCall<{ items: { kind: string }[] }>("GET", "/notifications?ref_id=codex_cli&limit=500"))
            .items.filter((n) => n.kind === "agent_auth").length;
        const sent = await codexNotices();
        await apiCall("GET", "/agent-backends/codex_cli/auth");
        expect(await codexNotices()).toBe(sent);
        expect((await apiCall<{ items: { protocol: string }[] }>("GET", "/agent-auth/alerts")).items
            .filter((alert) => alert.protocol === "codex_cli")).toEqual([]);
    } finally {
        await apiCall("DELETE", `/model-profiles/${profile.id}`);
    }
});

test("Claude 로그인은 모바일에서 시작하고 PC에서 일회용 코드를 붙여 넣어 마친다", async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await openLogin(page);
    const claude = page.getByRole("region", { name: "Claude Code 계정", exact: true });
    await expect(claude.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인 필요");
    await claude.getByRole("button", { name: "로그인", exact: true }).click();
    await expect(claude.getByRole("link", { name: /^Claude 인증 페이지 열기/ })).toHaveAttribute("href", "https://claude.com/cai/oauth/authorize?state=fixture");
    await expect(claude.getByText("Grove에 코드 붙여넣기", { exact: true })).toBeVisible();
    await expect(claude.getByRole("button", { name: "인증 완료", exact: true })).toBeDisabled();
    await claude.scrollIntoViewIfNeeded();
    expect(await claude.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("agent-login-mobile.png") });
    await page.setViewportSize({ width: 1280, height: 900 });
    // 모바일·PC는 별도 workspace 배치다. PC 설정을 다시 열어 같은 인증 작업을 이어 간다.
    await page.reload();
    await openLogin(page);
    await claude.scrollIntoViewIfNeeded();
    expect(await claude.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("agent-login-desktop.png") });
    await claude.getByLabel("일회용 인증 코드").fill("fixture-code");
    await claude.getByRole("button", { name: "인증 완료", exact: true }).click();
    await expect(claude.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인됨");
    await expect(claude.getByLabel("일회용 인증 코드")).toHaveCount(0);
    const data = await apiCall("GET", "/agent-backends/claude_code/auth");
    expect(JSON.stringify(data)).not.toContain("must-not-be-returned");
    expect(JSON.stringify(data)).not.toContain("fixture-code");
    page.on("dialog", (dialog) => void dialog.accept());
    await claude.getByRole("button", { name: "로그아웃", exact: true }).click();
    await expect(claude.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인 필요");
});

test("같은 계정을 쓰는 프로필이 여럿이어도 뒤 행에서 시작한 로그인 창은 하나만 연다", async ({ page }) => {
    const names = ["a", "b"].map((suffix) => `codex-pair-${suffix}-${Date.now()}`);
    const ids: string[] = [];
    try {
        for (const name of names) {
            ids.push((await apiCall<{ id: string }>("POST", "/model-profiles", { name, protocol: "codex_cli", base_url: "", model: "default" })).id);
        }
        await page.setViewportSize({ width: 1280, height: 900 });
        await login(page);
        await openSettings(page);
        const second = page.getByRole("group", { name: `${names[1]} 계정`, exact: true });
        await second.getByRole("button", { name: "로그인", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "Codex 로그인", exact: true });
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveCount(1);
        await expect(dialog.getByLabel("기기 인증 코드")).toHaveText("ABCD-12345");
        await dialog.getByRole("button", { name: "인증 취소", exact: true }).click();
        await expect(dialog).toHaveCount(0);
    } finally {
        for (const id of ids) await apiCall("DELETE", `/model-profiles/${id}`);
    }
});

test("계정 인증 상태는 등록 기기만 읽을 수 있다", async ({ page, request }) => {
    const device = await registerBrowser(page);
    try {
        const status = "http://127.0.0.1:17741/api/v1/agent-backends/codex_cli/auth";
        expect((await request.get(status)).status()).toBe(401);
        const response = await request.get(status, { headers: { Authorization: `Bearer ${device.token}` } });
        expect(response.status()).toBe(200);
        expect(await response.text()).not.toContain("ABCD-12345");
    } finally {
        await apiCall("DELETE", `/devices/${device.id}`);
    }
});

test("실패한 코드와 충돌한 로그인은 비밀 원문이나 새 프로세스를 남기지 않는다", async () => {
    const base = "/agent-backends/claude_code";
    const before = await apiCall<{ attempt: { id: string } | null }>("GET", `${base}/auth`);
    const id = randomUUID();
    await apiCall("POST", `${base}/login`, { id, previous_id: before.attempt?.id ?? null });
    await expect.poll(async () => (await apiCall<{ attempt: { state: string } }>("GET", `${base}/auth`)).attempt.state).toBe("waiting");
    await expect(apiCall("POST", `${base}/login`, { id: randomUUID(), previous_id: id })).rejects.toThrow("409");
    await expect(apiCall("POST", `${base}/logout`, { attempt_id: id })).rejects.toThrow("409");
    await expect(apiCall("POST", `${base}/login/cancel`, { id: randomUUID() })).rejects.toThrow("409");
    await apiCall("POST", `${base}/login/code`, { id, code: "wrong-fixture-code" });
    await expect.poll(async () => (await apiCall<{ attempt: { state: string } }>("GET", `${base}/auth`)).attempt.state).toBe("failed");
    const result = await apiCall<{ authenticated: boolean; attempt: { url: string | null; code: string | null } }>("GET", `${base}/auth`);
    expect(result.authenticated).toBe(false);
    expect(result.attempt.url).toBeNull();
    expect(result.attempt.code).toBeNull();
    expect(JSON.stringify(result)).not.toContain("private-provider-error");
    expect(JSON.stringify(result)).not.toContain("wrong-fixture-code");
    await expect(apiCall("POST", `${base}/logout`, { attempt_id: before.attempt?.id ?? null })).rejects.toThrow("409");
});

test("만료가 가까운 Claude 로그인은 상단 알림의 로그인으로 바로 다시 로그인한다", async ({ page }, info) => {
    const base = "/agent-backends/claude_code";
    // 앞선 시험의 Claude 알림과 섞이지 않게 이 시험에서 늘어난 알림만 센다.
    const claudeNotices = async () => (await apiCall<{ items: { kind: string; title: string }[] }>("GET", "/notifications?ref_id=claude_code&limit=500"))
        .items.filter((n) => n.kind === "agent_auth");
    const earlier = (await claudeNotices()).length;
    writeFileSync(cli("claude-auth"), "in");
    writeFileSync(cli("claude-expires"), new Date(Date.now() + 36 * 3_600_000).toISOString());
    const profile = await apiCall<{ id: string }>("POST", "/model-profiles", {
        name: `claude-alert-${Date.now()}`, protocol: "claude_code", base_url: "", model: "default",
    });
    try {
        // 상태 확인이 만료 임박을 기록한다. 같은 상태는 다시 알리지 않는다.
        await apiCall("GET", `${base}/auth`);
        await apiCall("GET", `${base}/auth`);
        const claudeAlerts = async () => (await apiCall<{ items: { protocol: string }[] }>("GET", "/agent-auth/alerts")).items
            .filter((alert) => alert.protocol === "claude_code");
        expect(await claudeAlerts()).toEqual([{ protocol: "claude_code", state: "expiring", expires_at: expect.any(String) }]);
        const notices = await claudeNotices();
        expect(notices).toHaveLength(earlier + 1);
        expect(notices[0]!.title).toBe("Claude Code 로그인 만료 예정");
        await page.setViewportSize({ width: 390, height: 844 });
        await login(page);
        const notice = page.getByTestId("account-notice").filter({ hasText: "Claude Code" });
        await expect(notice).toContainText("Claude Code 로그인이 2일 안에 만료돼요");
        expect(await notice.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath("account-notice-mobile.png") });
        await notice.getByRole("button", { name: "로그인", exact: true }).click();
        await expect(notice).toHaveCount(0);
        const dialog = page.getByRole("dialog", { name: "Claude Code 로그인", exact: true });
        await expect(dialog.getByRole("link", { name: /^Claude 인증 페이지 열기/ })).toBeVisible();
        const first = await apiCall<{ attempt: { id: string } }>("GET", `${base}/auth`);
        // 바로 시작한 로그인을 취소해도 다시 시작하지 않는다.
        await dialog.getByRole("button", { name: "인증 취소", exact: true }).click();
        await expect(dialog.getByText("로그인 취소됨", { exact: true })).toBeVisible();
        expect(await apiCall("GET", `${base}/auth`)).toMatchObject({ attempt: { id: first.attempt.id, state: "cancelled" } });
        await dialog.getByRole("button", { name: "다시 로그인", exact: true }).click();
        await dialog.getByLabel("일회용 인증 코드").fill("fixture-code");
        expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath("account-login-mobile.png") });
        await dialog.getByRole("button", { name: "인증 완료", exact: true }).click();
        await expect(dialog.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인됨");
        await expect.poll(claudeAlerts).toEqual([]);
    } finally {
        await apiCall("DELETE", `/model-profiles/${profile.id}`);
    }
});

test("Claude 대화가 실행 중이어도 폰에서 다시 로그인하고 대화는 이어진다", async ({ page }, info) => {
    writeFileSync(cli("claude-auth"), "in");
    writeFileSync(cli("claude-expires"), new Date(Date.now() + 36 * 3_600_000).toISOString());
    const held = await holdClaudeTurn();
    try {
        await apiCall("GET", "/agent-backends/claude_code/auth");
        await page.setViewportSize({ width: 390, height: 844 });
        await login(page);
        await page.getByTestId("account-notice").filter({ hasText: "Claude Code" }).getByRole("button", { name: "로그인", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "Claude Code 로그인", exact: true });
        await expect(dialog.getByRole("link", { name: /^Claude 인증 페이지 열기/ })).toBeVisible();
        await page.screenshot({ path: info.outputPath("login-while-running-mobile.png") });
        // 인증을 기다리는 동안에도 기존 로그인으로 새 요청을 실행한다.
        const during = await held.send("login pending");
        await expect.poll(during).toBe("completed");
        await dialog.getByLabel("일회용 인증 코드").fill("fixture-code");
        await dialog.getByRole("button", { name: "인증 완료", exact: true }).click();
        await expect(dialog.getByRole("status").filter({ hasText: /\S/ })).toHaveText("로그인됨");
        expect(await held.status()).toBe("running");
        held.release();
        await expect.poll(held.status).toBe("completed");
    } finally {
        held.release();
    }
});

test("거절된 계정 요청의 이유는 상태를 다시 읽은 뒤에도 남는다", async ({ page }) => {
    writeFileSync(cli("claude-auth"), "in");
    const held = await holdClaudeTurn();
    try {
        await page.setViewportSize({ width: 390, height: 844 });
        await login(page);
        await openLogin(page);
        const claude = page.getByRole("region", { name: "Claude Code 계정", exact: true });
        page.on("dialog", (dialog) => void dialog.accept());
        const reread = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/claude_code/logout"))
            .then(() => page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/claude_code/auth")))
            .then((response) => response.finished());
        await claude.getByRole("button", { name: "로그아웃", exact: true }).click();
        await reread;
        // 다시 읽은 상태가 화면에 반영될 때까지 기다린 뒤 확인한다.
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(claude.getByRole("alert")).toHaveText("진행 중인 인증이나 대화를 먼저 끝내 주세요");
    } finally {
        held.release();
        await expect.poll(held.status).toBe("completed");
    }
});
