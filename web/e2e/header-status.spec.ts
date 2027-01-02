import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { apiCall, freshProject, login, openTool, setWorkspaceTabs, state } from "./helpers";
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

test("초록점 호버로 메뉴를 열고, 눌렀을 때만 데몬 업데이트를 확인한다", async ({ page }) => {
    const checks: string[] = [];
    page.on("request", (request) => {
        if (request.method() === "POST" && request.url().endsWith("/updates/check")) checks.push(request.url());
    });
    await login(page);
    const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
    const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.hover();
    const daemon = panel.getByRole("button", { name: "데몬 업데이트 확인" });
    await expect(daemon).toBeEnabled();
    await daemon.hover();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(checks).toHaveLength(0);
    await daemon.click();
    await expect(panel).toContainText("데몬 업데이트 소스가 준비되지 않았어요");
    expect(checks).toHaveLength(1);
    const result = await apiCall<ServerUpdateStatus>("GET", "/updates/settings");
    expect(result.last_check?.error).toBe("local_source_unavailable");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await trigger.press("Enter");
    await expect(daemon).toBeEnabled();
    await page.keyboard.press("Tab");
    await expect(daemon).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
});

test("마우스를 움직이지 않았는데 도구 패널이 닫히며 드러난 초록점은 메뉴를 열지 않는다", async ({ page }) => {
    const project = await freshProject("header-hover-");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "초록점 가림" });
    await setWorkspaceTabs(project.id, { schema: 1, focused_leaf: "main", root: { type: "leaf", id: "main", active_tab: "session",
        tabs: [{ id: "session", kind: "session", project_id: project.id, resource_id: session.id, title: "초록점 가림" }] } });
    // 도구 패널과 초록점이 겹치는 배치는 상단 바가 있는 세로 모드다.
    await page.addInitScript(() => localStorage.setItem("grove.device.prefs", JSON.stringify({ navigationLayout: "portrait" })));
    await login(page);
    const pane = page.getByTestId("pane").filter({ visible: true });
    await openTool(pane, "파일");
    const trigger = page.getByRole("button", { name: "업데이트 확인", exact: true });
    const panel = page.getByRole("dialog", { name: "업데이트 확인", exact: true });
    // 창 크기와 상관없이 닫기 버튼 바로 밑에 초록점이 오게 해 겹친 배치를 만든다.
    const close = pane.getByRole("button", { name: "도구 패널 닫기", exact: true });
    const [dot, button] = await Promise.all([trigger.boundingBox(), close.boundingBox()]);
    const x = Math.max(dot!.x, button!.x) + 4;
    const y = Math.max(dot!.y, button!.y) + 4;
    expect(x).toBeLessThan(Math.min(dot!.x + dot!.width, button!.x + button!.width));
    expect(y).toBeLessThan(Math.min(dot!.y + dot!.height, button!.y + button!.height));
    await page.mouse.click(x, y);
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
