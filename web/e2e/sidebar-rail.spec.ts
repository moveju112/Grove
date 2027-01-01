import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { AccountUsageReport, Project, ProjectFolder, RecentItem } from "../app/api/generated";
import { audit } from "./a11y-audit";
import { apiCall, ensureProfile, ensureProjects, hideOtherRecents, login, script, sessionView } from "./helpers";
import { frames } from "./fixture";

const now = Date.now();
const iso = (offset: number) => new Date(now + offset).toISOString();
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const NAMES = ["ubuntu", "hnote", "grove", "weis_go", "ai usage tray"];
const project = (name: string, index: number): Project => ({
    id: `p-${index}`, name, root_path: `/tmp/${name}`, created_at: iso(-DAY), updated_at: iso(-DAY), revision: 1, archived_at: null, available: true,
    icon: null, icon_color: index % 6, last_activity_at: iso(-DAY), pinned_at: null, labels: [], setup_script_id: null, workspace_mode: "single",
    ...(name === "weis_go" ? { folder_id: "f-1" } : {}),
});
const folder: ProjectFolder = { id: "f-1", name: "회사", revision: 1, created_at: iso(-DAY), updated_at: iso(-DAY), project_count: 1 };
const recentItem = (title: string, projectName: string, minutes: number, extra: Partial<RecentItem> = {}): RecentItem => {
    const index = NAMES.indexOf(projectName);
    return {
        id: `r-${minutes}`, kind: "session", project_id: `p-${index}`, project_name: projectName, icon_color: index % 6, resource_id: `s-${minutes}`, title,
        last_access_at: iso(-minutes * MINUTE), pinned: false, hidden: false, view_state: null, revision: 1, status: "active", unread: false,
        completed_turn_id: null, completion_unread: false, last_user_message_at: iso(-minutes * MINUTE), last_activity_at: iso(-minutes * MINUTE), ...extra,
    };
};
const limit = (label: string, used: number, resets: number) => ({ label, remaining_percent: 100 - used, remaining: null, resets_at: iso(resets) });
const usage: AccountUsageReport = { accounts: [
    { protocol: "claude_code", name: "Claude", status: "available", checked_at: iso(0), limits: [limit("5시간", 3, 18 * MINUTE), limit("주간", 11, 6 * DAY)] },
    { protocol: "codex_cli", name: "Codex", status: "available", checked_at: iso(0), limits: [limit("5시간", 3, 21 * MINUTE), limit("주간", 35, 2 * DAY + 19 * HOUR)] },
] };
const recent = [
    recentItem("트레이 아이콘 교체", "ai usage tray", 1, { status: "running" }),
    recentItem("주문 조회 응답 지연 원인 확인", "weis_go", 4, { status: "awaiting_input" }),
    recentItem("weis-db 대역폭 증설", "ubuntu", 9),
    recentItem("답변 표의 긴 파일명이 옆 열을 눌러 글자가 쪼개지는 문제", "hnote", 12),
    recentItem("Grove 웹 표기 개선", "grove", 41, { completion_unread: true, completed_turn_id: "t-41" }),
];

async function mockNavigation(page: Page, items = recent, report: () => AccountUsageReport | null = () => usage) {
    const queries = { usage: 0, recent: 0 };
    await page.route("**/api/v1/projects?sort=*", (route) => route.fulfill({ json: NAMES.map(project) }));
    await page.route("**/api/v1/project-folders", (route) => route.fulfill({ json: [folder] }));
    await page.route("**/api/v1/usage/accounts", (route) => {
        queries.usage++;
        const body = report();
        return body ? route.fulfill({ json: body }) : route.fulfill({ status: 500, json: { error: { code: "internal", message: "사용량 조회 실패" } } });
    });
    await page.route("**/api/v1/recent?*", (route) => { queries.recent++; return route.fulfill({ json: { total: items.length, next_offset: null, items } }); });
    return queries;
}

/** 화면 숨김을 흉내 낼 수 있게 visibilityState를 시험이 정한다. */
async function controlVisibility(page: Page, prefs: Record<string, unknown> = {}) {
    await page.addInitScript((prefs) => {
        localStorage.setItem("grove.device.prefs", JSON.stringify({ design: "current", ...prefs }));
        const state = window as unknown as { __railHidden: boolean };
        state.__railHidden = false;
        Object.defineProperty(document, "visibilityState", { get: () => state.__railHidden ? "hidden" : "visible" });
    }, prefs);
    return (hidden: boolean) => page.evaluate((hidden) => {
        (window as unknown as { __railHidden: boolean }).__railHidden = hidden;
        document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
}

const rail = (page: Page) => page.getByRole("navigation", { name: "빠른 탐색", exact: true });
const collapse = async (page: Page) => {
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await expect(rail(page)).toHaveCSS("width", "48px");
};
/** 고리의 실제 모습: 도는지, 일부만 찬 호가 보이는지, 레일 배경과의 대비. 고리가 없으면 null. */
const ringOf = (page: Page, index: number) => rail(page).getByTestId("rail-recent-item").nth(index).evaluate((button) => {
    const svg = button.querySelector("svg:has(circle)");
    if (!svg) return null;
    const circles = [...svg.querySelectorAll("circle")].filter((circle) => getComputedStyle(circle).display !== "none");
    const line = circles.at(-1)!;
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgb = (color: string) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
    const luminance = (color: number[]) => {
        const [r, g, b] = color.map((value) => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const stroke = luminance(rgb(getComputedStyle(line).stroke));
    const ground = luminance(rgb(getComputedStyle(button.closest('[data-testid="sidebar-rail"]')!).backgroundColor));
    return {
        spinning: getComputedStyle(svg).animationName !== "none", lines: circles.length,
        trackOpacity: getComputedStyle(circles[0]!).opacity, width: getComputedStyle(line).strokeWidth,
        contrast: (Math.max(stroke, ground) + 0.05) / (Math.min(stroke, ground) + 0.05),
    };
});

for (const theme of ["light", "dark"] as const) {
    test.describe(`${theme} 접은 사이드바`, () => {
        test.use({ viewport: { width: 1000, height: 760 }, deviceScaleFactor: 2 });
        test("프로젝트 아이콘·최근 대화 고리·사용량 숫자를 48px 안에 두고 실행 중인 고리만 돌린다", async ({ page }, info) => {
            await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
            const setHidden = await controlVisibility(page, { theme });
            await mockNavigation(page);
            await login(page);
            await collapse(page);

            // 프로젝트는 사이드바와 같은 순서(폴더 다음에 폴더 밖)로 펼쳐 놓고, 조작 영역 32px 안에 20px 아이콘을 둔다.
            const projects = rail(page).getByRole("group", { name: "프로젝트", exact: true }).getByRole("button");
            await expect(projects).toHaveCount(NAMES.length);
            expect(await projects.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")))).toEqual(["weis_go", "ubuntu", "hnote", "grove", "ai usage tray"]);
            expect(await projects.evaluateAll((nodes) => nodes.map((node) => {
                const box = node.getBoundingClientRect(), icon = node.querySelector('[data-testid="project-icon"]')!.getBoundingClientRect();
                return [box.width, box.height, icon.width, icon.height];
            }))).toEqual(NAMES.map(() => [32, 32, 20, 20]));

            // 상태가 있는 대화에만 고리를 두른다. 실행 중만 돌고, 이미 확인한 대화는 아이콘만 남는다.
            const donuts = rail(page).getByRole("group", { name: "최근 대화", exact: true }).getByRole("button");
            await expect(donuts).toHaveCount(recent.length);
            expect(await donuts.evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.recentState ?? ""))).toEqual(["running", "question", "", "", "completed"]);
            expect(await donuts.evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return [box.width, box.height]; }))).toEqual(recent.map(() => [32, 32]));
            await expect(donuts.nth(0)).toHaveAccessibleName("ai usage tray · 트레이 아이콘 교체");
            await expect(donuts.nth(0)).toHaveAccessibleDescription("실행 중");
            await expect(donuts.nth(1)).toHaveAccessibleDescription("답변 대기");
            await expect(donuts.nth(4)).toHaveAccessibleDescription("완료 · 확인 안 함");
            await expect(donuts.nth(0).locator("svg")).toHaveCSS("animation-duration", "1.3s");
            await expect(donuts.nth(0).locator("svg")).toHaveCSS("animation-timing-function", "linear");
            const rings = async () => Promise.all(recent.map((_, index) => ringOf(page, index)));
            const moving = await rings();
            expect(moving.map((ring) => ring?.spinning)).toEqual([true, false, undefined, undefined, false]);
            expect(moving.map((ring) => ring?.lines)).toEqual([2, 1, undefined, undefined, 1]);
            expect(moving.map((ring) => ring?.width)).toEqual(["2px", "2px", undefined, undefined, "2px"]);
            for (const ring of moving) if (ring) expect(ring.contrast).toBeGreaterThanOrEqual(3);
            // 고리는 transform만 바꾼다.
            expect(await donuts.nth(0).locator("svg").evaluate((svg) => svg.getAnimations().flatMap((animation) =>
                (animation.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame).filter((key) => !["offset", "easing", "composite", "computedOffset"].includes(key)))))).toEqual(["transform", "transform"]);
            const cdp = await page.context().newCDPSession(page);
            await cdp.send("Performance.enable");
            const secondCost = async () => {
                const counts = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((metric) => [metric.name, metric.value]));
                const before = await counts();
                // 측정 구간이다. 화면이 스스로 그리는 프레임만 세려고 페이지 쪽에서 프레임을 요청하지 않는다.
                await page.waitForTimeout(1000);
                const after = await counts();
                return { layouts: after.LayoutCount! - before.LayoutCount!, styles: after.RecalcStyleCount! - before.RecalcStyleCount!,
                    scriptMs: Math.round((after.ScriptDuration! - before.ScriptDuration!) * 1000) };
            };

            // 사용량은 계정 기호 아래 5시간·주간 숫자이고, 같은 버튼으로 사용량 창을 연다.
            const usageButton = rail(page).getByRole("button", { name: "사용량", exact: true });
            await expect(usageButton).toHaveText("3%11%3%35%");
            await expect(usageButton).toHaveAttribute("title", "사용량\nClaude 5시간 3% · 주간 11%\nCodex 5시간 3% · 주간 35%");
            await expect(usageButton.locator("[data-provider-mark]")).toHaveCount(2);
            expect(await usageButton.evaluate((node) => [...node.querySelectorAll("span")].filter((span) => /%$/.test(span.textContent ?? "") && !span.children.length)
                .map((span) => getComputedStyle(span).fontSize))).toEqual(["12px", "12px", "12px", "12px"]);

            // 모든 조작은 레일 안에 있고 가로로 넘치지 않는다. 설정·접기 버튼은 그대로다.
            await expect(rail(page).getByRole("button", { name: "사이드바", exact: true })).toBeVisible();
            await expect(rail(page).getByRole("button", { name: "설정", exact: true })).toBeVisible();
            expect(await rail(page).evaluate((node) => {
                const frame = node.getBoundingClientRect();
                return [...node.querySelectorAll("button")].every((button) => {
                    const box = button.getBoundingClientRect();
                    return box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom;
                }) && document.documentElement.scrollWidth <= innerWidth;
            })).toBe(true);
            const { unnamed, contrast, small } = await audit(page);
            expect({ unnamed, contrast, small }).toEqual({ unnamed: [], contrast: [], small: [] });
            await page.screenshot({ path: info.outputPath(`rail-${theme}.png`), animations: "disabled" });

            // 화면이 숨겨지면 고리를 끝까지 채워 세우고, 돌아오면 다시 돌린다.
            const stopped = { spinning: false, lines: 1, trackOpacity: "1", width: "2px" };
            await setHidden(true);
            await expect.poll(() => ringOf(page, 0)).toMatchObject(stopped);
            await setHidden(false);
            await expect.poll(() => ringOf(page, 0)).toMatchObject({ spinning: true, lines: 2 });
            // 모션 줄이기도 같은 정지 고리를 쓴다.
            await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
            await expect.poll(() => ringOf(page, 0)).toMatchObject(stopped);
            expect((await ringOf(page, 0))!.contrast).toBeGreaterThanOrEqual(3);
            await page.screenshot({ path: info.outputPath(`rail-${theme}-reduced.png`) });
            // 같은 화면에서 고리만 멈춘 1초와 돌린 1초를 이어서 잰다. 본문의 다른 움직임은 두 구간에 똑같이 들어간다.
            // 고리가 돌아도 배치와 스타일 계산이 프레임마다(초당 60회) 따라붙지 않아야 한다.
            await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
            await expect.poll(() => ringOf(page, 0)).toMatchObject({ spinning: true, lines: 2 });
            const playRing = (play: boolean) => donuts.nth(0).locator("svg").evaluate((svg, play) => svg.getAnimations().forEach((animation) => play ? animation.play() : animation.pause()), play);
            await playRing(false);
            // 모션 설정을 바꾼 직후에는 본문의 다른 전환이 섞이므로 첫 1초는 버린다.
            await secondCost();
            const pausedCost = await secondCost();
            await playRing(true);
            const spinningCost = await secondCost();
            console.info("rail ring second", { theme, spinning: spinningCost, paused: pausedCost });
            expect(spinningCost.layouts - pausedCost.layouts).toBeLessThanOrEqual(2);
            expect(spinningCost.styles - pausedCost.styles).toBeLessThanOrEqual(5);

            await usageButton.click();
            const dialog = page.getByRole("dialog", { name: "사용량", exact: true });
            await expect(dialog).toBeVisible();
            await expect(usageButton).toHaveAttribute("aria-expanded", "true");
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expect(usageButton).toBeFocused();
        });
    });
}

for (const theme of ["soft", "light-gray", "charcoal"]) {
    test(`${theme} 테마에서도 고리는 레일 배경과 3:1 이상으로 구분된다`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await controlVisibility(page, { theme });
        await mockNavigation(page);
        await login(page);
        await collapse(page);
        await expect(rail(page).getByTestId("rail-recent-item")).toHaveCount(recent.length);
        for (const ring of await Promise.all(recent.map((_, index) => ringOf(page, index)))) if (ring) expect(ring.contrast).toBeGreaterThanOrEqual(3);
    });
}

test("진행 중 표시를 정지로 두면 실행 중인 고리도 돌지 않고, 사용 한도 표시를 끄면 사용량은 아이콘 버튼으로 남는다", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await controlVisibility(page, { activityDisplay: "static", showSidebarUsage: false });
    const queries = await mockNavigation(page);
    await login(page);
    await collapse(page);
    await expect(rail(page).getByTestId("rail-recent-item")).toHaveCount(recent.length);
    expect(await ringOf(page, 0)).toMatchObject({ spinning: false, lines: 1, trackOpacity: "1", width: "2px" });
    const usageButton = rail(page).getByRole("button", { name: "사용량", exact: true });
    await expect(usageButton).toBeVisible();
    await expect(usageButton).toHaveText("");
    await expect(usageButton.locator("svg")).toHaveCount(1);
    expect(queries.usage).toBe(0);
});

for (const theme of ["light", "dark"] as const) {
    test(`${theme}: 인증 필요·갱신 대기·한 자리 미만 사용률과 갱신 실패도 40px 버튼 안에 넘치지 않게 표시한다`, async ({ page }, info) => {
        await page.setViewportSize({ width: 1000, height: 760 });
        await page.emulateMedia({ colorScheme: theme });
        await page.clock.install();
        await controlVisibility(page, { theme });
        let failing = false;
        const odd: AccountUsageReport = { accounts: [
            { protocol: "claude_code", name: "Claude", status: "authentication_required", checked_at: iso(0), limits: [] },
            { protocol: "codex_cli", name: "Codex", status: "available", checked_at: iso(0), limits: [
                { label: "5시간", remaining_percent: 40, remaining: null, resets_at: iso(-MINUTE) }, limit("주간", 99.6, 2 * DAY)] },
        ] };
        await mockNavigation(page, recent, () => failing ? null : odd);
        await login(page);
        await collapse(page);
        // 시계를 멈춰 둔 시험이라 접는 전환을 직접 끝낸다.
        await page.clock.fastForward(1000);
        await expect(page.getByTestId("sidebar")).toHaveCSS("width", "0px");
        const usageButton = rail(page).getByRole("button", { name: "사용량", exact: true });
        await expect(usageButton).toHaveText("!–>99%");
        await expect(usageButton).toHaveAttribute("title", "사용량\nClaude 인증 필요\nCodex 5시간 갱신 대기 · 주간 99.6%");
        await expect(usageButton).toHaveAccessibleDescription("Claude 인증 필요, Codex 5시간 갱신 대기 · 주간 99.6%");
        const fits = () => usageButton.evaluate((node) => {
            const frame = node.getBoundingClientRect();
            return frame.width === 40 && [...node.querySelectorAll('[data-testid="rail-usage-account"], [data-testid="rail-usage-account"] *')].every((child) => {
                const box = child.getBoundingClientRect();
                return box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom;
            });
        });
        expect(await fits()).toBe(true);
        expect(await audit(page)).toMatchObject({ unnamed: [], contrast: [] });
        await page.screenshot({ path: info.outputPath(`rail-usage-states-${theme}.png`) });

        // 다음 주기의 조회가 실패하면 이전 값을 흐리게 남기고 툴팁으로 알린다.
        failing = true;
        await page.clock.fastForward(61_000);
        await expect(usageButton).toHaveAttribute("title", /갱신 실패 · 이전 값$/);
        await expect(usageButton).toHaveText("!–>99%");
        expect(await fits()).toBe(true);
        expect(await audit(page)).toMatchObject({ unnamed: [], contrast: [] });
    });
}

test("최근 대화가 없으면 고리와 구분선을 두지 않고, 여섯 개를 넘으면 상태 있는 대화를 먼저 골라 여섯 개만 둔다", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await controlVisibility(page);
    // 목록 아래로 밀린 실행 중 대화(7·9번째)도 고리로 남고, 남는 자리만 최근 순서로 채운다.
    const many = Array.from({ length: 9 }, (_, index) => recentItem(`대화 ${index + 1}`, NAMES[index % NAMES.length]!, index + 1, index % 2 ? {} : { status: "running" }));
    await mockNavigation(page, many);
    await login(page);
    await collapse(page);
    const donuts = rail(page).getByTestId("rail-recent-item");
    await expect(donuts).toHaveCount(6);
    expect(await donuts.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")))).toEqual([0, 1, 2, 4, 6, 8].map((index) => `${many[index]!.project_name} · ${many[index]!.title}`));
    // 실행 중인 대화가 여럿이면 그 고리들만 함께 돈다.
    expect((await Promise.all([0, 1, 2, 3, 4, 5].map((index) => ringOf(page, index)))).map((ring) => ring?.spinning)).toEqual([true, undefined, true, true, true, true]);

    // 창이 낮아지면 프로젝트 목록만 스크롤하고 고리·사용량·설정은 화면 안에 남는다.
    await page.setViewportSize({ width: 1000, height: 460 });
    const projects = rail(page).getByRole("group", { name: "프로젝트", exact: true });
    await expect.poll(() => projects.evaluate((node) => node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY === "auto")).toBe(true);
    for (const control of [donuts.last(), rail(page).getByRole("button", { name: "사용량", exact: true }), rail(page).getByRole("button", { name: "설정", exact: true })])
        await expect(control).toBeInViewport({ ratio: 1 });
    await projects.getByRole("button").last().focus();
    await expect(projects.getByRole("button").last()).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1000, height: 760 });
    await page.unroute("**/api/v1/recent?*");
    await page.route("**/api/v1/recent?*", (route) => route.fulfill({ json: { total: 0, next_offset: null, items: [] } }));
    await page.reload();
    await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
    await collapse(page);
    await expect(rail(page).getByRole("button", { name: "사용량", exact: true })).toHaveText("3%11%3%35%");
    await expect(rail(page).getByRole("group", { name: "최근 대화", exact: true })).toHaveCount(0);
});

test("접은 동안에도 최근 대화와 사용량을 60초마다 다시 읽고, 화면이 숨겨지면 멈췄다가 돌아올 때 갱신한다", async ({ page }) => {
    await page.clock.install();
    const setHidden = await controlVisibility(page);
    const queries = await mockNavigation(page);
    await login(page);
    await collapse(page);
    await expect(rail(page).getByTestId("rail-recent-item")).toHaveCount(recent.length);
    await expect(rail(page).getByRole("button", { name: "사용량", exact: true })).toHaveText("3%11%3%35%");
    // 사용량은 이 주기 조회만 읽으므로 횟수를 그대로 센다. 최근 목록은 서버 이벤트로도 다시 읽으므로 늘었는지만 본다.
    const first = { ...queries };
    await page.clock.fastForward(61_000);
    await expect.poll(() => queries.usage).toBe(first.usage + 1);
    await expect.poll(() => queries.recent).toBeGreaterThan(first.recent);
    await setHidden(true);
    const hidden = { ...queries };
    await page.clock.fastForward(125_000);
    expect(queries.usage).toBe(hidden.usage);
    await setHidden(false);
    await expect.poll(() => queries.usage).toBe(hidden.usage + 1);
    await expect.poll(() => queries.recent).toBeGreaterThan(hidden.recent);
});

test("레일에서 프로젝트를 고르고, 다른 화면에서 끝난 대화의 고리를 누르면 대화를 열며 완료 확인을 남긴다", async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const { a, b } = await ensureProjects();
    const profile = await ensureProfile();
    const title = `레일 완료 ${randomUUID().slice(0, 6)}`;
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    await hideOtherRecents(session.id);
    await login(page);
    await collapse(page);

    // 선택한 프로젝트만 배경으로 표시한다. 상태 표시는 프로젝트 아이콘에 두지 않는다.
    const projects = rail(page).getByRole("group", { name: "프로젝트", exact: true });
    await projects.getByRole("button", { name: b.name, exact: true }).click();
    await expect(projects.getByRole("button", { name: b.name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(projects.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(rail(page)).toHaveCSS("width", "48px");
    await page.screenshot({ path: info.outputPath("rail-selected.png") });

    const donut = rail(page).locator(`[data-testid="rail-recent-item"][data-session="${session.id}"]`);
    await expect(donut).not.toHaveAttribute("data-recent-state");
    const touches: { seen_completed_turn_id?: string }[] = [];
    page.on("request", (request) => {
        if (request.method() === "POST" && request.url().endsWith("/recent/touch") && request.postDataJSON().resource_id === session.id) touches.push(request.postDataJSON());
    });
    const marker = `rail-${randomUUID()}`;
    await script({ marker, frames: frames.text([`${marker} 답변`]), delayMs: 600 });
    const { turn } = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, { text: marker, profile_id: profile, tools: false });
    await expect(donut).toHaveAttribute("data-recent-state", "running");
    await expect(donut.locator("svg")).not.toHaveCSS("animation-name", "none");
    await expect(donut).toHaveAttribute("data-recent-state", "completed");
    await expect(donut.locator("svg")).toHaveCSS("animation-name", "none");
    await expect(projects.locator("[data-recent-state]")).toHaveCount(0);

    await donut.click();
    await expect(sessionView(page, session.id)).toBeVisible();
    await expect(rail(page)).toHaveCSS("width", "48px");
    await expect.poll(() => touches.at(-1)?.seen_completed_turn_id).toBe(turn.id);
    await expect(donut).not.toHaveAttribute("data-recent-state");
    await expect(projects.getByRole("button", { name: a.name, exact: true })).toHaveAttribute("aria-current", "page");
});
