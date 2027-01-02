import { expect, test } from "@playwright/test";
import { apiCall, login, openSettings, selectChoice } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

type Effective = { items: { key: string; effective: unknown; layers: Record<string, { value: unknown; revision: number }> }[] };
const permission = async () => (await apiCall<Effective>("GET", "/settings/effective")).items.find((item) => item.key === "tools.full_access")!;

test("전체 권한은 기본으로 켜진 채 묻지 않고, 꺼 둔 서버에서만 위험 안내와 함께 다시 켤 수 있다", async ({ page }, info) => {
    const before = await permission();
    try {
        expect(before.effective).toBe(true);
        await login(page);
        await openSettings(page, "daemon");
        const settings = page.getByTestId("settings");
        const search = settings.getByLabel("설정 검색", { exact: true });
        const row = settings.getByTestId("setting-tools.full_access");
        await search.fill("도구 실행 모드");
        await expect(settings.getByTestId("setting-tools.mode")).toBeVisible();
        await search.fill("일반 도구 전체 권한");
        await expect(row).toHaveCount(0);
        await apiCall("PUT", "/settings/server/-/tools.full_access", {
            expected_revision: before.layers.server?.revision ?? 0, value: false,
        });
        const control = row.getByRole("combobox", { name: "일반 도구 전체 권한", exact: true });
        await expect(control).toHaveAttribute("data-selected-value", "false");
        await expect(row).not.toContainText("신뢰하는 작업에만 켜세요");
        expect(await row.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        await page.screenshot({ path: info.outputPath("full-access-390.png"), fullPage: true });
        await selectChoice(control, "true");
        await expect.poll(async () => (await permission()).effective).toBe(true);
        await expect(row).toHaveCount(0);
    } finally {
        const current = await permission();
        await apiCall("PUT", "/settings/server/-/tools.full_access", {
            expected_revision: current.layers.server?.revision ?? 0, value: before.layers.server?.value ?? null,
        });
    }
});
