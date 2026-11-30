import { expect, test } from "@playwright/test";
import { login, openSettings } from "./helpers";

test("클라이언트 이름은 blur 때 한 번 저장하고 새로고침 뒤에도 유지한다", async ({ page }) => {
    await login(page);
    await openSettings(page, "local");
    await page.getByLabel("설정 검색").fill("클라이언트 이름");
    const row = page.getByTestId("setting-device-name");
    const input = row.getByLabel("이 기기 이름", { exact: true });
    await expect(input).toBeVisible();
    let writes = 0;
    page.on("request", (request) => {
        if (request.method() === "PUT" && new URL(request.url()).pathname === "/api/v1/auth/device") writes++;
    });
    await input.fill("autosave client");
    expect(writes).toBe(0);
    await input.blur();
    await expect(row).toContainText("저장됨");
    await input.focus(); await input.blur();
    expect(writes).toBe(1);
    await expect(row.getByRole("button", { name: /저장/ })).toHaveCount(0);
    await page.reload();
    await openSettings(page, "local");
    await page.getByLabel("설정 검색").fill("클라이언트 이름");
    await expect(input).toHaveValue("autosave client");
});
