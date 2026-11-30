import { expect, test } from "@playwright/test";
import { apiCall, composerOption, ensureProjects, expectComposerSetting, login, openDetails, profileAction, script, selectChoice, sessionView, state } from "./helpers";
import { frames } from "./fixture";

test("수동 endpoint 프로필의 목록에서 모델을 선택하고 비활성화해도 선택·초안을 보존하며 재활성화 후 실행한다", async ({ page, browser }) => {
    const name = `zz catalog management ${Date.now()}`;
    const base = `http://127.0.0.1:${state().fixturePort}/v1`;
    const before = (await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as unknown[]).length;
    await login(page);
    await page.getByTestId("sidebar").getByRole("button", { name: "설정", exact: true }).click();
    await page.getByRole("tab", { name: "데몬 설정", exact: true }).click();
    await page.getByLabel("설정 검색").fill("프로필");
    const form = page.locator("form").filter({ has: page.getByLabel("프로필 이름") });
    await form.getByLabel("프로필 이름").fill(name);
    await form.getByLabel("Base URL").fill(base);
    await form.getByLabel("모델", { exact: true }).fill("manual-start");
    await form.getByRole("button", { name: "추가", exact: true }).click();
    const row = page.getByTestId("model-profile").filter({ hasText: name });
    await openDetails(row);
    await expect(row.getByRole("dialog")).toContainText(base);
    await row.getByRole("dialog").getByRole("button", { name: "닫기", exact: true }).click();
    await row.getByRole("button", { name: "모델 목록 새로고침" }).click();
    await expect(row.getByRole("combobox", { name: `${name} 공급자 모델`, exact: true })).toBeEnabled();
    await selectChoice(row.getByLabel(`${name} 공급자 모델`), "fixture-model");
    await expect(row.getByTestId("profile-model")).toHaveText("fixture-model");
    await expect(row.getByRole("status").filter({ hasText: "프로필이 변경됐으니 목록을 다시 조회하세요." })).toBeVisible();
    await page.route("**/api/v1/model-profiles/*/models", (route) => route.fulfill({
        status: 502, contentType: "application/json", body: JSON.stringify({ error: { code: "catalog_invalid", message: "fixture catalog failure" } }),
    }));
    await row.getByRole("button", { name: "모델 목록 새로고침" }).click();
    await expect(row.getByRole("alert")).toContainText("마지막 조회 목록 보존");
    await page.unroute("**/api/v1/model-profiles/*/models");
    await row.getByRole("button", { name: "모델 목록 새로고침" }).click();
    await expect(row.getByRole("combobox", { name: `${name} 공급자 모델`, exact: true })).toBeEnabled();
    expect((await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as unknown[]).length).toBe(before);
    const profiles = await apiCall<{ id: string; name: string }[]>("GET", "/model-profiles");
    const profile = profiles.find((profile) => profile.name === name)!;
    const { a } = await ensureProjects();
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title: name });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    const context = await browser.newContext();
    try {
        const app = await context.newPage();
        await login(app);
        await app.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(name) }).click();
        const view = sessionView(app, session.id);
        await composerOption(view, "보내기 방식", "model");
        await composerOption(view, "모델 프로필", profile.id);
        await view.getByLabel("메시지 입력").fill("catalog user prompt");
        await profileAction(row, "비활성화");
        await row.getByRole("button", { name: `${name} 관리`, exact: true }).click();
        await expect(page.getByRole("group", { name: `${name} 관리`, exact: true }).getByRole("button", { name: "활성화", exact: true })).toBeVisible();
        await expect(view.getByTestId("profile-disabled")).toBeVisible();
        await expectComposerSetting(view, "모델 프로필", profile.id);
        await expect(view.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
        await expect(view.getByLabel("메시지 입력")).toHaveValue("catalog user prompt");
        await profileAction(row, "활성화");
        await expect(view.getByTestId("profile-disabled")).toHaveCount(0);
        await expectComposerSetting(view, "모델 프로필", profile.id);
        await expect(view.getByRole("button", { name: "보내기", exact: true })).toBeEnabled();
        await script({ frames: frames.text(["catalog reply"]) });
        await view.getByRole("button", { name: "보내기", exact: true }).click();
        await expect(view.getByTestId("msg-assistant").last()).toContainText("catalog reply");
        await expect(view.getByTestId("turn-status")).toHaveCount(0);
        await apiCall("DELETE", `/model-profiles/${profile.id}`);
    } finally {
        await context.close();
    }
});
