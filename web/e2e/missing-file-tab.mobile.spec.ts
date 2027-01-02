import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiCall, freshProject, login } from "./helpers";
import type { Layout, Tab } from "../app/state/layout";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

type Project = { id: string; name: string };
const fileTab = (project: Project, path: string): Tab => ({ id: "file-tab", kind: "file", project_id: project.id, resource_id: path, filePath: path, title: path });

async function openSaved(page: Page, project: Project, tabs: Tab[], active: string) {
    const device = `missing-${randomUUID()}`;
    const layout: Layout = { schema: 1, focused_leaf: "L", root: { type: "leaf", id: "L", active_tab: active, tabs } };
    await apiCall("PUT", `/layouts/${device}-narrow`, { expected_revision: 0, layout });
    await page.addInitScript((id) => localStorage.setItem("grove.device.id", id), device);
    await login(page);
    await choose(page, project);
}
async function choose(page: Page, project: Project) {
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByTestId("project-row").getByRole("button", { name: project.name, exact: true }).click();
    await expect(page.getByTestId("mobile-drawer-left")).toBeHidden();
}
const composer = (page: Page) => page.getByTestId("project-view").filter({ visible: true }).getByTestId("composer");

test("대화가 없는 프로젝트는 지워진 파일의 오류 대신 새 대화를 보인다", async ({ page }, info) => {
    const project = await freshProject("missing-file-");
    await openSaved(page, project, [fileTab(project, "gone/old.txt")], "file-tab");
    await expect(composer(page)).toBeVisible();
    await expect(page.getByTestId("files-view")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("missing-file-390.png") });
    await page.reload();
    await expect(composer(page)).toBeVisible();
    await expect(page.getByTestId("files-view")).toHaveCount(0);
});

test("마지막 대화를 닫아 지워진 파일 탭이 나와도 새 대화를 보인다", async ({ page }) => {
    const project = await freshProject("missing-last-");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "마지막 대화" });
    await openSaved(page, project, [fileTab(project, "old.txt"),
        { id: "chat-tab", kind: "session", project_id: project.id, resource_id: session.id, title: "마지막 대화" }], "chat-tab");
    await expect(page.locator(`[data-testid="session-view"][data-session="${session.id}"]`)).toBeVisible();
    await page.getByRole("button", { name: "열린 세션", exact: true }).click();
    await page.getByTestId("mobile-drawer-right").getByRole("button", { name: "마지막 대화 탭 닫기", exact: true }).click();
    await expect(composer(page)).toBeVisible();
    await expect(page.getByTestId("files-view")).toHaveCount(0);
});

test("남아 있는 파일은 그대로 열고, 저장하지 않은 편집이 있으면 파일이 지워져도 사본을 보인다", async ({ page }) => {
    const project = await freshProject("missing-draft-");
    const { root_path } = await apiCall<{ root_path: string }>("GET", `/projects/${project.id}`);
    writeFileSync(join(root_path, "note.txt"), "원문\n");
    await openSaved(page, project, [fileTab(project, "note.txt")], "file-tab");
    const area = page.getByTestId("files-view").getByLabel("파일 내용");
    await expect(area).toHaveValue("원문\n");
    await area.fill("저장 전 편집");
    await expect(page.getByText("● 저장 안 됨", { exact: true })).toBeVisible();
    rmSync(join(root_path, "note.txt"));
    page.on("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await expect(page.getByLabel("복구용 편집 사본")).toHaveValue("저장 전 편집");
});
