import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { apiCall, ensureProfile, login, sessionView } from "./helpers";

// Canopy 첫 사용 안내: 처음 열 때 한 번 뜨고, 고른 모델은 입력창에 바로 쓰이며, 상단의 안내 버튼으로 다시 연다.
const SHOTS = process.env.GROVE_SHOTS;

for (const [width, height] of [[1280, 900], [930, 900], [390, 844], [360, 560]] as const) {
    test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height }, isMobile: width < 760, hasTouch: width < 760 });
        test("처음 한 번 안내하고 추천 모델로 시작하며 다시 볼 수 있다", async ({ page }) => {
            const shot = async (name: string) => {
                if (!SHOTS) return;
                mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({ path: `${SHOTS}/guide-${width}-${name}.png` });
            };
            await page.emulateMedia({ reducedMotion: "reduce" });
            await ensureProfile();
            const main = await apiCall<{ session_id: string }>("GET", "/main");
            // 공용 시험 서버는 안내를 이미 닫아 두므로, 닫기를 저장할 때까지만 처음인 것처럼 답한다.
            let closed = 0;
            await page.route(/\/api\/v1\/main\/guide\/close$/, async (route) => {
                const response = await route.fetch();
                expect(response.status()).toBe(204);
                closed++;
                await route.fulfill({ response });
            });
            await page.route(/\/api\/v1\/main$/, async (route) => {
                const response = await route.fetch(), body = await response.json() as object;
                await route.fulfill({ response, json: closed ? body : { ...body, guide: true } });
            });
            await page.route(/\/api\/v1\/model-profiles$/, async (route) => {
                const response = await route.fetch(), body = await response.json() as Record<string, unknown>[];
                await route.fulfill({ response, json: [...body, { ...body[0], id: "claude-e2e", name: "Claude", protocol: "claude_code", model: "default", enabled: true }] });
            });
            await page.route("**/model-profiles/claude-e2e/available-models", (route) => route.fulfill({ json: {
                profile_id: "claude-e2e", profile_revision: 1, fetched_at: new Date().toISOString(),
                models: [{ id: "claude-opus-5-6", name: "Opus 5.6", is_default: true }, { id: "claude-sonnet-5-6", name: "Sonnet 5.6" }],
            } }));
            await page.route(`**/api/v1/sessions/${main.session_id}`, async (route) => {
                const response = await route.fetch(), body = await response.json() as Record<string, unknown>;
                delete body.last_model;
                await route.fulfill({ response, json: body });
            });
            await login(page);
            const guide = page.getByRole("dialog", { name: "Canopy 안내", exact: true });
            await expect(guide).toHaveCount(0);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByTestId("main-chat-entry").filter({ visible: true }).click();

            await expect(guide).toBeVisible();
            const setting = guide.getByTestId("guide-model"), start = guide.getByRole("button", { name: "시작하기", exact: true });
            await expect(setting).toContainText("추천");
            await expect(setting.getByTestId("model-summary")).toHaveText("Sonnet 5.6");
            await expect(setting.getByTestId("model-effort")).toHaveText("LOW");
            await expect(start).toBeFocused();
            await expect(start).toBeInViewport({ ratio: 1 });
            const box = (await guide.boundingBox())!;
            expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);
            expect(Math.abs(box.y + box.height / 2 - height / 2)).toBeLessThan(2);
            await shot("1-처음");

            // 추천과 다르게 고르면 추천값으로 되돌리는 길을 보인다.
            await setting.getByTestId("model-effort").click();
            await page.getByTestId("effort-slider").press("ArrowRight");
            await expect(setting.getByTestId("model-effort")).toHaveText("MEDIUM");
            await page.keyboard.press("Escape");
            await expect(guide).toBeVisible();
            await shot("2-다른-모델");
            await guide.getByRole("button", { name: "추천값 Sonnet 5.6 LOW로 바꾸기", exact: true }).click();
            await expect(setting.getByTestId("model-effort")).toHaveText("LOW");
            await setting.getByRole("button", { name: "모델 설정", exact: true }).click();
            await expect(page.getByTestId("model-settings")).toBeVisible();
            await expect(page.getByTestId("model-settings")).toBeInViewport({ ratio: 1 });
            await shot("3-모델-고르기");
            await page.getByTestId("effort-scale").press("ArrowRight");
            await page.keyboard.press("Escape");
            await start.click();
            await expect(guide).toHaveCount(0);
            const view = sessionView(page, main.session_id);
            await expect(view.getByTestId("model-summary")).toHaveText("Sonnet 5.6");
            await expect(view.getByRole("button", { name: "Canopy 모델 설정", exact: true })).toHaveAttribute("title", "Canopy 모델 · Sonnet 5.6 · medium");
            expect(closed).toBe(1);

            // 다시 열어도 저절로 뜨지 않고, 안내 버튼으로만 연다.
            await page.reload();
            await expect(view.getByRole("button", { name: "Canopy 모델 설정", exact: true })).toHaveAttribute("title", "Canopy 모델 · Sonnet 5.6 · medium");
            await expect(guide).toHaveCount(0);
            await shot("4-다시-보기");
            await page.getByRole("button", { name: "Canopy 안내", exact: true }).click();
            await expect(guide).toBeVisible();
            await expect(guide.getByRole("button", { name: "추천값 Sonnet 5.6 LOW로 바꾸기", exact: true })).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(guide).toHaveCount(0);
            expect(closed).toBe(1);
        });
    });
}
