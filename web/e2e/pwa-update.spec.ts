import { expect, test } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { frames } from "./fixture";
import { apiCall, composerOption, ensureProfile, ensureProjects, login, script, sessionView, state } from "./helpers";

// FLOW-16: 새 PWA 버전이 발행돼도 진행 중인 stream과 입력을 끊지 않고, 사용자가 고를 때만 전환한다.
test("새 버전 발행 중에도 stream과 초안이 유지되고, 사용자가 고를 때만 새 버전으로 바뀐다", async ({ page }) => {
    // E2E 서버가 제공하는 격리된 정적 웹 복사본에서 새 버전을 발행한다.
    const sw = join(dirname(state().projA), "web", "sw.js");
    const original = readFileSync(sw, "utf8");
    try {
        const { b } = await ensureProjects();
        await ensureProfile();
        const s = await apiCall<{ id: string }>("POST", `/projects/${b.id}/sessions`, { title: "PWA 업데이트 대화" });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: b.id, resource_id: s.id });
        await login(page);
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15_000 });
        const oldScript = await page.evaluate(() => navigator.serviceWorker.controller!.scriptURL);
        await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: /PWA 업데이트 대화/ }).first().click();
        const view = sessionView(page, s.id);
        await expect(view).toBeVisible();

        // 1) 느린 응답 stream 시작, 그 사이에 다음 입력을 쓴다
        await script({ frames: frames.text(["업데이트 ", "중에도 ", "끊기지 ", "않는 ", "답변"]), delayMs: 500 });
        await composerOption(view, "보내기 방식", "model");
        await view.getByLabel("메시지 입력").fill("첫 질문");
        await view.getByRole("button", { name: "보내기", exact: true }).click();
        await expect(view.getByTestId("partial")).toBeVisible();
        await view.getByLabel("메시지 입력").fill("업데이트 중에 쓰는 글");

        // 2) 새 버전 발행 → 확인(update)만 하고 적용하지 않는다
        writeFileSync(sw, original.replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"'));
        await page.evaluate(async () => {
            const reg = await navigator.serviceWorker.getRegistration();
            await reg!.update();
        });
        const banner = page.getByRole("status").filter({ hasText: "새 버전이 준비되었습니다" });
        await expect(banner).toBeVisible({ timeout: 15_000 });

        // 3) 강제 reload 없음: stream은 끝까지 오고 입력은 그대로, 아직 예전 worker가 제어한다
        await expect(view.getByTestId("msg-assistant").last()).toContainText("업데이트 중에도 끊기지 않는 답변", { timeout: 15_000 });
        await expect(view.getByLabel("메시지 입력")).toHaveValue("업데이트 중에 쓰는 글");
        const marker = await page.evaluate(() => ((window as unknown as { __marker?: number }).__marker = 1));
        expect(marker).toBe(1);

        // 4) 사용자가 고르면 전환: 대화·연결은 복원하지만 미전송 입력은 저장하지 않는다.
        await banner.getByRole("button", { name: "업데이트", exact: true }).click();
        await page.waitForFunction(() => (window as unknown as { __marker?: number }).__marker === undefined, undefined, { timeout: 15_000 });
        await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
        const v2 = sessionView(page, s.id);
        await expect(v2).toBeVisible();
        await expect(v2.getByLabel("메시지 입력")).toHaveValue("");
        await expect(v2.getByTestId("msg-assistant")).toHaveCount(1);
        await expect(v2.getByTestId("msg-assistant").last()).toContainText("업데이트 중에도 끊기지 않는 답변");
        // 새 worker가 제어하고, 같은 턴이 다시 실행되지 않았다
        const active = await page.evaluate(async () => {
            const reg = await navigator.serviceWorker.getRegistration();
            return { waiting: reg!.waiting !== null, controller: navigator.serviceWorker.controller?.scriptURL };
        });
        expect(active.waiting).toBe(false);
        expect(active.controller).toBe(oldScript); // 같은 URL(/sw.js), 내용만 새 버전
        // 자산 cache와 대화 데이터 분리: cache에는 API 응답이 없고, 활성화 뒤 이전 버전 cache는 지워진다(WEB-008, 014)
        const caches_ = await page.evaluate(async () => {
            const names = await caches.keys();
            const urls: string[] = [];
            for (const n of names) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname);
            return { names, urls };
        });
        expect(caches_.names.filter((n) => n.startsWith("grove-shell-"))).toHaveLength(1);
        expect(caches_.names[0]).toMatch(/-next$/);
        expect(caches_.urls.some((u) => u.startsWith("/api/"))).toBe(false);
        expect(caches_.urls.length).toBeGreaterThan(0);
        const turns = await apiCall<{ id: string }[] | { items: { id: string }[] }>("GET", `/sessions/${s.id}/turns`);
        expect(Array.isArray(turns) ? turns.length : turns.items.length).toBe(1);
    } finally {
        writeFileSync(sw, original);
    }
});

test("이전 worker의 요청이 끝나지 않아도 업데이트 버튼은 진행과 지연을 알리고 입력을 지킨다", async ({ page }, info) => {
    const sw = join(dirname(state().projA), "web", "sw.js");
    const original = readFileSync(sw, "utf8");
    const send = (type: string) => page.evaluate(async (type) => {
        (await navigator.serviceWorker.getRegistration())!.active!.postMessage({ type });
    }, type);
    try {
        // 활성 worker가 이벤트를 처리하는 동안 브라우저는 새 worker를 활성화하지 않는다.
        writeFileSync(sw, original.replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-held"') + `
            let release;
            self.addEventListener("message", (event) => {
                if (event.data?.type === "e2e-hold") event.waitUntil(new Promise((resolve) => { release = resolve; }));
                if (event.data?.type === "e2e-release") release?.();
            });`);
        const { b } = await ensureProjects();
        const s = await apiCall<{ id: string }>("POST", `/projects/${b.id}/sessions`, { title: "PWA 지연 대화" });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: b.id, resource_id: s.id });
        await login(page);
        await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15_000 });
        await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: /PWA 지연 대화/ }).first().click();
        const input = sessionView(page, s.id).getByLabel("메시지 입력");
        await input.fill("지연 중 입력");
        await send("e2e-hold");
        writeFileSync(sw, original.replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-late"'));
        await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
        const banner = page.getByRole("status").filter({ hasText: "새 버전이 준비되었습니다" });
        const update = banner.getByRole("button", { name: "업데이트", exact: true });
        await update.click();
        await expect(banner.getByRole("button", { name: "업데이트 중…", exact: true })).toBeDisabled();
        await page.screenshot({ path: info.outputPath("update-applying.png") });
        await expect(page.getByRole("alert").filter({ hasText: "업데이트가 늦어지고 있어요." })).toBeVisible({ timeout: 15_000 });
        await expect(update).toBeEnabled();
        await page.screenshot({ path: info.outputPath("update-delayed.png") });

        // 뒤늦게 활성화돼도 작성 중인 입력은 남고, 다시 누르면 새 화면으로 바뀐다.
        await send("e2e-release");
        await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration())!.waiting);
        await expect(input).toHaveValue("지연 중 입력");
        await update.click();
        await expect(page.locator('meta[name="grove-shell-version"]')).toHaveAttribute("content", /-late$/);
    } finally {
        writeFileSync(sw, original);
    }
});
