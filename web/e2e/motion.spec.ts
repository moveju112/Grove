import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`${reducedMotion}: 제목·서랍의 움직임과 최종 상태를 유지한다`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.clock.install();
        await page.goto("/");
        await expect(page.getByRole("heading", { name: "Grove", exact: true })).toBeVisible();
        const letters = page.getByTestId("reveal-text").locator(":scope > span");
        await expect(letters).toHaveCount(5);
        await expect(letters.first()).toHaveCSS("animation-duration", reducedMotion === "reduce" ? "0s" : "0.2s");
        await page.clock.runFor(500);
        for (const letter of await letters.all()) {
            await expect(letter).toHaveCSS("opacity", "1");
            await expect.poll(() => letter.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).isIdentity)).toBe(true);
        }

        await login(page);
        const toggle = page.getByRole("button", { name: "사이드바", exact: true });
        const side = page.getByRole("complementary", { name: "탐색" });
        const drawer = page.getByTestId("mobile-drawer-left");
        for (let i = 0; i < 2; i++) {
            await toggle.click();
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await expect(drawer).toHaveCSS("transition-duration", reducedMotion === "reduce" ? "0s" : "0.28s");
            await expect(drawer).toHaveCSS("transition-timing-function", "cubic-bezier(0.22, 1, 0.36, 1)");
            await page.clock.runFor(300);
            await expect(side).toBeVisible();
            await drawer.getByRole("button", { name: "탐색 메뉴 닫기", exact: true }).click();
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await page.clock.runFor(300);
            await expect(drawer).toHaveJSProperty("open", false);
        }
    });
}
