import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { apiCall, freshProject, login, openTool, setWorkspaceTabs, state, toolDock } from "./helpers";
import type { ServerUpdateStatus } from "../app/api/updateSettings";

for (const width of [390, 1280]) {
    test(`머리줄은 호스트·상태 문구 없이 상태 점만 표시한다 (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await login(page);
        // 넓은 화면은 상단 바가 없어 사이드바 머리줄에 둔다.
        const header = width === 390 ? page.getByRole("banner") : page.getByTestId("sidebar");
        const status = header.getByTestId("conn");
        await expect(status).toHaveText("연결됨");
        await expect(status.getByRole("img", { name: "연결됨", exact: true })).toBeVisible();
        await expect(status).toHaveAttribute("role", "status");
        await expect(status).toHaveAccessibleDescription("서버 연결 상태: 연결됨");
        await expect(header.getByRole("button", { name: /^호스트 선택:/ })).toHaveCount(0);
        const box = await status.boundingBox();
        expect(box!.width).toBeLessThan(32);
        expect(box!.height).toBeLessThan(40);
    });
}

test("초록점 호버로 메뉴를 열면 한 번만 확인하고, 눌러 다시 확인하는 동안 카드가 닫히지 않는다", async ({ page }) => {
    const checks: string[] = [];
    // 닫힘 지연(200ms)보다 오래 걸리는 확인이어야 누른 뒤 카드가 닫히는 회귀가 드러난다.
    await page.route("**/api/v1/updates/check", async (route) => {
        checks.push(route.request().url());
        await new Promise((done) => setTimeout(done, 800));
        await route.continue();
    });
    await login(page);
    const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
    const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.hover();
    const daemon = panel.getByRole("button", { name: "데몬 업데이트 확인" });
    await expect(panel).toContainText("데몬 업데이트 소스가 준비되지 않았어요");
    expect(checks).toHaveLength(1);
    const result = await apiCall<ServerUpdateStatus>("GET", "/updates/settings");
    expect(result.last_check?.error).toBe("local_source_unavailable");
    const top = (await panel.getByRole("button", { name: "웹 업데이트 확인" }).boundingBox())!.y;
    await daemon.click();
    await expect(panel.getByRole("button", { name: "데몬 확인 중…" })).toBeFocused();
    await page.waitForTimeout(500);
    await expect(panel).toBeVisible();
    await expect(daemon).toBeEnabled();
    await expect(panel).toContainText("데몬 업데이트 소스가 준비되지 않았어요");
    expect((await panel.getByRole("button", { name: "웹 업데이트 확인" }).boundingBox())!.y).toBe(top);
    expect(checks).toHaveLength(2);
    // 안을 누른 카드는 빈 곳을 누르거나 마우스가 멀리 떠나도 남고, 바깥을 누르면 닫힌다.
    await panel.getByText("서버 연결됨").click();
    await page.mouse.move(900, 700);
    await page.waitForTimeout(800);
    await expect(panel).toBeVisible();
    await page.mouse.click(900, 700);
    await expect(panel).toBeHidden();
    // 방금 확인한 결과가 있으면 다시 열어도 확인하지 않는다.
    await trigger.press("Enter");
    await expect(daemon).toBeEnabled();
    await page.keyboard.press("Tab");
    await expect(daemon).toBeFocused();
    expect(checks).toHaveLength(2);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
});

test("마우스가 카드에서 조금 벗어나도 닫히지 않고, 멀어지면 닫힌다", async ({ page }) => {
    await login(page);
    const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
    const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
    await trigger.hover();
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    for (const [x, y] of [[box.x + box.width + 20, box.y + 40], [box.x + 40, box.y + box.height + 20]] as const) {
        await page.mouse.move(box.x + 40, box.y + 40);
        await page.mouse.move(x, y, { steps: 5 });
        await page.waitForTimeout(800);
        await expect(panel).toBeVisible();
    }
    await page.mouse.move(900, 700);
    await expect(panel).toBeHidden();
    // 버튼을 눌러 연 카드는 마우스가 멀어져도 남는다.
    await trigger.click();
    await page.mouse.move(900, 700);
    await page.waitForTimeout(800);
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
});

for (const mobile of [false, true]) test.describe(mobile ? "모바일 데몬 업데이트" : "PC 데몬 업데이트", () => {
    if (mobile) test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("옛 버전의 결과를 버리고, 새 버전을 찾으면 업데이트 버튼으로 바뀌어 작업이 끝나길 기다린다", async ({ page }, info) => {
        // 시험 서버는 updater 설치본이 아니므로 설치본의 응답만 대신한다. 실제 전환은 scripts/test_update.py가 검증한다.
        const real = await apiCall<ServerUpdateStatus>("GET", "/updates/settings");
        const version = real.server.version;
        const found = (current: string, available: string) => ({ status: "available", channel: "stable", checked_at: new Date().toISOString(),
            settings_revision: real.settings.revision, release: { current, available, kind: "upgrade", channel: "stable", platform: "linux-x64", artifact: true, protocol: 1, schema: 1 } });
        const status = { ...real, automatic_application: "enabled", apply: null as string | null, last_check: found("0.1.69", "0.1.70"),
            readiness: { idle: false, busy: { active_turns: 1, running_terminals: 2 } } };
        let applied = 0;
        await page.route("**/api/v1/updates/settings", (route) => route.fulfill({ json: status }));
        await page.route("**/api/v1/updates/check", (route) => {
            status.last_check = found(version, "99.0.0");
            return route.fulfill({ json: { last_check: status.last_check } });
        });
        await page.route("**/api/v1/updates/apply", (route) => {
            applied++;
            status.apply = "waiting";
            return route.fulfill({ status: 202, json: { accepted: true } });
        });
        await login(page);
        const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
        const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
        if (mobile) await trigger.tap(); else await trigger.hover();
        const update = panel.getByRole("button", { name: "99.0.0로 업데이트" });
        await expect(update).toBeEnabled();
        await expect(panel).not.toContainText("0.1.70");
        await expect(panel).toContainText("대화 1개 · 터미널 2개가 끝나면 업데이트해요.");
        await expect(panel).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: info.outputPath("daemon-update.png") });
        if (mobile) await update.tap(); else await update.click();
        await expect(panel.getByRole("button", { name: "업데이트 대기 중" })).toBeDisabled();
        await page.waitForTimeout(400);
        await expect(panel).toBeVisible();
        expect(applied).toBe(1);
        status.apply = "failed";
        await expect(panel.getByRole("alert")).toContainText("업데이트하지 못했어요");
        await expect(update).toBeEnabled();
        if (mobile) {
            await page.touchscreen.tap(20, 500);
            await expect(panel).toBeHidden();
        }
    });
});

test("마우스를 움직이지 않았는데 도구 패널이 닫히며 드러난 초록점은 메뉴를 열지 않는다", async ({ page }) => {
    const project = await freshProject("header-hover-");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "초록점 가림" });
    await setWorkspaceTabs(project.id, { schema: 1, focused_leaf: "main", root: { type: "leaf", id: "main", active_tab: "session",
        tabs: [{ id: "session", kind: "session", project_id: project.id, resource_id: session.id, title: "초록점 가림" }] } });
    // 도구 패널과 초록점이 겹치는 배치는 패널이 상단 바까지 덮는 좁은 창이다.
    await page.setViewportSize({ width: 700, height: 860 });
    await login(page);
    const pane = page.getByTestId("pane").filter({ visible: true });
    await openTool(pane, "변경");
    const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
    const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
    const dot = (await trigger.boundingBox())!;
    const x = dot.x + 4;
    const y = dot.y + 4;
    await page.mouse.move(x, y);
    await page.keyboard.press("Escape");
    await expect(toolDock(pane)).toBeHidden();
    await expect.poll(() => trigger.evaluate((node) => node.matches(":hover"))).toBe(true);
    // hover로 열리는 지연(300ms)이 지나도 닫혀 있어야 한다.
    await page.waitForTimeout(600);
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await page.mouse.move(x, y + 200);
    await trigger.hover();
    await expect(panel).toBeVisible();
});

test("웹 확인은 최신과 새 버전을 구분하며 빈 탭도 새로고침하지 않는다", async ({ page }) => {
    const sw = join(dirname(state().projA), "web", "sw.js");
    const original = readFileSync(sw, "utf8");
    try {
        await login(page);
        await page.route("**/api/v1/updates/web-release?*", route => route.fulfill({ json: { newer: false, version: "0.1.0" } }));
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
        await page.getByRole("button", { name: "업데이트 확인", exact: true }).hover();
        const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
        const web = panel.getByRole("button", { name: "웹 업데이트 확인" });
        await web.click();
        await expect(panel).toContainText("웹은 최신 버전이에요");
        writeFileSync(sw, `${original}\n// header-update-test\n`);
        await web.click();
        await expect(panel).toBeHidden();
        await expect(page.getByRole("button", { name: "업데이트", exact: true })).toBeVisible();
        expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true);
    } finally {
        writeFileSync(sw, original);
    }
});

test.describe("모바일 업데이트 확인", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("새 웹 버전을 찾으면 확인 팝오버를 닫아 업데이트 안내를 바로 누를 수 있다", async ({ page }) => {
        const sw = join(dirname(state().projA), "web", "sw.js");
        const original = readFileSync(sw, "utf8");
        try {
            await login(page);
            await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
            const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
            const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
            await trigger.tap();
            writeFileSync(sw, `${original}\n// mobile-header-update-test\n`);
            await panel.getByRole("button", { name: "웹 업데이트 확인" }).tap();
            await expect(panel).toBeHidden();
            await expect(trigger).toHaveAttribute("aria-expanded", "false");
            await page.getByRole("button", { name: "업데이트", exact: true }).tap({ trial: true });
            // 확인만으로는 새 버전을 적용하거나 탭을 다시 로드하지 않는다.
            expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true);
        } finally {
            writeFileSync(sw, original);
        }
    });

    test("초록점을 탭하면 화면 안에 두 확인 버튼이 열리고 바깥 탭으로 닫힌다", async ({ page }, info) => {
        await login(page);
        const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
        const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
        await trigger.tap();
        await expect(panel.getByRole("button", { name: "데몬 업데이트 확인" })).toBeEnabled();
        await expect(panel.getByRole("button", { name: "웹 업데이트 확인" })).toBeEnabled();
        await expect(panel).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: info.outputPath("header-updates-390.png") });
        await page.touchscreen.tap(20, 400);
        await expect(panel).toBeHidden();
    });
});
