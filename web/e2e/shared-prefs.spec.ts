import { expect, test } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { apiCall, composerOption, ensureProfile, expectComposerSetting, login, openSettings, runningSendMode, selectChoice, startProjectConversation, state } from "./helpers";

test("한 기기에서 바꾼 정렬·최근 범위·보내기 방식·마지막 모델이 다른 기기에도 바로 적용된다", async ({ page, browser, baseURL }) => {
    test.setTimeout(45_000);
    await ensureProfile();
    const stamp = Date.now();
    const create = (name: string) => apiCall<{ id: string; name: string }>("POST", "/projects", { root_path: mkdtempSync(join(state().projA, `${name}-`)), name: `${name} ${stamp}` });
    const project = await create("공유");
    const model = await apiCall<{ id: string }>("POST", "/model-profiles", { name: `shared-${stamp}`, protocol: "openai", base_url: `http://127.0.0.1:${state().fixturePort}`, model: "fixture-shared" });
    const other = await browser.newContext({ baseURL, viewport: { width: 1400, height: 900 } });
    try {
        await login(page);
        const second = await other.newPage();
        // 새 기기에 남아 있던 옛 값보다 데몬에서 이미 정한 값이 우선한다.
        await second.addInitScript(() => localStorage.setItem("grove.device.prefs", JSON.stringify({ recentWindow: "30m" })));
        const ranges = (target: typeof page) => target.getByRole("region", { name: "최근", exact: true }).getByRole("group", { name: "시간 범위" });
        await ranges(page).getByRole("button", { name: "최근 12시간 범위" }).click();
        await expect(ranges(page).getByRole("button", { name: "최근 12시간 범위" })).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => (await apiCall<{ items: { key: string; effective: unknown }[] }>("GET", "/settings/effective"))
            .items.find((item) => item.key === "display.recent_window")?.effective).toBe("12h");
        await login(second, { keepShared: true });
        await expect(ranges(second).getByRole("button", { name: "최근 12시간 범위" })).toHaveAttribute("aria-pressed", "true");

        await page.getByRole("button", { name: "프로젝트 목록 옵션", exact: true }).click();
        await selectChoice(page.getByRole("combobox", { name: "프로젝트 정렬", exact: true }), "recent");
        await page.keyboard.press("Escape");
        await second.getByRole("button", { name: "프로젝트 목록 옵션", exact: true }).click();
        await expect(second.getByRole("combobox", { name: "프로젝트 정렬", exact: true })).toHaveAttribute("data-selected-value", "recent");
        await second.keyboard.press("Escape");

        const open = async (target: typeof page) => {
            await target.getByTestId("project-row").getByRole("button", { name: project.name, exact: true }).click();
            await startProjectConversation(target.getByTestId("project-view").filter({ visible: true }));
        };
        await open(page);
        await composerOption(page.getByTestId("project-view").filter({ visible: true }), "모델 프로필", model.id);
        await runningSendMode(page, "queue");
        await open(second);
        await expectComposerSetting(second, "모델 프로필", model.id);
        await openSettings(second, "daemon");
        await second.getByLabel("설정 검색", { exact: true }).fill("실행 중 보내기 방식");
        await expect(second.getByTestId("setting-composer.running_send").getByRole("combobox")).toHaveAttribute("data-selected-value", "queue");
    } finally {
        await other.close();
        await apiCall("DELETE", `/model-profiles/${model.id}`);
    }
});
