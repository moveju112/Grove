import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { frames } from "./fixture";
import { apiCall, composerOption, ensureProfile, freshProject, hideOtherRecents, login, openProjectFiles, script, sessionView } from "./helpers";

/// 우클릭하고, 모든 처리가 끝난 뒤 브라우저 기본 메뉴가 막혔는지 돌려준다.
async function rightClick(page: Page, target: Locator, position?: { x: number; y: number }) {
    await target.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
        const result = window as unknown as { __prevented?: boolean };
        delete result.__prevented;
        window.addEventListener("contextmenu", (event) => { result.__prevented = event.defaultPrevented; }, { once: true });
    });
    await target.click({ button: "right", position });
    return page.evaluate(() => (window as unknown as { __prevented?: boolean }).__prevented);
}

const shot = async (page: Page, name: string) => {
    if (process.env.CONTEXT_MENU_SHOTS) await page.screenshot({ path: join(process.env.CONTEXT_MENU_SHOTS, `${name}.png`) });
};

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

for (const [design, name] of [["current", "현재"], ["ink", "먹"]] as const) test.describe(`${name} 디자인`, () => {
    test.use({ storageState: { cookies: [], origins: [{ origin: "http://127.0.0.1:17741", localStorage: [{ name: "grove.device.prefs", value: JSON.stringify({ design }) }] }] } });

    test(`우클릭하면 항목은 Grove 메뉴, 글·입력·링크는 브라우저 메뉴를 열고 버튼과 빈 곳은 아무것도 열지 않는다`, async ({ page }) => {
        const project = await freshProject("context-menu-");
        await ensureProfile();
        writeFileSync(join(project.root_path, "note.txt"), "메모");
        mkdirSync(join(project.root_path, "docs"));
        const folder = await apiCall<{ id: string; name: string }>("POST", "/project-folders", { name: `우클릭 폴더 ${Date.now()}` });
        const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "우클릭 대화" });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
        await login(page);

        // ⋯가 있는 행은 같은 메뉴를 연다.
        const projectRow = page.getByTestId("project-row").filter({ hasText: project.name });
        expect(await rightClick(page, projectRow.getByRole("button", { name: project.name, exact: true }))).toBe(true);
        const projectMenu = page.getByRole("dialog", { name: `${project.name} 메뉴`, exact: true });
        await expect(projectMenu.getByRole("button", { name: "보관", exact: true })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(projectMenu).toBeHidden();
        const folderRow = page.getByTestId("project-folder").filter({ hasText: folder.name });
        expect(await rightClick(page, folderRow.getByRole("button", { name: folder.name, exact: true }))).toBe(true);
        await expect(page.getByRole("button", { name: "폴더 삭제", exact: true })).toBeVisible();
        await shot(page, "folder");
        await page.keyboard.press("Escape");

        // 최근 행과 탭은 누른 자리에 작은 메뉴를 연다.
        const recent = page.getByTestId("recent-item").filter({ hasText: "우클릭 대화" });
        await recent.getByRole("button").first().click();
        const view = sessionView(page, session.id);
        const answer = ["첫 문단입니다.", "", "[문서](https://example.com/doc)"].join("\n");
        await script({ frames: frames.text([answer]) });
        await composerOption(view, "보내기 방식", "model");
        await view.getByLabel("메시지 입력").fill("답해");
        await view.getByRole("button", { name: "보내기", exact: true }).click();
        const message = view.getByTestId("msg-assistant").last();
        await expect(message.getByText("첫 문단입니다.")).toBeVisible({ timeout: 15_000 });

        const tab = page.getByTestId("tab-title").filter({ hasText: "우클릭 대화" });
        expect(await rightClick(page, tab, { x: 20, y: 10 })).toBe(true);
        const close = page.getByRole("menuitem", { name: "탭 닫기", exact: true });
        await expect(close).toBeVisible();
        const at = (await tab.boundingBox())!, menu = (await close.boundingBox())!;
        expect(Math.abs(menu.x - at.x - 20)).toBeLessThan(24);
        expect(menu.y - at.y).toBeLessThan(40);
        await shot(page, "tab");
        // 메뉴가 열린 채 다른 항목을 우클릭하면 그 항목의 메뉴로 바뀐다.
        expect(await rightClick(page, recent.getByRole("button").first())).toBe(true);
        const hide = page.getByRole("menuitem", { name: "최근에서 숨기기", exact: true });
        await expect(hide).toBeVisible();
        await expect(close).toHaveCount(0);
        await shot(page, `recent-${design}`);
        await page.keyboard.press("Escape");
        await expect(hide).toBeHidden();

        // 글·링크·입력은 브라우저 메뉴, 글 옆 빈 곳과 버튼은 아무것도 열지 않는다.
        const text = message.getByText("첫 문단입니다.");
        expect(await rightClick(page, text, { x: 12, y: 10 })).toBe(false);
        expect(await rightClick(page, message.getByRole("link", { name: "문서" }))).toBe(false);
        expect(await rightClick(page, view.getByLabel("메시지 입력"))).toBe(false);
        const width = (await text.boundingBox())!.width;
        expect(width).toBeGreaterThan(200);
        expect(await rightClick(page, text, { x: width - 8, y: 10 })).toBe(true);
        expect(await rightClick(page, page.getByRole("button", { name: "새 대화 탭", exact: true }))).toBe(true);
        expect(await rightClick(page, page.getByTestId("project-list-heading"))).toBe(true);
        if (design === "ink") {
            expect(await rightClick(page, page.locator('[data-ui="new-chat"]'))).toBe(true);
            expect(await rightClick(page, page.locator('[data-ui="brand"]').getByText("Grove", { exact: true }))).toBe(true);
        }
        await expect(page.getByRole("menu").filter({ visible: true })).toHaveCount(0);

        // 메뉴의 동작은 기존 버튼과 같다.
        await rightClick(page, tab);
        await close.click();
        await expect(tab).toHaveCount(0);

        await projectRow.getByRole("button", { name: project.name, exact: true }).click();
        await openProjectFiles(page);
        const file = page.getByTestId("file-row").filter({ hasText: "note.txt" });
        expect(await rightClick(page, file.getByRole("button", { name: "note.txt", exact: true }))).toBe(true);
        await expect(page.getByRole("button", { name: "이름 바꾸기", exact: true })).toBeVisible();
        await shot(page, "file");
    });

    test(`접은 사이드바의 아이콘도 우클릭하면 같은 동작을 연다`, async ({ page }) => {
        const project = await freshProject("context-rail-");
        const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "레일 대화" });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
        await hideOtherRecents(session.id);
        await login(page);
        await page.getByRole("button", { name: "사이드바", exact: true }).click();
        const rail = page.getByTestId("sidebar-rail");
        const icon = rail.getByTestId("rail-projects").getByRole("button", { name: project.name, exact: true });
        expect(await rightClick(page, icon)).toBe(true);
        await expect(page.getByRole("menuitem")).toHaveText(["이름 변경", "아이콘 변경", "기록", "보관"]);
        await shot(page, "rail");
        await page.getByRole("menuitem", { name: "이름 변경", exact: true }).click();
        await expect(page.getByRole("dialog").filter({ visible: true }).getByRole("textbox")).toHaveValue(project.name);
        await page.keyboard.press("Escape");
        const item = rail.getByTestId("rail-recent-item").and(page.locator(`[data-session="${session.id}"]`));
        expect(await rightClick(page, item)).toBe(true);
        await page.getByRole("menuitem", { name: "최근에서 숨기기", exact: true }).click();
        await expect(item).toHaveCount(0);
    });

    test(`좁은 창의 상단 바와 서랍 제목은 메뉴를 열지 않고 최근 행은 같은 메뉴를 연다`, async ({ page }) => {
        const project = await freshProject("context-narrow-");
        const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "좁은 창 대화" });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
        await hideOtherRecents(session.id);
        await page.setViewportSize({ width: 390, height: 844 });
        await login(page);
        const menu = page.getByRole("button", { name: "사이드바", exact: true });
        await menu.click();
        const drawer = page.getByTestId("mobile-drawer-left");
        const recent = drawer.getByTestId("recent-item");
        expect(await rightClick(page, drawer.getByTestId("mobile-drawer-header").getByText(design === "ink" ? "Grove" : "탐색 메뉴", { exact: true }))).toBe(true);
        expect(await rightClick(page, recent.getByRole("button").first())).toBe(true);
        const hide = page.getByRole("menuitem", { name: "최근에서 숨기기", exact: true });
        await expect(hide).toBeVisible();
        await shot(page, `narrow-${design}`);
        await page.keyboard.press("Escape");
        await expect(hide).toBeHidden();
        await recent.getByRole("button").first().click();
        await expect(drawer).toBeHidden();
        await expect(sessionView(page, session.id)).toBeVisible();
        expect(await rightClick(page, page.getByTestId("navigation-context"))).toBe(true);
    });
});
