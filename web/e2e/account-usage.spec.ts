import { expect, test, type Locator } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AccountUsageLimit, AccountUsageReport } from "../app/api/generated";
import { apiCall, login, openSettings, openUsage, profileAction, selectChoice, state } from "./helpers";

const limit = (label: string, remaining_percent: number): AccountUsageLimit =>
    ({ label, remaining_percent, remaining: null, resets_at: "2100-01-01T00:00:00Z" });
const report: AccountUsageReport = { accounts: [
    { protocol: "codex_cli", name: "Codex", status: "available", checked_at: "2026-01-01T00:00:00Z", limits: [limit("5시간", 99), limit("주간", 39)] },
    { protocol: "claude_code", name: "Claude", status: "unsupported", checked_at: "2026-01-01T00:00:00Z", limits: [] },
] };

async function expectOnePercentFill(region: Locator) {
    const track = region.getByRole("progressbar", { name: /Codex.*5시간/ });
    // 열리는 중에는 폭이 0일 수 있어 자리가 잡힐 때까지 다시 잰다.
    await expect.poll(() => track.evaluate((node) => {
        const rail = node.getBoundingClientRect();
        const fill = node.querySelector(".astryx-progress-bar-fill")!.getBoundingClientRect();
        return 100 * (Math.min(rail.right, fill.right) - Math.max(rail.left, fill.left)) / rail.width;
    })).toBeCloseTo(1, 1);
}

test.beforeEach(async () => {
    if (process.env.GROVE_E2E_FAKE_CLI === "1") await writeFile(join(state().cliDir!, "claude-auth"), "out");
});
test.afterEach(async () => {
    if (process.env.GROVE_E2E_FAKE_CLI === "1") await writeFile(join(state().cliDir!, "claude-auth"), "in");
});

test("모바일에서 닫힌 서랍의 사용량은 주기적으로 조회하지 않고 복귀할 때 갱신한다", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    let queries = 0;
    await page.route("**/api/v1/usage/accounts", (route) => {
        queries++;
        return route.fulfill({ json: report });
    });
    await login(page);
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    await expect(sidebar).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => queries).toBe(1);
    await page.clock.fastForward(65_000);
    const visibility = (value: DocumentVisibilityState) => page.evaluate((state) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
        document.dispatchEvent(new Event("visibilitychange"));
    }, value);
    await visibility("hidden");
    expect(queries).toBe(1);
    await visibility("visible");
    await expect.poll(() => queries).toBe(2);
    await sidebar.click();
    await expect(page.getByTestId("sidebar-usage").getByRole("progressbar")).toHaveCount(2);
    expect(queries).toBe(2);
});

for (const width of [390, 1280]) test(`${width}px 첫 조회 중에도 최근 목록과 사용 한도의 위치를 유지한다`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/v1/usage/accounts", async (route) => {
        await pending;
        await route.fulfill({ json: report });
    });
    await page.route("**/api/v1/projects?sort=*", async (route) => {
        await pending;
        await route.fulfill({ json: [] });
    });
    await page.route("**/api/v1/recent?*", async (route) => {
        await pending;
        await route.fulfill({ json: { items: [], total: 0, next_offset: null } });
    });
    await login(page);
    if (width < 760) {
        await page.getByRole("button", { name: "사이드바", exact: true }).click();
        await expect(page.getByTestId("mobile-drawer-left")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    }
    const side = page.getByRole("complementary", { name: "탐색" });
    const summary = side.getByTestId("sidebar-usage");
    const recent = side.getByTestId("recent-scroll");
    await expect(summary).toHaveAttribute("aria-busy", "true");
    await expect(summary.getByRole("progressbar")).toHaveCount(0);
    await expect(side.getByRole("status", { name: "프로젝트 불러오는 중" })).toBeVisible();
    await expect(recent.getByRole("status", { name: "최근 목록 불러오는 중" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("sidebar-pending.png") });
    const before = await recent.boundingBox();
    release();
    await expect(summary.getByRole("progressbar")).toHaveCount(2);
    await expect(recent.getByText("최근 항목 없음")).toBeVisible();
    await expect(side.getByRole("status", { name: "프로젝트 불러오는 중" })).toHaveCount(0);
    expect(await recent.boundingBox()).toEqual(before);
});

for (const width of [390, 1280]) for (const theme of ["light", "dark"] as const) {
    test.describe(`${width}px ${theme} 잔여 사용량`, () => {
        test.use({ viewport: { width, height: 844 }, isMobile: width < 760, hasTouch: width < 760 });
        test("최근 목록 아래에 사용률을 두 줄로 표시하고 모달에서는 상세 한도와 조회 상태를 표시한다", async ({ page }, info) => {
            let queries = 0;
            await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
            await page.route("**/api/v1/usage/accounts", (route) => {
                queries++;
                return route.fulfill({ json: report });
            });
            await login(page);
            const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
            // 닫힌 모바일 서랍도 첫 화면 이후 한 번 미리 읽는다.
            if (width < 760) {
                await expect(sidebar).toHaveAttribute("aria-expanded", "false");
                await expect.poll(() => queries).toBe(1);
                await sidebar.click();
            }
            const side = page.getByRole("complementary", { name: "탐색" });
            const summary = side.getByRole("region", { name: "사용 한도", exact: true });
            await expect(summary.getByLabel("Codex 5시간 사용 1%", { exact: false })).toBeVisible();
            await expect(summary.getByLabel("Codex 주간 사용 61%", { exact: false })).toBeVisible();
            await expect(summary.getByRole("progressbar")).toHaveCount(2);
            await expectOnePercentFill(summary);
            if (width < 760) expect(queries).toBe(1);
            await expect(summary.getByText("한도 조회 미지원", { exact: true })).toBeVisible();
            const [recent, usage, navigation] = await Promise.all([side.getByTestId("recent-scroll"), summary, side].map((node) => node.boundingBox()));
            expect(usage!.y).toBeGreaterThanOrEqual(recent!.y + recent!.height);
            expect(usage!.y + usage!.height).toBeLessThanOrEqual(navigation!.y + navigation!.height);
            expect(usage!.height).toBeLessThanOrEqual(88);
            expect(await summary.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
            await page.screenshot({ path: info.outputPath("sidebar-usage.png") });
            // 요약을 누르면 서버 전체 사용량 창을 연다.
            await summary.getByRole("progressbar").first().click();
            const panel = page.getByRole("dialog", { name: "사용량", exact: true }).getByTestId("usage-panel");
            await expect(panel).toBeVisible();
            if (width < 760) await expect(page.getByTestId("mobile-drawer-left")).toBeHidden();
            const quotas = panel.getByRole("region", { name: "OAuth 한도", exact: true });
            await expect(quotas.getByRole("progressbar", { name: "Codex CLI 5시간 사용", exact: true })).toHaveAttribute("aria-valuenow", "1");
            await expectOnePercentFill(quotas);
            await expect(quotas.getByRole("progressbar", { name: "Codex CLI 주간 사용", exact: true })).toHaveAttribute("aria-valuenow", "61");
            await expect(quotas.getByText("한도 조회 미지원", { exact: true })).toBeVisible();
            await expect(quotas.getByRole("link", { name: "Claude에서 확인" })).toHaveAttribute("href", "https://claude.ai/settings/usage");
            await expect(quotas.getByRole("progressbar", { name: /^Claude/ })).toHaveCount(0);
            expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
            await quotas.scrollIntoViewIfNeeded();
            await page.screenshot({ path: info.outputPath("usage-quota-modal.png") });
            await page.keyboard.press("Escape");
            await expect(panel).toBeHidden();
        });

        test("인증 필요를 누르면 해당 계정 설정만 열고 로그인은 자동 시작하지 않는다", async ({ page }, info) => {
            const current = structuredClone(report);
            for (const account of current.accounts) { account.status = "authentication_required"; account.limits = []; }
            await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
            await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: current }));
            // 로그인 버튼 상태가 시험을 돌리는 서버의 실제 CLI 로그인에 따라 달라지지 않게 한다.
            await page.route("**/api/v1/agent-backends/*/auth", (route) => route.fulfill({ json: { authenticated: false, attempt: null } }));
            const mutations: string[] = [];
            page.on("request", (request) => {
                if (request.method() === "POST" && /\/agent-backends\/[^/]+\/(?:login|logout)(?:\/|$)/.test(request.url())) mutations.push(request.url());
            });
            await login(page);
            // 사이드바의 인증 필요도 같은 계정 설정을 연다.
            const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
            if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
            await page.getByRole("complementary", { name: "탐색" }).getByRole("button", { name: "Claude 인증 설정 열기", exact: true }).click();
            await expect(page.getByRole("dialog", { name: "Claude Code 로그인", exact: true })).toBeVisible();
            if (width < 760) await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", false);
            await page.keyboard.press("Escape");
            await expect(page.getByRole("dialog", { name: "Claude Code 로그인", exact: true })).toHaveCount(0);
            expect(mutations).toEqual([]);
            const usagePanel = await openUsage(page);
            const claude = usagePanel.getByRole("button", { name: "Claude 인증 설정 열기", exact: true });
            await expect(claude).toBeVisible();
            // 창이 열리는 동안 한도를 다시 그릴 수 있어 자리가 잡힐 때까지 잰다.
            await expect.poll(async () => (await claude.boundingBox())?.height).toBeGreaterThanOrEqual(32);
            await claude.click();
            const dialog = page.getByRole("dialog", { name: "Claude Code 로그인", exact: true });
            await expect(dialog).toBeVisible();
            if (width < 760) await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", false);
            const account = dialog.getByRole("region", { name: "Claude Code 계정", exact: true });
            await expect(account.getByRole("button", { name: "로그인", exact: true })).toBeEnabled();
            await expect(dialog.getByRole("region", { name: "Codex 계정", exact: true })).toHaveCount(0);
            expect(mutations).toEqual([]);
            expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
            await page.screenshot({ path: info.outputPath("claude-auth-settings.png") });
            await page.keyboard.press("Escape");
            await expect(dialog).toHaveCount(0);
            const codex = (await openUsage(page)).getByRole("button", { name: "Codex CLI 인증 설정 열기", exact: true });
            await codex.focus();
            await codex.press("Enter");
            const codexDialog = page.getByRole("dialog", { name: "Codex 로그인", exact: true });
            await expect(codexDialog.getByRole("region", { name: "Codex 계정", exact: true })).toBeVisible();
            await expect(codexDialog.getByRole("region", { name: "Claude Code 계정", exact: true })).toHaveCount(0);
            expect(mutations).toEqual([]);
            await codexDialog.getByRole("button", { name: "로그인 창 닫기", exact: true }).click();
            await openSettings(page);
            await expect(page.getByRole("tab", { name: "데몬 설정", exact: true })).toBeVisible();
        });
    });
}

test("사이드바는 요금제에 없는 5시간 자리를 비우고 높은 사용률에도 같은 색 막대를 쓴다", async ({ page }, info) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: { accounts: [
        { ...report.accounts[0], limits: [limit("주간", 5)] },
        { ...report.accounts[1], status: "available", limits: [limit("5시간", 36), limit("주간", 68)] },
    ] } }));
    await login(page);
    const summary = page.getByRole("complementary", { name: "탐색" }).getByRole("region", { name: "사용 한도", exact: true });
    await expect(summary.getByLabel("Codex 주간 사용 95%", { exact: false })).toBeVisible();
    await expect(summary.getByText("Codex 5시간", { exact: true })).toHaveCount(0);
    await expect(summary.getByText("—", { exact: true })).toHaveCount(0);
    const x = async (text: string) => (await summary.getByText(text, { exact: true }).boundingBox())!.x;
    expect(await x("Codex 주간")).toBe(await x("Claude 주간"));
    const fills = await summary.locator(".astryx-progress-bar-fill").evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundColor));
    expect(fills).toHaveLength(3);
    expect(new Set(fills).size).toBe(1);
    await summary.screenshot({ path: info.outputPath("sidebar-usage-missing-period.png") });
});

for (const width of [390, 1280]) test(`${width}px 사이드바는 초기화까지 남은 시간과 경과 눈금을 92px 안에 표시한다`, async ({ page }, info) => {
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const hour = 3_600_000;
    const reset = (label: string, used: number, ms: number): AccountUsageLimit => ({ ...limit(label, 100 - used), resets_at: at(ms) });
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: { accounts: [
        { ...report.accounts[0], limits: [reset("5시간", 33, 3 * hour - 60_000), reset("주간", 35, 4 * 24 * hour + 16.5 * hour)] },
        { ...report.accounts[1], status: "available", limits: [reset("5시간", 9, 2 * hour + 15 * 60_000), reset("주간", 16, 5 * 24 * hour + 7.5 * hour)] },
    ] } }));
    await login(page);
    if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
    const summary = page.getByRole("complementary", { name: "탐색" }).getByRole("region", { name: "사용 한도", exact: true });
    await expect(summary.getByText(/^2시간 1[45]분 남음$/)).toBeVisible();
    await expect(summary.getByText(/^5일 7시간 남음$/)).toBeVisible();
    await expect(summary.getByText(/남음$/)).toHaveCount(4);
    const tracks = await summary.locator(".astryx-progress-bar-track").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(tracks).toEqual([6, 6, 6, 6]);
    const fontSize = (text: RegExp) => summary.getByText(text).first().evaluate((node) => getComputedStyle(node).fontSize);
    expect(await fontSize(/^5일 7시간 남음$/)).toBe("10.5px");
    expect(await fontSize(/^5일 7시간 남음$/)).toBe(await fontSize(/^16%$/));
    expect((await summary.boundingBox())!.height).toBeLessThanOrEqual(92);
    expect(await summary.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await summary.screenshot({ path: info.outputPath("sidebar-usage-reset.png") });
});

for (const [width, theme] of [[390, "dark"], [1280, "light"]] as const) test(`${width}px ${theme} Claude 모델 전용 주간 한도는 사이드바 주간 막대 아래 같은 폭의 얇은 막대와 사용량 창의 작은 줄로 표시한다`, async ({ page }, info) => {
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const hour = 3_600_000;
    const week = at(4 * 24 * hour + 16.5 * hour);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: { accounts: [
        { ...report.accounts[1], status: "available", limits: [{ ...limit("5시간", 86), resets_at: at(2 * hour) },
            { ...limit("주간", 38), resets_at: week }, { ...limit("Fable 주간", 20), resets_at: week, model: "Fable" }] },
        { ...report.accounts[0], limits: [{ ...limit("5시간", 82), resets_at: at(3 * hour) }, { ...limit("주간", 61), resets_at: at(5 * 24 * hour) }] },
    ] } }));
    await login(page);
    if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
    const summary = page.getByRole("complementary", { name: "탐색" }).getByRole("region", { name: "사용 한도", exact: true });
    const fable = summary.getByRole("progressbar", { name: "Claude Fable 주간 사용", exact: true });
    await expect(fable).toBeVisible();
    await expect(summary.getByTestId("account-usage-model")).toHaveCount(1);
    // 모델 이름과 사용률은 글자로 표시하지 않는다.
    await expect(summary.getByText("80%", { exact: true })).toHaveCount(0);
    expect(await summary.getByText(/Fable/).evaluateAll((nodes) => nodes.every((node) => node.getBoundingClientRect().width <= 1))).toBe(true);
    const weekly = summary.getByTestId("account-usage-limit").filter({ has: page.getByRole("progressbar", { name: "Claude Fable 주간 사용", exact: true }) });
    const [main, thin] = await weekly.locator(".astryx-progress-bar-track").evaluateAll((nodes) => nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, width: rect.width, height: rect.height };
    }));
    expect([main!.height, thin!.height]).toEqual([6, 3]);
    expect([thin!.x, thin!.width]).toEqual([main!.x, main!.width]);
    expect((await summary.boundingBox())!.height).toBeLessThanOrEqual(97);
    expect(await summary.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await summary.screenshot({ path: info.outputPath("sidebar-usage-model.png") });
    await summary.getByRole("progressbar").first().click();
    const quotas = page.getByRole("dialog", { name: "사용량", exact: true }).getByTestId("usage-panel")
        .getByRole("region", { name: "OAuth 한도", exact: true });
    const fableBar = quotas.getByRole("progressbar", { name: "Claude Fable 주간 사용", exact: true });
    const weekBar = quotas.getByRole("progressbar", { name: "Claude 주간 사용", exact: true });
    await expect(fableBar).toBeVisible();
    await expect(async () => {
        const [fableBox, weekBox] = await Promise.all([fableBar.boundingBox(), weekBar.boundingBox()]);
        expect([fableBox?.height, weekBox?.height]).toEqual([4, 6]);
        expect([fableBox!.x, fableBox!.width]).toEqual([weekBox!.x, weekBox!.width]);
    }).toPass({ timeout: 5_000 });
    const fontSize = (text: string) => quotas.getByText(text, { exact: true }).first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    expect(await fontSize("Fable 주간")).toBeLessThan(await fontSize("주간"));
    await quotas.screenshot({ path: info.outputPath("usage-model.png") });
});

test("설정에서 탐색 영역 사용량을 숨기면 요약과 조회를 멈추고 새로고침 뒤에도 유지한다", async ({ page }, info) => {
    let queries = 0;
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.route("**/api/v1/usage/accounts", (route) => { queries++; return route.fulfill({ json: report }); });
    await login(page);
    const summary = page.getByRole("complementary", { name: "탐색" }).getByRole("region", { name: "사용 한도", exact: true });
    await expect(summary).toBeVisible();
    await openSettings(page, "local");
    await page.getByLabel("설정 검색").fill("사용량");
    const setting = page.getByTestId("setting-sidebar-usage").getByRole("combobox", { name: "사용량 표시", exact: true });
    await selectChoice(setting, "false");
    await expect(summary).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("sidebar-usage-hidden.png") });
    await page.reload();
    await expect(page.getByRole("complementary", { name: "탐색" })).toBeVisible();
    queries = 0;
    await page.waitForTimeout(500);
    await expect(summary).toHaveCount(0);
    expect(queries).toBe(0);
    await openSettings(page, "local");
    await page.getByLabel("설정 검색").fill("사용량");
    await selectChoice(setting, "true");
    await expect(summary).toBeVisible();
});

test("통계 조회가 실패해도 Codex 주간 한도와 크레딧을 표시하고 다시 열면 오래된 값을 갱신한다", async ({ page }) => {
    let remaining = 82;
    const now = Date.now();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(now);
    await page.route("**/api/v1/usage/dashboard?*", (route) => route.fulfill({
        status: 500, json: { error: { code: "fixture_error", message: "통계 조회 실패", retryable: false } },
    }));
    await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: { accounts: [
        { ...report.accounts[0], limits: [limit("주간", remaining),
            { label: "크레딧", remaining_percent: null, remaining: "12.5", resets_at: null }] },
    ] } }));
    await login(page);
    const panel = await openUsage(page);
    await expect(panel.getByRole("alert")).toContainText("사용량을 불러오지 못했어요");
    await expect(panel.getByText("18% 사용 · 82% 남음", { exact: true })).toBeVisible();
    await expect(panel.getByText("12.5", { exact: true })).toBeVisible();
    await expect(panel.getByRole("progressbar", { name: /Codex CLI 5시간/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    remaining = 63;
    await page.clock.setFixedTime(now + 61_000);
    await openUsage(page);
    await expect(panel.getByText("37% 사용 · 63% 남음", { exact: true })).toBeVisible();
});

test("실제 계정 API는 CLI 읽기 응답만 반환하고 같은 공급자의 여러 프로필을 합친다", async ({ page }) => {
    test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "격리된 CLI fixture 필요");
    for (const name of ["quota-a", "quota-b"]) {
        await apiCall("POST", "/model-profiles", { name, protocol: "codex_cli", base_url: "", model: "default" });
    }
    await login(page);
    const response = await apiCall<AccountUsageReport>("GET", "/usage/accounts");
    const codex = response.accounts.filter((account) => account.protocol === "codex_cli");
    expect(codex).toHaveLength(1);
    expect(codex[0]!.status).toBe("available");
    expect(codex[0]!.limits.map((item) => [item.label, item.remaining_percent])).toEqual([["5시간", 82], ["주간", 39]]);
    expect(JSON.stringify(response)).not.toContain("private-fixture-account");
});

test("Claude는 서버 CLI 인증의 두 구독 한도를 표시하고 캐시한다", async ({ page }, info) => {
    test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "격리된 CLI 인증 fixture 필요");
    const profile = await apiCall<{ id: string }>("POST", "/model-profiles", {
        name: "Claude policy-safe", protocol: "claude_code", base_url: "", model: "default",
    });
    const auth = join(state().cliDir!, "claude-auth");
    const quota = async () => {
        const report = await apiCall<AccountUsageReport>("GET", "/usage/accounts");
        const claude = report.accounts.find((account) => account.protocol === "claude_code")!;
        expect(JSON.stringify(report)).not.toContain("must-not-be-returned");
        expect(JSON.stringify(report)).not.toContain("private-fixture-usage-output");
        return claude;
    };
    try {
        await page.setViewportSize({ width: 390, height: 844 });
        // 사이드바 요약이 로그아웃 상태를 먼저 조회하면 서버가 '인증 필요'를 60초 동안 캐시한다.
        // 이 시험은 캐시가 비어 있는 상태에서 로그인 뒤 첫 조회를 확인하므로 그동안 화면 조회를 서버로 보내지 않는다.
        await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: { accounts: [] } }));
        await login(page);
        await openSettings(page);
        await page.getByLabel("설정 검색").fill("프로필");
        const row = page.getByTestId("model-profile").filter({ hasText: "Claude policy-safe" });
        await profileAction(row, "연결 확인");
        await expect(row.getByTestId("profile-check")).toContainText("설치됨");
        await expect(row.getByTestId("profile-check")).not.toContainText("연결됨");
        await page.screenshot({ path: info.outputPath("claude-installed-mobile.png") });
        await writeFile(auth, "in");
        await expect.poll(quota).toMatchObject({ status: "available", limits: [
            limit("5시간", 87.5), { ...limit("주간", 30), resets_at: "2100-01-02T00:00:00Z" },
            { ...limit("Opus 주간", 12), resets_at: null, model: "Opus" },
        ] });
        await page.keyboard.press("Escape");
        await page.unroute("**/api/v1/usage/accounts");
        const panel = await openUsage(page);
        await expect(panel.getByRole("progressbar", { name: "Claude 5시간 사용", exact: true })).toHaveAttribute("aria-valuenow", "12.5");
        await expect(panel.getByRole("progressbar", { name: "Claude 주간 사용", exact: true })).toHaveAttribute("aria-valuenow", "70");
        await expect(panel.getByRole("link", { name: "Claude에서 확인" })).toHaveCount(0);
        await panel.getByRole("button", { name: "사용량 새로고침" }).click();
        const cached = await Promise.all([quota(), quota()]);
        expect(cached[0]).toEqual(cached[1]);
        expect(await readFile(join(state().cliDir!, "claude-usage-requests"), "utf8")).toBe("usage\n");
        await page.screenshot({ path: info.outputPath("claude-usage-mobile.png") });
    } finally {
        await writeFile(auth, "out");
        await apiCall("DELETE", `/model-profiles/${profile.id}`);
    }
});
