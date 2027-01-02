import { expect, test } from "@playwright/test";
import { apiCall, ensureProjects, login } from "./helpers";

test("시각은 기본 형식으로 고정하고 예전 기기에 남은 표시 설정은 따르지 않는다", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("grove.device.prefs", JSON.stringify({ clock: "24h", timeStyle: "relative" })));
    const { a } = await ensureProjects();
    const title = `시간 표시 ${Date.now()}`;
    await apiCall("POST", `/projects/${a.id}/sessions`, { title });
    await login(page);
    await page.getByTestId("project-row").filter({ hasText: a.name }).getByRole("button", { name: "프로젝트 메뉴", exact: true }).click();
    await page.getByRole("dialog", { name: `${a.name} 메뉴`, exact: true }).getByRole("button", { name: "기록", exact: true }).click();
    const time = page.getByRole("listitem").filter({ hasText: title }).getByTestId("session-updated").locator("time");
    await expect(time).toHaveText(/\d/);
    await expect(time).not.toHaveText("방금 전");
    const expected = await time.evaluate((node) => new Date((node as HTMLTimeElement).dateTime).toLocaleString());
    await expect(time).toHaveAttribute("title", new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    await page.getByRole("dialog", { name: `${a.name} 기록`, exact: true }).getByRole("button", { name: "기록 닫기", exact: true }).click();
    await page.getByRole("button", { name: "설정", exact: true }).first().click();
    await page.getByLabel("설정 검색", { exact: true }).fill("시");
    for (const name of ["지난 시각 표시", "시계 형식", "턴 시간 표시"]) await expect(page.getByLabel(name, { exact: true })).toHaveCount(0);
});
