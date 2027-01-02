import { expect, test, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiCall, ensureProjects, login, sessionView, state } from "./helpers";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=";
const photo = (name: string) => ({ name, type: "image/png", base64: png });

async function openConversation(page: Page, title: string) {
    const { a } = await ensureProjects();
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    await login(page);
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title, exact: true }).first().click();
    const view = sessionView(page, session.id);
    await expect(view.getByRole("textbox", { name: "메시지 입력", exact: true })).toBeVisible();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    return view;
}

// 공유는 설치된 앱 창으로만 온다. 시험 브라우저는 앱을 설치할 수 없고 CDP도 display-mode를 바꾸지 못하므로,
// shortcuts.spec.ts처럼 설치된 앱 창인지 묻는 질의의 답만 바꾼다.
async function asInstalledApp(page: Page) {
    await page.addInitScript(() => {
        const original = window.matchMedia.bind(window);
        window.matchMedia = (query) => {
            const result = original(query);
            if (query.includes("display-mode: standalone")) Object.defineProperty(result, "matches", { value: true });
            return result;
        };
    });
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

// Android 공유 시트가 설치된 앱에 보내는 것과 같은 multipart POST navigation을 manifest의 주소로 보낸다.
async function share(page: Page, action: string, files: { name: string; type: string; base64: string }[]) {
    await page.evaluate(({ action, files }) => {
        const form = document.createElement("form");
        form.method = "post";
        form.enctype = "multipart/form-data";
        form.action = action;
        const input = document.createElement("input");
        input.type = "file";
        input.name = "files";
        input.multiple = true;
        const data = new DataTransfer();
        for (const file of files) data.items.add(new File([Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))], file.name, { type: file.type }));
        input.files = data.files;
        form.append(input);
        document.body.append(form);
        form.submit();
    }, { action, files });
}
const shareAction = (page: Page) => page.evaluate(() => new URL("./share-target", document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href).href);
const sharedCaches = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith("grove-shared-files-")));

test("다른 앱이 공유한 사진을 보고 있던 대화의 입력창에 첨부한다", async ({ page }) => {
    const view = await openConversation(page, "공유받은 사진");
    // 설치된 앱이 공유 대상으로 등록되려면 브라우저가 manifest를 오류 없이 읽어야 한다.
    await asInstalledApp(page);
    const manifest = await (await page.context().newCDPSession(page)).send("Page.getAppManifest");
    expect(manifest.errors).toEqual([]);
    expect(JSON.parse(manifest.data!).share_target.params.files[0].name).toBe("files");

    await share(page, await shareAction(page), [photo("Screenshot 공유.png"), photo("둘째.png")]);
    const selection = view.getByTestId("attachment-selection");
    await expect(selection.getByRole("img", { name: "Screenshot 공유.png" })).toBeVisible();
    await expect(selection.getByRole("img", { name: "둘째.png" })).toBeVisible();
    await expect(selection.getByRole("img")).toHaveCount(2);
    // 입력창이 가져간 뒤에는 주소 표시와 기기 cache를 남기지 않아, 다시 불러와도 같은 사진이 또 붙지 않는다.
    await expect(page).not.toHaveURL(/shared=/);
    await expect.poll(() => sharedCaches(page)).toEqual([]);
    await page.reload();
    await expect(view.getByRole("textbox", { name: "메시지 입력", exact: true })).toBeVisible();
    await expect(selection.getByRole("button", { name: /첨부 제거/ })).toHaveCount(2);
    for (let left = 2; left > 0; left--) {
        await selection.getByRole("button", { name: /첨부 제거/ }).first().click();
        await expect(selection.getByRole("button", { name: /첨부 제거/ })).toHaveCount(left - 1);
    }

    // 사진 없이 열린 공유는 조용히 넘기지 않고 그 입력창에서 알린다.
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await share(page, await shareAction(page), []);
    await expect(view.getByRole("status").filter({ hasText: "공유받은 사진을 읽지 못했어요" })).toBeVisible();
    await expect(page).not.toHaveURL(/shared=/);
    await expect(view.getByTestId("attachment-selection")).toHaveCount(0);
});

test("브라우저 탭에서 다른 사이트가 공유 주소로 보낸 사진은 첨부하지 않고 버린다", async ({ page }) => {
    const view = await openConversation(page, "다른 사이트의 공유 요청");
    const action = await shareAction(page);
    await page.goto("data:text/html,<title>other site</title>");
    await share(page, action, [photo("injected.png")]);
    await expect(view.getByRole("textbox", { name: "메시지 입력", exact: true })).toBeVisible();
    await expect(page).not.toHaveURL(/shared=/);
    await expect.poll(() => sharedCaches(page)).toEqual([]);
    await expect(view.getByTestId("attachment-selection")).toHaveCount(0);
    await expect(view.getByRole("status").filter({ hasText: "공유받은 사진" })).toHaveCount(0);
});

test("공유받은 사진만 있는 입력창도 새 버전 자동 적용으로 지우지 않는다", async ({ page }) => {
    const path = join(state().work, "web/sw.js");
    const original = readFileSync(path, "utf8");
    try {
        const view = await openConversation(page, "공유 뒤 업데이트");
        await asInstalledApp(page);
        await share(page, await shareAction(page), [photo("지켜야 할 사진.png")]);
        const image = view.getByTestId("attachment-selection").getByRole("img", { name: "지켜야 할 사진.png" });
        await expect(image).toBeVisible();
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
        await page.evaluate(() => { document.documentElement.dataset.pwaMarker = "shared"; });
        writeFileSync(path, original.replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-shared"'));
        await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
        await expect(page.getByRole("status").filter({ hasText: "새 버전이 준비되었습니다" })).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-pwa-marker", "shared");
        await expect(image).toBeVisible();
    } finally {
        writeFileSync(path, original);
    }
});
