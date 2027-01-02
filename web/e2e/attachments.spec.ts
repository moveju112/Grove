import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { apiCall, composerOption, ensureProfile, ensureProjects, login, runningSendMode, script, selectChoice, sessionView, startProjectConversation, state } from "./helpers";
import { frames } from "./fixture";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=", "base64");

test("첨부 업로드와 전송 응답 유실 뒤 같은 요청으로 원문을 한 번 연결한다", async ({ page }) => {
    const { b } = await ensureProjects();
    await login(page);
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(b.name) }).first().click();
    const project = page.getByTestId("project-view");
    await startProjectConversation(project);
    const name = `attachment-${Date.now()}.html`;
    const content = "<script>alert('fixture')</script> 원문";
    const uploadKeys: string[] = [];
    let loseUpload = true;
    await page.route(`**/api/v1/projects/${b.id}/attachments`, async (route) => {
        uploadKeys.push(route.request().headers()["idempotency-key"] ?? "");
        if (loseUpload) { await route.fetch(); return route.abort("connectionreset"); }
        return route.fallback();
    });
    await project.getByTestId("attachment-picker").locator('input[type="file"]').setInputFiles({ name, mimeType: "text/html", buffer: Buffer.from(content) });
    await expect(project.getByRole("button", { name: "업로드 다시 시도" })).toBeEnabled();
    await expect(project.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
    loseUpload = false;
    await project.getByRole("button", { name: "업로드 다시 시도" }).click();
    await expect(project.getByTestId("attachment-card")).toContainText(name);
    expect(uploadKeys).toHaveLength(2);
    expect(uploadKeys[1]).toBe(uploadKeys[0]);
    expect(uploadKeys[0]).toBeTruthy();
    await project.getByRole("button", { name: `${name} 첨부 작업`, exact: true }).click();
    await page.getByRole("group", { name: `${name} 첨부 작업`, exact: true }).getByRole("button", { name: "미리보기", exact: true }).click();
    await expect(project.getByTestId("attachment-text")).toHaveText(content);
    await expect(project.getByTestId("attachment-text").locator("script")).toHaveCount(0);
    await composerOption(project, "보내기 방식", "save");
    const title = `첨부 재확인 ${Date.now()}`;
    await project.getByLabel("메시지 입력").fill(title);
    const sendKeys: string[] = [];
    let loseSend = true;
    await page.route("**/api/v1/sessions/*/messages", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        sendKeys.push(route.request().headers()["idempotency-key"] ?? "");
        if (loseSend) { await route.fetch(); return route.abort("connectionreset"); }
        return route.fallback();
    });
    await project.getByRole("button", { name: "보내기", exact: true }).click();
    const session = page.getByTestId("session-view").filter({ visible: true });
    await expect(session.getByTestId("send-unsure")).toBeVisible();
    await expect(session.getByLabel("메시지 입력")).toHaveValue(title);
    await expect(session.getByTestId("attachment-selection")).toContainText(name);
    loseSend = false;
    await session.getByRole("button", { name: "같은 요청 확인", exact: true }).click();
    const sent = session.getByLabel("메시지 첨부파일");
    await expect(sent).toContainText(name);
    expect(sendKeys).toHaveLength(2);
    expect(sendKeys[1]).toBe(sendKeys[0]);
    await sent.getByRole("button", { name: `${name} 첨부 작업`, exact: true }).click();
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("group", { name: `${name} 첨부 작업`, exact: true }).getByRole("button", { name: "원문 다운로드" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe(name);
    const chunks: Buffer[] = [];
    for await (const chunk of (await download.createReadStream())!) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString()).toBe(content);
    const sid = await session.getAttribute("data-session");
    const history = await apiCall<{ items: { role: string; content: { attachments?: unknown[] } }[] }>("GET", `/sessions/${sid}/messages`);
    expect(history.items.filter((m) => m.role === "user")).toHaveLength(1);
    expect(history.items[0]!.content.attachments).toHaveLength(1);
    await page.reload();
    await expect(page.getByTestId("session-view").getByLabel("메시지 첨부파일")).toContainText(name);
});

test("미전송 첨부는 새로고침 뒤에도 남고 붙여넣기·드롭으로 선택한 이미지를 모델로 보낸다", async ({ page }, testInfo) => {
    const { b } = await ensureProjects();
    const profile = await ensureProfile();
    await login(page);
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(b.name) }).first().click();
    const project = page.getByTestId("project-view");
    await startProjectConversation(project);
    const input = project.getByLabel("메시지 입력");
    const pasteImage = () => input.evaluate((el, data) => {
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], "clipboard.png", { type: "image/png" }));
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, png.toString("base64"));
    await pasteImage();
    await expect(project.getByRole("img", { name: "clipboard.png", exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Object.entries(localStorage).some(([key, value]) => key.startsWith("grove.composing.") && value.includes('"stored":true')))).toBe(true);
    await page.reload();
    await expect(project.getByRole("img", { name: "clipboard.png", exact: true })).toBeVisible();
    await expect(project.getByRole("button", { name: "파일 첨부", exact: true })).toBeEnabled();
    await input.evaluate((el) => {
        const dt = new DataTransfer(); dt.items.add(new File(["dropped text"], "drop.txt", { type: "text/plain" }));
        el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await expect(project.getByTestId("attachment-card")).toHaveCount(2);
    await project.getByRole("button", { name: "drop.txt 첨부 제거" }).click();
    const card = project.getByTestId("attachment-card");
    await expect(card).toHaveCount(1);
    await project.getByTestId("attachment-picker").locator('input[type="file"]').setInputFiles({ name: "too-large.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(32 * 1024 * 1024 + 1) });
    await expect(project.getByRole("alert")).toContainText("파일당 32MiB");
    await expect(card).toHaveCount(1);
    await project.getByRole("button", { name: "clipboard.png 미리보기", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "clipboard.png 미리보기", exact: true });
    await expect(preview.getByRole("img", { name: "clipboard.png" })).toBeVisible();
    await preview.getByRole("button", { name: "미리보기 닫기", exact: true }).click();
    await composerOption(project, "보내기 방식", "model");
    await page.keyboard.press("Escape");
    await composerOption(project, "모델 프로필", profile);
    const marker = `image-ui-${Date.now()}`;
    await input.fill(marker);
    await script({ frames: frames.text(["이미지 fixture 완료"]), marker });
    await project.getByRole("button", { name: "보내기", exact: true }).click();
    await expect(page.getByTestId("session-view").getByTestId("msg-assistant").filter({ hasText: "이미지 fixture 완료" })).toBeVisible();
    const requests = await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as unknown[];
    const request = requests.find((r) => JSON.stringify(r).includes(marker));
    expect(JSON.stringify(request)).toContain("data:image/jpeg;base64,");
    expect(JSON.stringify(request)).not.toContain(png.toString("base64"));
    await page.screenshot({ path: testInfo.outputPath("attachments.png"), fullPage: true });
});

test("실행 중 첨부를 대기열에 넣고 취소 뒤 직접 이어서 보낸다", async ({ page }) => {
    const { a } = await ensureProjects();
    const profile = await ensureProfile();
    const title = `첨부 대기열 ${Date.now()}`;
    const s = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: s.id });
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    const view = sessionView(page, s.id);
    await composerOption(view, "보내기 방식", "model");
    await page.keyboard.press("Escape");
    await composerOption(view, "모델 프로필", profile);
    await runningSendMode(page, "queue");
    await script({ frames: [JSON.stringify({ choices: [{ delta: { content: "대기 중 fixture" } }] })], hang: true, marker: title });
    await view.getByLabel("메시지 입력").fill(title);
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    await expect(view.getByTestId("partial")).toContainText("대기 중 fixture");
    await view.getByTestId("attachment-picker").locator('input[type="file"]').setInputFiles({ name: "queued.png", mimeType: "image/png", buffer: png });
    await expect(view.getByTestId("attachment-selection").getByRole("img", { name: "queued.png", exact: true })).toBeVisible();
    const queuedText = `queued-image-${Date.now()}`;
    await view.getByLabel("메시지 입력").fill(queuedText);
    await view.getByRole("button", { name: "대기열", exact: true }).click();
    await expect(view.getByTestId("followups").getByRole("img", { name: "queued.png", exact: true })).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await view.getByTestId("turn-status").getByRole("button", { name: "취소", exact: true }).click();
    await expect(view.getByTestId("followups").getByRole("button", { name: "지금 시작" })).toBeVisible();
    await script({ frames: frames.text(["첨부 대기열 완료"]), marker: queuedText });
    await view.getByTestId("followups").getByRole("button", { name: "지금 시작" }).click();
    await expect(view.getByTestId("followups")).toHaveCount(0);
    await expect(view.getByTestId("msg-assistant").filter({ hasText: "첨부 대기열 완료" })).toBeVisible();
    await expect(view.getByLabel("메시지 첨부파일").getByRole("img", { name: "queued.png", exact: true })).toBeVisible();
});

test("HEIC 사진은 브라우저가 읽지 못해도 전송 전후에 이미지로 보이고 원문을 내려받는다", async ({ page }, testInfo) => {
    const { b } = await ensureProjects();
    const profile = await ensureProfile();
    const heic = readFileSync(new URL("../../tests/fixtures/images/photo.heic", import.meta.url));
    const name = "IMG_0001.HEIC";
    const width = (node: HTMLImageElement) => node.naturalWidth;
    await login(page);
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(b.name) }).first().click();
    const project = page.getByTestId("project-view");
    await startProjectConversation(project);
    // 형식을 알려 주지 않는 기기도 확장자로 이미지 자리에 놓는다.
    await project.getByLabel("메시지 입력").evaluate((el, { data, name }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: "" }));
        el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, { data: heic.toString("base64"), name });
    await expect.poll(() => project.getByRole("img", { name, exact: true }).evaluate(width)).toBe(160);
    await expect(project.getByRole("alert")).toHaveCount(0);
    await composerOption(project, "보내기 방식", "model");
    await page.keyboard.press("Escape");
    await composerOption(project, "모델 프로필", profile);
    const marker = `heic-ui-${Date.now()}`;
    await project.getByLabel("메시지 입력").fill(marker);
    await script({ frames: frames.text(["HEIC fixture 완료"]), marker });
    await project.getByRole("button", { name: "보내기", exact: true }).click();
    const view = page.getByTestId("session-view");
    await expect(view.getByTestId("msg-assistant").filter({ hasText: "HEIC fixture 완료" })).toBeVisible();
    await expect.poll(() => view.getByRole("img", { name, exact: true }).evaluate(width)).toBe(160);
    await view.getByRole("button", { name: `${name} 미리보기`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: `${name} 미리보기`, exact: true });
    await expect.poll(() => dialog.getByRole("img", { name, exact: true }).evaluate(width)).toBe(320);
    const waiting = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "원문 다운로드" }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe(name);
    expect(readFileSync(await download.path())).toEqual(heic);
    await page.screenshot({ path: testInfo.outputPath("heic.png") });
});

test("큰 사진은 작은 미리보기로 열고 확대할 때만 원문을 받는다", async ({ page }) => {
    const { a } = await ensureProjects();
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title: "큰 사진 미리보기" });
    const image = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 512;
        const ctx = canvas.getContext("2d")!;
        const pixels = ctx.createImageData(512, 512);
        let seed = 1;
        for (let i = 0; i < pixels.data.length; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            pixels.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
        }
        ctx.putImageData(pixels, 0, 0);
        return canvas.toDataURL().split(",")[1]!;
    });
    const photo = await apiCall<{ id: string; size: number }>("POST", `/projects/${a.id}/attachments`, { name: "large.png", data_base64: image });
    expect(photo.size).toBeGreaterThan(256 * 1024);
    await apiCall("POST", `/sessions/${session.id}/messages`, { text: "사진", attachments: [photo.id] });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    const reads: string[] = [];
    page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname.endsWith(`/attachments/${photo.id}/content`)) reads.push(url.search);
    });
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: /큰 사진 미리보기/ }).click();
    const view = page.getByTestId("session-view").filter({ visible: true });
    const width = (node: HTMLImageElement) => node.naturalWidth;
    await expect.poll(() => view.getByRole("img", { name: "large.png", exact: true }).evaluate(width)).toBe(160);
    expect(reads).toEqual(["?preview=image"]);
    await view.getByRole("button", { name: "large.png 미리보기", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "large.png 미리보기" });
    await expect.poll(() => dialog.getByRole("img", { name: "large.png", exact: true }).evaluate(width)).toBe(512);
    await expect(dialog.getByRole("button", { name: "원문 다운로드" })).toBeVisible();
    expect(reads).toEqual(["?preview=image", ""]);
    // 넓은 화면은 가운데 창으로 열고, 사진은 창의 남은 높이에 그려진다. 전체 화면은 버튼으로 오간다.
    const viewport = page.viewportSize()!;
    // 등장 전환 중의 축소된 크기를 재지 않도록 전환이 끝난 뒤 잰다.
    await dialog.evaluate((node) => Promise.allSettled(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
    const windowed = (await dialog.boundingBox())!;
    expect(windowed.width).toBeLessThan(viewport.width);
    expect(windowed.height).toBeLessThan(viewport.height);
    expect((await dialog.getByRole("img", { name: "large.png", exact: true }).boundingBox())!.height).toBeGreaterThan(400);
    const toggle = dialog.getByRole("button", { name: "전체 화면", exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => dialog.boundingBox()).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await dialog.boundingBox())!.width).toBe(windowed.width);
});
