import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiCall, closeMobileSidebar, composerOption, ensureProfile, ensureProjects, expectToolTabsFit, freshProject, login, openTool, startProjectConversation, toolDock, toolTrigger } from "./helpers";

for (const width of [390, 1528]) {
    test.describe(`${width}px 작업 화면`, () => {
        test.use({ viewport: { width, height: 900 }, isMobile: width < 760, hasTouch: width < 760, colorScheme: "dark" });

        test("프로젝트 도구를 탭으로 전환해도 초안과 편집 중인 스크립트를 유지한다", async ({ page }, info) => {
            const a = await freshProject("workbench-");
            await ensureProfile();
            const projectData = await apiCall<{ root_path: string }>("GET", `/projects/${a.id}`);
            const filename = `dock-buffer-${width}.txt`;
            writeFileSync(join(projectData.root_path, filename), "저장된 파일");
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByTestId("project-row").getByRole("button", { name: a.name, exact: true }).click();
            if (width < 760) await closeMobileSidebar(page);
            const project = page.getByTestId("project-view").filter({ visible: true });
            await startProjectConversation(project);
            const input = project.getByLabel("메시지 입력", { exact: true });
            await input.fill("아직 보내지 않은 초안");
            await expect(project.getByText("드래그가 안 되면", { exact: false })).toHaveCount(0);
            await expect(project.getByText("일반 첨부에는 파일 시스템 접근 API가 필요하지 않습니다.", { exact: false })).toHaveCount(0);
            await expect(toolDock(project).getByTestId("project-scripts")).toBeHidden();
            // 본문의 중복 생성·더보기 버튼은 없고, 도구는 pane당 버튼 하나로 연다.
            const trigger = toolTrigger(project);
            await expect(project.getByRole("button", { name: "새 대화", exact: true })).toHaveCount(0);
            await expect(project.getByRole("button", { name: "프로젝트 작업", exact: true })).toHaveCount(0);
            if (width > 760) {
                const pane = project.locator("xpath=ancestor::*[@data-testid='pane'][1]");
                await expect(pane.getByTestId("pane-tab-actions").getByRole("button", { name: "도구 패널", exact: true })).toBeVisible();
                await expect(project.getByRole("button", { name: "도구 패널", exact: true })).toHaveCount(0);
            }
            const dock = toolDock(project);
            await expect(dock.getByRole("tablist", { name: "프로젝트 도구" })).toBeHidden();
            await expect(trigger).toHaveAttribute("aria-expanded", "false");
            await trigger.click();
            await expect(trigger).toHaveAttribute("aria-expanded", "true");
            await dock.getByRole("tab", { name: "파일", exact: true }).click();
            const files = dock.getByTestId("files-view");
            await files.getByRole("button", { name: filename, exact: true }).click();
            await files.getByLabel("파일 내용", { exact: true }).fill("아직 저장하지 않은 파일");
            await dock.getByRole("tab", { name: "스크립트", exact: true }).click();
            await expect(files.getByTestId("file-watch-status")).toContainText("변경 확인 일시정지");
            const scripts = dock.getByTestId("project-scripts");
            await scripts.getByRole("button", { name: "script 추가", exact: true }).click();
            await scripts.getByLabel("script 이름", { exact: true }).fill("미저장 스크립트");
            for (const name of ["프로젝트", "휴지통", "예약"]) {
                await expect(dock.getByRole("tab", { name, exact: true })).toHaveCount(0);
            }
            for (const name of ["변경", "터미널", "파일", "워크스페이스", "스크립트"]) {
                const tab = dock.getByRole("tab", { name, exact: true });
                await tab.click();
                await expect(tab).toHaveAttribute("aria-selected", "true");
                await expect(dock.getByRole("tabpanel")).toHaveCount(1);
            }
            await expect(scripts.getByLabel("script 이름", { exact: true })).toHaveValue("미저장 스크립트");
            await expect(files.getByLabel("파일 내용", { exact: true })).toHaveValue("아직 저장하지 않은 파일");
            await dock.getByRole("button", { name: "도구 패널 닫기", exact: true }).click();
            await expect(trigger).toBeFocused();
            await expect(input).toHaveValue("아직 보내지 않은 초안");
            // 다시 열면 마지막 도구로 돌아간다.
            await trigger.click();
            await expect(dock.getByRole("tab", { name: "스크립트", exact: true })).toHaveAttribute("aria-selected", "true");
            await dock.getByRole("tab", { name: "변경", exact: true }).click();
            await dock.getByRole("tab", { name: "변경", exact: true }).focus();
            await page.keyboard.press("ArrowRight");
            await expect(dock.getByRole("tab", { name: "터미널", exact: true })).toHaveAttribute("aria-selected", "true");
            await dock.getByRole("button", { name: "도구 패널 닫기", exact: true }).click();
            await page.screenshot({ path: info.outputPath("project.png") });
            await openTool(project, "변경");
            await expectToolTabsFit(project, width < 760);
            await page.screenshot({ path: info.outputPath("project-tools.png") });
            const geometry = await project.evaluate((el) => ({
                width: el.closest('[data-testid="pane-body"]')!.clientWidth,
                scroll: el.closest('[data-testid="pane-body"]')!.scrollWidth,
                viewport: innerWidth, document: document.documentElement.scrollWidth,
                rect: el.getBoundingClientRect().toJSON(),
                overflow: [...el.querySelectorAll<HTMLElement>("*")].filter((node) => {
                    const rect = node.getBoundingClientRect();
                    return rect.width > 0 && rect.right > el.getBoundingClientRect().right + 1;
                }).slice(0, 8).map((node) => ({ tag: node.tagName, role: node.getAttribute("role"), testId: node.dataset.testid, rect: node.getBoundingClientRect().toJSON(), position: getComputedStyle(node).position })),
            }));
            expect(geometry.scroll, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.width + 1);
            expect(geometry.document).toBeLessThanOrEqual(geometry.viewport);
        });

        test("입력 옵션·첨부 버튼과 도구 패널이 키보드·터치로 동작한다", async ({ page }, info) => {
            const { a } = await ensureProjects();
            const title = `작업 화면 ${width} ${Date.now()}`;
            const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
            await apiCall("POST", `/sessions/${session.id}/messages`, { text: "작업 화면 확인" });
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).click();
            if (width < 760) await closeMobileSidebar(page);
            const view = page.getByTestId("session-view").filter({ visible: true });
            await composerOption(view, "보내기 방식", "save");
            await page.keyboard.press("Escape");
            await view.getByLabel("메시지 입력", { exact: true }).fill("새 메시지");
            await view.getByRole("button", { name: "보내기", exact: true }).click();
            await expect(view.getByTestId("msg-user").last()).toContainText("새 메시지");
            const chooser = page.waitForEvent("filechooser");
            await view.getByRole("button", { name: "파일 첨부", exact: true }).click();
            await (await chooser).setFiles({ name: "example.txt", mimeType: "text/plain", buffer: Buffer.from("첨부 확인") });
            await expect(view.getByLabel("선택한 첨부파일")).toContainText("example.txt");
            await openTool(view, "작업");
            await expect(toolDock(view).getByTestId("tasks-panel")).toBeVisible();
            await page.screenshot({ path: info.outputPath("session-tools.png") });
            await toolDock(view).getByRole("button", { name: "도구 패널 닫기", exact: true }).click();
            await expect(toolDock(view)).toBeHidden();
            await expect(toolTrigger(view)).toBeFocused();
        });
    });
}
