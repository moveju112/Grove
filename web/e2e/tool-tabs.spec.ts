import { expect, test } from "@playwright/test";
import { apiCall, expectToolTabsFit, freshProject, login, openTool, sessionView } from "./helpers";

// 도구 패널의 탭은 어느 폭에서도 가로로 넘기지 않고 모두 보인다. 진행 중 배지가 붙어도 같다.
for (const width of [1400, 390, 360]) {
    test.describe(`${width}px 도구 패널 탭`, () => {
        test.use({ viewport: { width, height: 844 }, isMobile: width < 760, hasTouch: width < 760, reducedMotion: "reduce" });

        test("대화 도구의 탭이 잘리지 않고 모두 보인다", async ({ page }, info) => {
            const project = await freshProject("tool-tabs-");
            const title = `도구 탭 ${Date.now()}`;
            const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title });
            await apiCall("POST", `/sessions/${session.id}/messages`, { text: "탭 줄 확인" });
            const task = await apiCall<{ id: string }>("POST", `/sessions/${session.id}/tasks`, { command: "sleep 30" });
            try {
                await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
                await login(page);
                if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
                await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title }).click();
                const view = sessionView(page, session.id);
                await expect(view).toBeVisible();

                // 맨 끝에서 두 번째 탭을 골라도 양끝 탭이 잘리지 않는다.
                await openTool(view, "찾기");
                const tabs = view.getByTestId("tool-dock").getByRole("tablist", { name: "대화 도구" }).getByRole("tab");
                await expect(tabs).toHaveCount(8);
                await expect(tabs.filter({ hasText: "작업" }).getByLabel("진행 중 1개")).toBeVisible();
                for (const name of ["변경", "대화"]) await expect(tabs.filter({ hasText: name })).toBeInViewport({ ratio: 1 });
                await expectToolTabsFit(view, width < 760);
                await page.screenshot({ path: info.outputPath(`tool-tabs-${width}.png`) });

                // 줄바꿈한 탭도 한 번 눌러 전환한다.
                await openTool(view, "변경");
                await expectToolTabsFit(view, width < 760);
            } finally {
                await apiCall("POST", `/tasks/${task.id}/cancel`);
            }
        });
    });
}
