import { expect, test, type Page } from "@playwright/test";
import { apiCall, ensureProjects, login } from "./helpers";

const center = async (page: Page) => {
    const box = (await page.getByTestId("conn").locator("[role=img]").boundingBox())!;
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
};

for (const [name, width, prefs, collapsed] of [
    ["사이드바", 1400, {}, false], ["접은 사이드바", 1400, {}, true],
    ["세로 모드", 1400, { navigationLayout: "portrait" }, false], ["모바일", 390, {}, false],
] as const) {
    test(`상태 점은 연결 중·끊김·정상에서 같은 자리에 있다 (${name})`, async ({ page }, info) => {
        const { a } = await ensureProjects();
        const titles = [1, 2].map((n) => `상태 점 ${name} ${n}`);
        for (const title of titles) {
            const s = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: s.id });
        }
        await page.setViewportSize({ width, height: 844 });
        await page.addInitScript((value) => localStorage.setItem("grove.device.prefs", JSON.stringify(value)), prefs);
        let mode: "pass" | "hold" | "fail" = "pass";
        await page.route("**/api/v1/events?**", (route) => mode === "pass" ? route.continue() : mode === "fail" ? route.abort("connectionrefused") : undefined);
        const settle = async () => {
            if (collapsed) await page.getByTestId("sidebar").getByRole("button", { name: /사이드바/ }).first().click();
            await page.waitForTimeout(400);
        };
        await login(page);
        const dot = page.getByTestId("conn");
        await expect(dot).toHaveText("연결됨");
        await settle();
        const live = await center(page);
        // 새로 열면 이벤트 응답을 기다리는 동안 노란 점이 보인다.
        mode = "hold";
        await page.reload();
        await expect(dot).toHaveAttribute("data-color", "warning");
        await settle();
        const waiting = await center(page);
        await page.screenshot({ path: info.outputPath("waiting.png") });
        mode = "fail";
        await page.reload();
        await expect(dot).toHaveAttribute("data-color", "error");
        await settle();
        const failed = await center(page);
        await page.screenshot({ path: info.outputPath("failed.png") });
        expect(waiting).toEqual(live);
        expect(failed).toEqual(live);
        mode = "pass";
        await dot.getByRole("button", { name: "지금 재연결" }).click();
        await expect(dot).toHaveText("연결됨");
        expect(await center(page)).toEqual(live);
    });
}
