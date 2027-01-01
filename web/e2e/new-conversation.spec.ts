import { expect, test } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { dirname, join } from "node:path";
import { activateMobileTab, apiCall, composerOption, ensureProfile, login, state } from "./helpers";

for (const width of [390, 1280]) {
    const narrow = width < 760;
    test.describe(`새 대화 하나만 유지 ${width}px`, () => {
        test.use({ viewport: { width, height: 844 }, isMobile: narrow, hasTouch: narrow });

        test("여러 번 눌러도 하나만 열고, 입력 없이 떠난 새 대화만 닫는다", async ({ page }, info) => {
            await ensureProfile();
            const create = (prefix: string) => apiCall<{ id: string; name: string }>("POST", "/projects", {
                root_path: mkdtempSync(join(dirname(state().projA), prefix)),
            });
            const project = await create("one-draft-"), other = await create("one-draft-other-");
            const session = async (id: string, title: string) => {
                const created = await apiCall<{ id: string }>("POST", `/projects/${id}/sessions`, { title });
                await apiCall("POST", "/recent/touch", { kind: "session", project_id: id, resource_id: created.id });
            };
            const [first, outside] = [`기존 대화 ${project.id}`, `다른 대화 ${other.id}`];
            await session(project.id, first);
            await session(other.id, outside);
            await login(page);
            const recent = async (title: string) => {
                if (narrow) await page.getByRole("button", { name: "사이드바", exact: true }).click();
                await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title, exact: true }).click();
                if (narrow) await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", false);
                await expect(page.getByTestId("session-view").filter({ visible: true })).toBeVisible();
            };
            const plus = narrow ? page.getByRole("banner").getByRole("button", { name: "새 대화", exact: true })
                : page.getByRole("button", { name: "새 대화 탭", exact: true }).filter({ visible: true });
            const input = page.getByTestId("project-view").filter({ visible: true }).getByLabel("메시지 입력", { exact: true });
            const drawer = page.getByTestId("mobile-drawer-right");
            const drafts = async (count: number) => {
                if (!narrow) return expect(page.getByTestId("tab-title").filter({ visible: true, hasText: "새 대화" })).toHaveCount(count);
                await page.getByRole("button", { name: "열린 세션", exact: true }).click();
                await expect(drawer.getByRole("button", { name: first, exact: true })).toBeVisible();
                await expect(drawer.getByRole("button", { name: "새 대화", exact: true })).toHaveCount(count);
                await page.keyboard.press("Escape");
                await expect(drawer).toHaveJSProperty("open", false);
            };
            const back = async (title: string) => narrow ? activateMobileTab(page, title)
                : page.getByTestId("tab-title").filter({ visible: true, hasText: title }).click();

            await recent(first);
            await plus.click();
            await expect(input).toBeFocused();
            await plus.click();
            await expect(input).toBeFocused();
            await drafts(1);
            // 같은 프로젝트의 세션으로 옮기면 빈 새 대화가 닫힌다.
            await back(first);
            await drafts(0);
            // 다른 프로젝트의 세션으로 옮겨도 같다.
            await plus.click();
            await expect(input).toBeVisible();
            await recent(outside);
            await recent(first);
            await drafts(0);
            // 쓰던 글이 있으면 어디로 옮겨도 남고, 다시 만들기를 눌러도 그 입력으로 돌아온다.
            await plus.click();
            await input.fill("쓰던 글");
            await back(first);
            await drafts(1);
            await recent(outside);
            await recent(first);
            await drafts(1);
            await plus.click();
            await expect(input).toHaveValue("쓰던 글");
            await drafts(1);

            // 전송이 끝나기 전에 떠나도 만들어진 대화가 그 탭을 이어받는다.
            await composerOption(page.getByTestId("project-view").filter({ visible: true }), "보내기 방식", "save");
            let release!: () => void;
            const gate = new Promise<void>((resolve) => { release = resolve; });
            await page.route(`**/api/v1/projects/${project.id}/sessions`, async (route) => {
                if (route.request().method() === "POST") await gate;
                await route.continue();
            });
            await input.fill("떠난 뒤 만들어질 대화");
            await page.getByTestId("project-view").filter({ visible: true }).getByRole("button", { name: "보내기", exact: true }).click();
            await back(first);
            await drafts(1);
            release();
            if (narrow) await page.getByRole("button", { name: "열린 세션", exact: true }).click();
            const created = narrow ? drawer.getByTestId("mobile-open-tab") : page.getByRole("tab").filter({ visible: true });
            await expect(created.filter({ hasText: "떠난 뒤 만들어질 대화" })).toHaveCount(1);
            await expect(created.filter({ hasText: "새 대화" })).toHaveCount(0);
            if (narrow) await expect(created.first()).toContainText("떠난 뒤 만들어질 대화");
            await page.screenshot({ path: info.outputPath(`new-conversation-${width}.png`) });
        });
    });
}
