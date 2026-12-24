import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AccountUsageReport, Project, RecentItem } from "../app/api/generated";
import { audit } from "./a11y-audit";
import { apiCall, ensureProjects, login, openSettings, selectChoice, startProjectConversation, state, useWorkspaces } from "./helpers";

const DOCK_HEIGHT = 176;
const toggle = (page: Page) => page.getByRole("button", { name: "하단 패널", exact: true });
const dock = (page: Page) => page.getByTestId("sidebar");

async function setLayout(page: Page, value: "landscape" | "portrait") {
    await openSettings(page, "local");
    await selectChoice(page.getByTestId("setting-navigation-layout").getByRole("combobox", { name: "화면 배치" }), value);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "설정", exact: true })).toBeHidden();
}

async function usePortrait(page: Page, prefs: Record<string, unknown> = {}) {
    await page.addInitScript((prefs) => localStorage.setItem("grove.device.prefs", JSON.stringify(prefs)), { navigationLayout: "portrait", ...prefs });
}

async function expectDockAtBottom(page: Page) {
    const { width, height } = page.viewportSize()!;
    await expect.poll(async () => {
        const box = await dock(page).boundingBox();
        return box && [box.x, Math.round(box.y), box.width, Math.round(box.height)];
    }).toEqual([0, height - DOCK_HEIGHT, width, DOCK_HEIGHT]);
}

for (const theme of ["light", "dark"] as const) {
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
        test(`${theme} ${reducedMotion}: 가로·세로 모드를 오가도 작성 중인 입력을 유지하고 하단 패널을 접고 편다`, async ({ page }, info) => {
            await page.setViewportSize({ width: 1080, height: 1500 });
            await page.emulateMedia({ colorScheme: theme, reducedMotion });
            const { a } = await ensureProjects();
            await login(page);
            // 처음 쓰는 기기는 기존 왼쪽 사이드바다.
            await expect(dock(page)).toHaveCSS("width", "280px");
            await page.getByTestId("project-row").getByRole("button", { name: a.name, exact: true }).click();
            const view = page.getByTestId("project-view").filter({ visible: true });
            await startProjectConversation(view);
            const input = view.getByLabel("메시지 입력", { exact: true });
            await input.fill("배치를 바꿔도 남는 초안");
            const element = await input.elementHandle();
            const kept = () => element!.evaluate((node: HTMLTextAreaElement) => node.isConnected && node.value === "배치를 바꿔도 남는 초안");

            await setLayout(page, "portrait");
            await expectDockAtBottom(page);
            expect(await kept()).toBe(true);
            const banner = page.getByRole("banner");
            expect((await banner.boundingBox())!.width).toBe(1080);
            await expect(page.getByRole("button", { name: "사이드바", exact: true })).toHaveCount(0);
            await expect(page.getByTestId("sidebar-rail")).toHaveCount(0);
            for (const name of ["사용량", "설정", "하단 패널", "프로젝트·폴더 추가"]) {
                await expect(dock(page).getByRole("button", { name, exact: true })).toHaveCount(1);
                await expect(banner.getByRole("button", { name, exact: true })).toHaveCount(0);
            }
            const composer = (await input.boundingBox())!;
            expect(composer.y + composer.height).toBeLessThan(1500 - DOCK_HEIGHT);
            await page.screenshot({ path: info.outputPath(`portrait-${theme}-${reducedMotion}.png`) });

            const panel = await dock(page).elementHandle();
            for (const open of [false, true]) {
                const tops = await toggle(page).evaluate(async (button) => {
                    const panel = document.querySelector('[data-testid="sidebar"]')!;
                    const points: number[] = [];
                    (button as HTMLButtonElement).click();
                    for (let i = 0; i < 12; i++) {
                        await new Promise(requestAnimationFrame);
                        points.push(panel.getBoundingClientRect().top);
                    }
                    return points;
                });
                // 움직임은 패널만 미끄러지고, 모션 줄이기에서는 곧바로 끝 위치에 놓인다.
                const moving = tops.filter((top) => top > 1500 - DOCK_HEIGHT + 1 && top < 1499);
                if (reducedMotion === "no-preference") expect(moving.length, JSON.stringify(tops)).toBeGreaterThan(0);
                else expect(moving, JSON.stringify(tops)).toEqual([]);
                await expect(toggle(page)).toHaveCount(1);
                await expect(toggle(page)).toHaveAttribute("aria-expanded", String(open));
                await expect(toggle(page)).toBeFocused();
                await expect(dock(page)).toHaveJSProperty("inert", !open);
                expect(await panel!.evaluate((node) => node.isConnected)).toBe(true);
                expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
                if (open) await expectDockAtBottom(page);
                else {
                    await expect(dock(page)).toBeHidden();
                    // 접으면 본문이 화면 끝까지 쓰고 같은 조작이 상단 바에 한 번만 남는다.
                    for (const name of ["사용량", "설정", "하단 패널"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
                    await expect.poll(() => page.locator("main").evaluate((node) => Math.round(node.getBoundingClientRect().bottom))).toBe(1500);
                    await page.keyboard.press("Tab");
                    expect(await panel!.evaluate((node) => node.contains(document.activeElement))).toBe(false);
                    await page.screenshot({ path: info.outputPath(`portrait-closed-${theme}-${reducedMotion}.png`) });
                }
            }
            // 전환 중 반대 방향으로 조작해도 마지막 요청 상태에 도달한다.
            await page.evaluate(async () => {
                for (let i = 0; i < 4; i++) {
                    document.querySelector<HTMLButtonElement>('button[aria-label="하단 패널"]')!.click();
                    await new Promise(requestAnimationFrame);
                }
            });
            await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
            await expectDockAtBottom(page);
            expect(await kept()).toBe(true);

            // 좁은 화면은 세로 모드여도 서랍을 쓴다.
            await page.setViewportSize({ width: 390, height: 844 });
            await expect(page.getByTestId("workspace")).toHaveAttribute("data-viewport-mode", "narrow");
            await expect(toggle(page)).toHaveCount(0);
            await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", true);
            await expect(page.getByTestId("mobile-drawer-left")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
            await page.screenshot({ path: info.outputPath(`portrait-${theme}-${reducedMotion}-390.png`) });
            await page.getByRole("button", { name: "탐색 메뉴 닫기", exact: true }).click();
            await page.setViewportSize({ width: 1080, height: 1500 });
            await expectDockAtBottom(page);

            await page.reload();
            await expectDockAtBottom(page);
            await setLayout(page, "landscape");
            await expect(dock(page)).toHaveCSS("width", "280px");
            await expect(page.getByRole("button", { name: "사이드바", exact: true })).toBeVisible();
        });
    }
}

const now = Date.now();
const iso = (offset: number) => new Date(now + offset).toISOString();
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const project = (name: string, index: number): Project => ({
    id: `p-${index}`, name, root_path: `/tmp/${name}`, created_at: iso(-DAY), updated_at: iso(-DAY), revision: 1, archived_at: null, available: true,
    icon: null, icon_color: index % 8, last_activity_at: iso(-DAY), pinned_at: null, labels: [], setup_script_id: null, workspace_mode: "single",
});
const recentItem = (title: string, projectName: string, index: number, minutes: number, extra: Partial<RecentItem> = {}): RecentItem => ({
    id: `r-${index}`, kind: "session", project_id: `p-${index}`, project_name: projectName, icon_color: index % 8, resource_id: `s-${index}`, title,
    last_access_at: iso(-minutes * MINUTE), pinned: false, hidden: false, view_state: null, revision: 1, status: "active", unread: false,
    completed_turn_id: null, completion_unread: false, last_user_message_at: iso(-minutes * MINUTE), last_activity_at: iso(-minutes * MINUTE), ...extra,
});
const limit = (label: string, used: number, resets: number) => ({ label, remaining_percent: 100 - used, remaining: null, resets_at: iso(resets) });
const usage: AccountUsageReport = { accounts: [
    { protocol: "claude_code", name: "Claude", status: "available", checked_at: iso(0), limits: [
        limit("5시간", 3, 18 * MINUTE + 30_000), limit("주간", 11, 6 * DAY + 4 * HOUR + MINUTE), { ...limit("Fable 주간", 20, 6 * DAY), model: "Fable" }] },
    { protocol: "codex_cli", name: "Codex", status: "available", checked_at: iso(0), limits: [limit("5시간", 3, 21 * MINUTE + 30_000), limit("주간", 35, 2 * DAY + 19 * HOUR + MINUTE)] },
] };

async function mockNavigation(page: Page, names: string[], report: AccountUsageReport) {
    await page.route("**/api/v1/projects?sort=*", (route) => route.fulfill({ json: names.map(project) }));
    await page.route("**/api/v1/usage/accounts", (route) => route.fulfill({ json: report }));
    await page.route("**/api/v1/recent?*", (route) => route.fulfill({ json: { total: 4, next_offset: null, items: [
        recentItem("트레이 아이콘 교체", "ai usage tray", 1, 1, { status: "running" }),
        recentItem("weis-db 대역폭 증설", "ubuntu", 2, 3),
        recentItem("답변 표의 긴 파일명이 옆 열을 눌러 글자가 쪼개지는 문제", "grove", 3, 12),
        recentItem("Grove 웹 표기 개선", "grove", 4, 41, { completion_unread: true, completed_turn_id: "t-4" }),
    ] } }));
}

const NAMES = ["ubuntu", "hnote", "grove", "weis_go", "weis_collector", "ai usage tray", "rou", "watcher"];

for (const [width, height, columns] of [[1338, 2016, 3], [800, 1280, 2]] as const) {
    test(`${width}px 하단 패널은 프로젝트·최근·사용 한도를 세 열로 두고 넘치는 목록은 안에서 스크롤한다`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
        await usePortrait(page, { fontSize: 15 });
        await mockNavigation(page, NAMES, usage);
        await login(page);
        await expectDockAtBottom(page);
        const rows = dock(page).getByTestId("project-row");
        await expect(rows).toHaveCount(NAMES.length);
        await expect(dock(page).getByRole("progressbar")).toHaveCount(5);
        const headings = await Promise.all(["프로젝트", "최근", "사용 한도"].map((name) => dock(page).getByRole("heading", { name, exact: true }).boundingBox()));
        expect(new Set(headings.map((box) => Math.round(box!.y + box!.height / 2))).size).toBe(1);
        expect(headings[0]!.x).toBeLessThan(headings[1]!.x);
        expect(headings[1]!.x).toBeLessThan(headings[2]!.x);
        const boxes = await rows.evaluateAll((nodes) => nodes.map((node) => { const { x, y } = node.getBoundingClientRect(); return { x: Math.round(x), y: Math.round(y) }; }));
        expect(new Set(boxes.map(({ x }) => x)).size).toBe(columns);
        expect(boxes[1]!.y).toBe(boxes[0]!.y);
        expect(boxes[columns]!.x).toBe(boxes[0]!.x);
        // 세 열 모두 패널 안에 들어오고 사용 한도 글자가 12px보다 작지 않다.
        const usageBox = (await dock(page).getByTestId("sidebar-usage").boundingBox())!;
        expect(usageBox.y + usageBox.height).toBeLessThanOrEqual(height);
        expect(usageBox.x + usageBox.width).toBeLessThanOrEqual(width);
        expect(await dock(page).getByTestId("sidebar-usage").evaluate((node) => Math.min(...[...node.querySelectorAll("*")]
            .filter((child) => [...child.childNodes].some((text) => text.nodeType === 3 && text.textContent!.trim())).map((child) => parseFloat(getComputedStyle(child).fontSize))))).toBeGreaterThanOrEqual(12);
        expect(await dock(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        const { unnamed, contrast, small } = await audit(page);
        expect({ unnamed, contrast, small }).toEqual({ unnamed: [], contrast: [], small: [] });
        await page.screenshot({ path: info.outputPath(`dock-${width}.png`) });

        // 화면 맨 아래에서 여는 메뉴도 잘리지 않는다.
        const menus: [string, () => Promise<unknown>, string][] = [
            ["프로젝트 메뉴", () => rows.last().getByRole("button", { name: "프로젝트 메뉴", exact: true }).click(), "dialog"],
            ["목록 옵션", () => dock(page).getByRole("button", { name: "프로젝트 목록 옵션", exact: true }).click(), "dialog"],
            ["추가", () => dock(page).getByRole("button", { name: "프로젝트·폴더 추가", exact: true }).click(), "menu"],
        ];
        for (const [name, open, role] of menus) {
            await open();
            const menu = page.getByRole(role as "dialog").filter({ visible: true }).first();
            await expect(menu).toBeVisible();
            await expect(menu, name).toBeInViewport({ ratio: 1 });
            await page.screenshot({ path: info.outputPath(`dock-${width}-${name}.png`) });
            await page.keyboard.press("Escape");
            await expect(menu).toBeHidden();
        }

        await mockNavigation(page, [...NAMES, ...Array.from({ length: 16 }, (_, i) => `추가 프로젝트 ${i}`)], { accounts: [] });
        await page.reload();
        await expect(rows).toHaveCount(NAMES.length + 16);
        // 연결된 계정이 없으면 제목과 빈 막대 없이 조작만 남는다.
        await expect(dock(page).getByRole("heading", { name: "사용 한도", exact: true })).toHaveCount(0);
        await expect(dock(page).getByTestId("sidebar-usage")).toHaveCount(0);
        await expect(toggle(page)).toBeVisible();
        const heading = (await dock(page).getByRole("heading", { name: "프로젝트", exact: true }).boundingBox())!;
        await rows.last().scrollIntoViewIfNeeded();
        await expect(rows.last()).toBeInViewport({ ratio: 1 });
        expect((await dock(page).getByRole("heading", { name: "프로젝트", exact: true }).boundingBox())!.y).toBe(heading.y);
        await expectDockAtBottom(page);
        await page.screenshot({ path: info.outputPath(`dock-overflow-${width}.png`) });
    });
}

const create = (prefix: string) => apiCall<{ id: string; name: string }>("POST", "/projects", {
    root_path: mkdtempSync(join(dirname(state().projA), `dock-${prefix}`)),
});

test("격자에서는 좌우 위치와 Alt+Shift+←/→로 순서를 바꾸고 폴더로 옮긴다", async ({ page }, info) => {
    const [a, b, c] = await Promise.all([create("alpha-"), create("beta-"), create("gamma-")]);
    const folder = await apiCall<{ id: string }>("POST", "/project-folders", { name: `하단 패널 폴더 ${now}` });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await usePortrait(page);
    await login(page);
    const button = (p: { name: string }) => page.getByRole("button", { name: p.name, exact: true });
    const row = (p: { name: string }) => page.getByTestId("project-row").filter({ has: button(p) });
    const order = async () => (await page.getByTestId("project-row").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-project"))))
        .filter((name) => [a.name, b.name, c.name].includes(name!));
    const width = (await row(a).boundingBox())!.width;
    await button(c).dragTo(row(a), { targetPosition: { x: 8, y: 26 } });
    await expect.poll(order).toEqual([c.name, a.name, b.name]);
    await button(c).dragTo(row(a), { targetPosition: { x: width - 8, y: 6 } });
    await expect.poll(order).toEqual([a.name, c.name, b.name]);
    await button(c).focus();
    await page.keyboard.press("Alt+Shift+ArrowRight");
    await expect.poll(order).toEqual([a.name, b.name, c.name]);
    await page.keyboard.press("Alt+Shift+ArrowLeft");
    await expect.poll(order).toEqual([a.name, c.name, b.name]);
    const section = page.locator(`[data-testid="project-folder"][data-folder-id="${folder.id}"]`);
    // 폴더가 목록 밖에 있을 수 있으므로 사용자처럼 끌기를 시작한 뒤 목록을 넘겨 놓는다.
    await button(a).hover();
    const from = (await button(a).boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2, { steps: 3 });
    await section.locator("[data-project-folder-drop]").hover();
    await page.mouse.up();
    await expect(section.getByTestId("project-row")).toHaveCount(1);
    // 대화 목록을 펼치는 워크스페이스 모드 프로젝트는 한 줄을 모두 쓴다.
    await useWorkspaces(b.id);
    await page.reload();
    const tree = dock(page).locator(`[data-testid="sidebar-project"][data-project-id="${b.id}"]`);
    await expect.poll(async () => (await tree.boundingBox())?.width ?? 0).toBeGreaterThan(width * 2);
    await expect(section.getByTestId("project-row")).toHaveCount(1);
    await tree.scrollIntoViewIfNeeded();
    // 대화 수와 펼침 기호는 버튼 폭에 잘리지 않는다.
    const tools = tree.getByTestId("sidebar-project-tools").getByRole("button");
    await expect(tools).toContainText("0");
    expect(await tools.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return [...node.querySelectorAll("[data-grove-button-content] > *")].every((part) => {
            const own = part.getBoundingClientRect();
            return own.left >= box.left && own.right <= box.right;
        });
    })).toBe(true);
    await page.screenshot({ path: info.outputPath("dock-folder.png") });
    await apiCall("DELETE", `/project-folders/${folder.id}?expected_revision=${(await apiCall<{ id: string; revision: number }[]>("GET", "/project-folders")).find((item) => item.id === folder.id)!.revision}`);
});

test("끌어서 목록 가장자리에 대면 화면 밖 프로젝트까지 스크롤해 놓는다", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockNavigation(page, Array.from({ length: 24 }, (_, i) => `프로젝트 ${i}`), { accounts: [] });
    await usePortrait(page);
    await login(page);
    const rows = page.getByTestId("project-row");
    const last = page.locator('[data-testid="project-row"][data-project-order-id="p-23"]');
    await expect(rows).toHaveCount(24);
    await expect(last).not.toBeInViewport();
    const from = (await rows.first().boundingBox())!;
    const list = (await page.getByTestId("sidebar-scroll").boundingBox())!;
    await page.mouse.move(from.x + 60, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 70, from.y + from.height / 2, { steps: 3 });
    let nudge = 0;
    await expect.poll(async () => {
        await page.mouse.move(from.x + 70 + (nudge++ % 2), list.y + list.height - 6);
        return last.evaluate((node) => node.getBoundingClientRect().bottom <= window.innerHeight);
    }).toBe(true);
    const to = (await last.boundingBox())!;
    await page.mouse.move(to.x + to.width - 8, to.y + to.height / 2, { steps: 3 });
    await page.mouse.up();
    await expect(rows.last()).toHaveAttribute("data-project-order-id", "p-0");
});

test.describe("터치 화면", () => {
    test.use({ hasTouch: true, viewport: { width: 1080, height: 1500 }, reducedMotion: "reduce" });

    test("길게 눌러 끌면 닿은 쪽 앞뒤로 순서를 바꾼다", async ({ page }) => {
        // 순서는 기기에만 저장하므로 세 프로젝트만 있는 목록으로 고정한다.
        await mockNavigation(page, ["가", "나", "다"], { accounts: [] });
        const [a, b, c] = ["p-0", "p-1", "p-2"].map((id) => ({ id })) as [{ id: string }, { id: string }, { id: string }];
        await usePortrait(page);
        await login(page);
        const row = (p: { id: string }) => page.locator(`[data-testid="project-row"][data-project-order-id="${p.id}"]`);
        const order = async () => (await page.getByTestId("project-row").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-project-order-id"))))
            .filter((id) => [a.id, b.id, c.id].includes(id!));
        const cdp = await page.context().newCDPSession(page);
        const drag = async (source: { id: string }, target: { id: string }, side: "before" | "after") => {
            const from = (await row(source).boundingBox())!;
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x + 60, y: from.y + from.height / 2 }] });
            await expect(row(source)).toHaveAttribute("data-order-dragging", "true");
            const to = (await row(target).boundingBox())!;
            await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: side === "before" ? to.x + 6 : to.x + to.width - 6, y: to.y + to.height / 2 }] });
            await expect(row(target)).toHaveAttribute("data-order-drop", side);
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        };
        await expect(row(c)).toBeVisible();
        await drag(c, a, "before");
        await expect.poll(order).toEqual([c.id, a.id, b.id]);
        await drag(c, a, "after");
        await expect.poll(order).toEqual([a.id, c.id, b.id]);

        // 목록 가장자리에 대고 있으면 화면 밖 프로젝트까지 스크롤한다.
        await mockNavigation(page, Array.from({ length: 24 }, (_, i) => `프로젝트 ${i}`), { accounts: [] });
        await page.reload();
        const last = row({ id: "p-23" });
        await expect(page.getByTestId("project-row")).toHaveCount(24);
        await expect(last).not.toBeInViewport();
        const from = (await row(a).boundingBox())!;
        const list = (await page.getByTestId("sidebar-scroll").boundingBox())!;
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x + 60, y: from.y + from.height / 2 }] });
        await expect(row(a)).toHaveAttribute("data-order-dragging", "true");
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + 60, y: list.y + list.height - 6 }] });
        await expect(last).toBeInViewport({ ratio: 1 });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
        await cdp.detach();
    });
});
