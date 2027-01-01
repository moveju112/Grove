import { expect, test } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, ensureProfile, ensureProjects, login, openSettings, script, sessionView } from "./helpers";

test.use({ storageState: { cookies: [], origins: [] } });

test("먹의 모바일은 상단에 대화 제목·도구·열린 세션만 두고 새 대화와 닫기를 서랍으로 옮긴다", async ({ page }) => {
    const { a } = await ensureProjects();
    const profile = await ensureProfile();
    const title = "먹 모바일의 아주 길어서 한 줄에 다 들어가지 않는 대화 제목";
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await script({ marker: title, frames: frames.text(["먹 모바일 답변"]) });
    await apiCall("POST", `/sessions/${session.id}/turns`, { profile_id: profile, text: title, tools: false });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    await login(page);
    const bar = page.getByRole("banner");
    const menu = page.getByRole("button", { name: "사이드바", exact: true });
    await menu.click();
    const left = page.getByTestId("mobile-drawer-left");
    await left.locator(`[data-session="${session.id}"]`).getByRole("button").first().click();
    await expect(left).toBeHidden();
    const view = sessionView(page, session.id);
    await expect(view.getByTestId("msg-assistant")).toContainText("먹 모바일 답변");

    await expect(bar.getByTestId("navigation-context").locator('[aria-current="page"]')).toHaveText(title);
    await expect(bar.getByTestId("navigation-context")).toContainText(a.name);
    for (const name of ["새 대화", "현재 탭 닫기"]) await expect(bar.getByRole("button", { name, exact: true })).toHaveCount(0);
    const box = (await bar.boundingBox())!;
    for (const name of ["도구 패널", "열린 세션"]) {
        const button = (await bar.getByRole("button", { name, exact: true }).boundingBox())!;
        expect(button.width).toBeGreaterThanOrEqual(32);
        expect(button.y).toBeGreaterThanOrEqual(box.y);
        expect(button.y + button.height).toBeLessThanOrEqual(box.y + box.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);

    await bar.getByRole("button", { name: "도구 패널", exact: true }).click();
    await page.getByRole("button", { name: "도구 패널 닫기", exact: true }).click();
    await expect(bar.getByRole("button", { name: "도구 패널", exact: true })).toBeFocused();
    await bar.getByRole("button", { name: "열린 세션", exact: true }).click();
    await expect(page.getByTestId("mobile-drawer-right").getByRole("button", { name: `${title} 탭 닫기`, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "열린 세션 닫기", exact: true }).click();

    await menu.click();
    await left.getByRole("button", { name: "새 대화", exact: true }).click();
    await expect(left).toBeHidden();
    await expect(bar.getByTestId("navigation-context").locator('[aria-current="page"]')).toHaveText("새 대화");
    await expect(bar.getByRole("button", { name: "도구 패널", exact: true })).toHaveCount(1);
    await expect(page.getByLabel("메시지 입력", { exact: true }).filter({ visible: true })).toBeFocused();
});

test("먹의 모바일 설정은 이름과 값을 한 줄에 둔다", async ({ page }) => {
    await login(page);
    await openSettings(page, "local");
    for (const id of ["theme", "design", "navigation-layout", "enter", "terminal-paste", "running-send", "sidebar-usage"]) {
        const group = page.getByTestId(`setting-${id}`);
        const heading = (await group.getByRole("heading").boundingBox())!;
        const value = (await group.getByRole("combobox").boundingBox())!;
        expect(value.x, id).toBeGreaterThan(heading.x);
        expect(value.y, id).toBeLessThan(heading.y + heading.height);
        expect(heading.y, id).toBeLessThan(value.y + value.height);
    }
    await expect(page.getByTestId("settings-body").getByText("이 기기", { exact: true }).filter({ visible: true })).toHaveCount(0);
});
