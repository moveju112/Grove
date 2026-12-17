import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { frames } from "./fixture";
import { apiCall, composerOption, ensureProfile, ensureProjects, login, script, sessionView, state } from "./helpers";

for (const mode of ["desktop", "mobile-light", "mobile-dark"] as const) {
    test.describe(mode, () => {
        if (mode !== "desktop") test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

        test("답변 이미지와 이미지 파일 링크는 썸네일에서 확대하고 누락된 원문은 다시 불러온다", async ({ page }, info) => {
            await page.emulateMedia({ colorScheme: mode === "mobile-dark" ? "dark" : "light", reducedMotion: "reduce" });
            const { a } = await ensureProjects();
            const profile = await ensureProfile();
            const title = `답변 이미지 ${mode}`;
            const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
            await login(page);
            if (mode !== "desktop") await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
            const image = Buffer.from(await page.evaluate(() => {
                const canvas = document.createElement("canvas");
                canvas.width = 600; canvas.height = 1000;
                const ctx = canvas.getContext("2d")!;
                ctx.fillStyle = "#171a20"; ctx.fillRect(0, 0, 600, 1000);
                ctx.fillStyle = "#5fbf8a"; ctx.fillRect(40, 440, 520, 100);
                ctx.fillStyle = "white"; ctx.font = "32px sans-serif"; ctx.fillText("Grove preview", 60, 510);
                return canvas.toDataURL("image/png").split(",")[1]!;
            }), "base64");
            const name = `preview-${mode}.png`, linked = `linked ${mode}.png`, missing = `missing-${mode}.png`;
            writeFileSync(join(state().projA, name), image);
            writeFileSync(join(state().projA, linked), image);
            const requests: string[] = [];
            page.on("request", (request) => {
                const url = new URL(request.url());
                if (url.pathname.endsWith("/files/raw")) requests.push(url.searchParams.get("path")!);
            });
            await script({ frames: frames.text([
                `이미지를 누르면 크게 볼 수 있어.\n\n![다크 시안](${state().projA}/${name}) [라이트 시안 보기](<${linked}>) ![시안 3](${name}) ![시안 4](${name}) ![시안 5](${name})\n\n![누락 시안](${missing})\n\n![외부 경로](/outside/secret.png) ![상위 경로](../secret.png)`,
            ]) });
            // 앞 시험이 남긴 탭의 대화 화면과 섞이지 않도록 이 대화로 한정한다.
            const view = sessionView(page, session.id);
            await composerOption(view, "보내기 방식", "model");
            // 앞 시험이 이 기기에 남긴 CLI 모델 선택 대신 스크립트 응답을 주는 fixture 프로필로 보낸다.
            await composerOption(view, "모델 프로필", profile);
            await view.getByLabel("메시지 입력").fill("시안을 보여줘");
            await view.getByRole("button", { name: "보내기", exact: true }).click();
            const answer = view.getByTestId("msg-assistant").last();
            await expect(answer.getByTestId("markdown-image")).toHaveCount(6, { timeout: 15_000 });
            const trigger = answer.getByRole("button", { name: "다크 시안 미리보기", exact: true });
            await expect(answer.getByRole("img", { name: "다크 시안", exact: true })).toBeVisible();
            await expect.poll(() => answer.getByRole("img").evaluateAll((images) => images.length === 5 && images.every((node) => {
                const image = node as HTMLImageElement;
                const box = image.getBoundingClientRect();
                return image.complete && image.naturalWidth === 600 && box.width === 80 && box.height === 80;
            }))).toBe(true);
            const strip = answer.getByRole("list", { name: "답변 이미지", exact: true }).first();
            await expect(strip.getByRole("listitem")).toHaveCount(5);
            await expect.poll(() => strip.getByRole("img").evaluateAll((images) => {
                const boxes = images.map((node) => node.getBoundingClientRect());
                return boxes.every((box) => box.top === boxes[0]!.top);
            })).toBe(true);
            await expect(answer.getByRole("alert")).toBeVisible();
            await expect(answer.getByTestId("file-link")).toHaveCount(0);
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await answer.scrollIntoViewIfNeeded();
            await page.screenshot({ path: info.outputPath(`markdown-images-${mode}.png`) });
            await trigger.click();
            const preview = page.getByRole("dialog", { name: "다크 시안 미리보기", exact: true });
            await expect(preview.getByRole("img")).toBeVisible();
            const box = (await preview.getByRole("img").boundingBox())!;
            expect(box.height).toBeGreaterThan(80);
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
            await page.screenshot({ path: info.outputPath(`markdown-preview-${mode}.png`) });
            // 넓은 화면은 가운데 창, 좁은 화면은 전체 화면으로 열고 사진을 그 안에 맞춘다.
            const screen = page.viewportSize()!;
            const frame = (await preview.boundingBox())!;
            if (mode === "desktop") {
                expect(frame.width).toBeLessThan(screen.width);
                expect(frame.height).toBeLessThan(screen.height);
            } else expect(frame).toEqual({ x: 0, y: 0, ...screen });
            expect(box.y).toBeGreaterThanOrEqual(frame.y);
            expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
            const photo = preview.getByRole("img");
            const photoBox = async () => (await photo.boundingBox())!;
            const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            // 확대 버튼 없이 키보드·휠·클릭·터치로 확대하고 0으로 되돌린다.
            await page.keyboard.press("+");
            await expect.poll(async () => (await photoBox()).width).toBeCloseTo(box.width * 1.5, 0);
            await page.keyboard.press("0");
            await expect.poll(photoBox).toEqual(box);
            if (mode === "desktop") {
                await page.mouse.move(center.x, center.y);
                await page.mouse.wheel(0, -300);
                await expect.poll(async () => (await photoBox()).width).toBeGreaterThan(box.width * 1.5);
                const zoomed = await photoBox();
                // 끌어서 옮기다가 대화상자 가장자리에서 놓아도 닫히지 않고, 끌기는 클릭 확대로 처리하지 않는다.
                await page.mouse.down();
                await page.mouse.move(center.x, center.y - 60, { steps: 4 });
                await page.mouse.move(center.x, 2, { steps: 4 });
                await page.mouse.up();
                await expect(preview).toBeVisible();
                const moved = await photoBox();
                expect(moved.width).toBeCloseTo(zoomed.width, 0);
                expect(moved.y).toBeLessThan(zoomed.y - 50);
                expect(moved.y + moved.height).toBeGreaterThanOrEqual(frame.y + frame.height - 80);
                await page.mouse.click(center.x, center.y);
                await expect.poll(photoBox).toEqual(box);
                await page.mouse.click(center.x, center.y);
                await expect.poll(async () => (await photoBox()).width).toBeCloseTo(box.width * 2, 0);
                // 사진을 누른 뒤에도 키보드 조작이 이어진다.
                await page.keyboard.press("-");
                await expect.poll(async () => (await photoBox()).width).toBeCloseTo(box.width * 2 / 1.5, 0);
            } else {
                await page.touchscreen.tap(center.x, center.y);
                expect(await photoBox()).toEqual(box);
                await page.touchscreen.tap(center.x, center.y);
                await expect.poll(async () => (await photoBox()).width).toBeGreaterThan(box.width * 1.5);
                await page.keyboard.press("0");
                await expect.poll(photoBox).toEqual(box);
                const cdp = await page.context().newCDPSession(page);
                try {
                    const fingers = (gap: number) => [{ x: center.x - gap, y: center.y, id: 0 }, { x: center.x + gap, y: center.y, id: 1 }];
                    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(30) });
                    for (const gap of [45, 60, 75, 90]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(gap) });
                    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
                } finally { await cdp.detach(); }
                await expect.poll(async () => (await photoBox()).width).toBeCloseTo(box.width * 3, 0);
                await page.screenshot({ path: info.outputPath(`markdown-preview-zoomed-${mode}.png`) });
            }
            // 확대한 상태에서도 Escape 한 번으로 닫힌다.
            await page.keyboard.press("Escape");
            await expect(preview).toHaveCount(0);
            await expect(trigger).toBeFocused();
            await answer.getByRole("button", { name: "라이트 시안 보기 미리보기", exact: true }).click();
            await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
            await page.getByRole("button", { name: "미리보기 닫기", exact: true }).click();
            await answer.getByRole("button", { name: "누락 시안 미리보기", exact: true }).click();
            const failed = page.getByRole("dialog", { name: "누락 시안 미리보기", exact: true });
            await expect(failed.getByRole("alert")).toBeVisible();
            writeFileSync(join(state().projA, missing), image);
            await failed.getByRole("button", { name: "다시 불러오기", exact: true }).click();
            await expect(failed.getByRole("img")).toBeVisible();
            await page.keyboard.press("Escape");
            expect(requests.every((path) => [name, linked, missing].includes(path))).toBe(true);
            await page.reload();
            await expect(view.getByTestId("msg-assistant").last().getByRole("img")).toHaveCount(6);
        });
    });
}
