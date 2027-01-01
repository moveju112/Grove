// 폰과 같은 relay 경로의 연결 수명 시험. 대상: 로컬 스택(기본) 또는 GROVE_RELAY_STATE로 지정한 스테이징.
import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composerOption, openProjectFiles } from "../e2e/helpers";
import { projectLayoutKey } from "../app/state/projectLayout";
import { emptyLayout } from "../app/state/layout";
import { workspaceTabsKey } from "../app/state/workspaceTabs";
import { api, enter, expectNoConnectionNoise, freeze, net, target } from "./relay";

const local = () => target().target === "local";
const fixtureProjects = new Set<string>();

/// relay endpoint로 열린 WebSocket 수. HTTP 요청은 모두 하나의 다중화 연결을 공유해야 한다.
function countRelaySockets(page: Page) {
    const endpoint = new URL(target().endpoint);
    const opened: string[] = [];
    page.on("websocket", (ws) => { if (new URL(ws.url()).host === endpoint.host) opened.push(ws.url()); });
    return opened;
}

async function project(name: string, files: Record<string, string> = {}) {
    const root = mkdtempSync(join(local() ? target().work : tmpdir(), `${name}-`));
    for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content);
    const created = await api<{ id: string; name: string }>("POST", "/projects", { root_path: root });
    if (local()) fixtureProjects.add(created.id);
    return created;
}

async function openProject(page: Page, name: string) {
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
    await page.getByTestId("project-row").getByRole("button", { name, exact: true }).click();
    await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", false);
    const view = page.getByTestId("project-view").filter({ visible: true });
    await expect(view.getByLabel("메시지 입력", { exact: true })).toBeVisible();
    return view;
}

test.afterEach(async () => {
    if (!local()) return;
    await net("delay", 0);
    await net("blackhole", false);
    // 공용 이어보기는 모든 기기의 최근 공유 탭을 읽는다. 격리 스택의 이전 시험만 보관한다.
    for (const id of fixtureProjects) {
        const path = `/projects/${id}`;
        const { revision } = await api<{ revision: number }>("GET", path);
        await api("PATCH", path, { expected_revision: revision, archived: true });
        fixtureProjects.delete(id);
    }
});

test("공개 화면은 CSP를 적용한 채 연결하고 위반을 남기지 않는다", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (message) => { if (message.text().includes("Content Security Policy")) violations.push(message.text()); });
    const policy = (await page.request.get(target().origin)).headers()["content-security-policy"] ?? "";
    expect(policy).toContain("script-src 'self' 'sha256-");
    expect(policy).toContain("frame-ancestors 'none'");
    await enter(page);
    expect(violations).toEqual([]);
});

test("첫 화면·프로젝트·메시지 저장은 암호화 연결 하나로 동작한다", async ({ page }, info) => {
    const p = await project("relay-first");
    const sockets = countRelaySockets(page);
    const started = Date.now();
    await enter(page);
    info.annotations.push({ type: "first-screen-ms", description: String(Date.now() - started) });
    const view = await openProject(page, p.name);
    await composerOption(view, "보내기 방식", "save");
    await expect(page.getByTestId("navigation-context").locator('[aria-current="page"]')).toHaveText(p.name);
    await page.screenshot({ path: info.outputPath("relay-project-390.png") });
    const text = `relay 저장 ${Date.now()}`;
    await view.getByLabel("메시지 입력", { exact: true }).fill(text);
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    await expect(page.getByTestId("session-view").filter({ visible: true }).getByTestId("msg-user")).toContainText(text);
    await expectNoConnectionNoise(page);
    // 연결 확인·로그인·목록·이벤트·전송이 모두 같은 연결을 쓴다(요청마다 새 연결을 열지 않음).
    expect(sockets.length, sockets.join("\n")).toBe(1);
});

test("32MiB 첨부를 암호화 중계로 업로드하고 저장한 원문을 내려받는다", async ({ page }, info) => {
    test.skip(!local(), "대용량 첨부 경계는 격리된 로컬 스택에서만 검사한다");
    const p = await project("relay-attachment-limit");
    await enter(page);
    const view = await openProject(page, p.name);
    await composerOption(view, "보내기 방식", "save");
    const bytes = Buffer.alloc(32 * 1024 * 1024, 0x78);
    const started = Date.now();
    await view.getByTestId("attachment-picker").locator('input[type="file"]').setInputFiles({
        name: "maximum.txt", mimeType: "text/plain", buffer: bytes,
    });
    // debug 서버의 대용량 복호화를 포함해 업로드 완료를 기다린다.
    await expect(view.getByTestId("attachment-card")).toContainText("maximum.txt", { timeout: 60_000 });
    info.annotations.push({ type: "attachment-upload-ms", description: String(Date.now() - started) });
    await view.getByLabel("메시지 입력", { exact: true }).fill("최대 용량 첨부");
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    const sent = page.getByTestId("session-view").filter({ visible: true }).getByLabel("메시지 첨부파일");
    await expect(sent).toContainText("maximum.txt");
    await sent.getByRole("button", { name: "maximum.txt 첨부 작업", exact: true }).click();
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("group", { name: "maximum.txt 첨부 작업", exact: true }).getByRole("button", { name: "원문 다운로드" }).click();
    const download = await downloadEvent;
    const chunks: Buffer[] = [];
    for await (const chunk of (await download.createReadStream())!) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
    await expectNoConnectionNoise(page);
});

test("터미널은 입력을 왕복하고 다른 탭에 다녀와도 같은 연결과 화면을 이어 쓴다", async ({ page }, info) => {
    const p = await project("relay-terminal");
    const name = "relay 터미널";
    const terminal = await api<{ id: string }>("POST", `/projects/${p.id}/terminals`, { name });
    const sockets = countRelaySockets(page);
    try {
        await enter(page);
        await openProject(page, p.name);
        const right = page.getByTestId("mobile-drawer-right");
        const terminals = right.getByRole("region", { name: "터미널", exact: true });
        await page.getByRole("button", { name: "열린 세션", exact: true }).tap();
        await terminals.getByRole("button", { name, exact: true }).tap();
        const view = page.getByTestId("terminal-view").filter({ visible: true });
        await expect(view).toHaveAttribute("data-conn", "open");
        const output = view.locator(".xterm-rows");
        const run = async (command: string) => {
            await view.locator(".xterm").tap();
            await page.keyboard.type(command);
            await page.keyboard.press("Enter");
        };
        await run("echo relay-$((40+2))");
        await expect(output).toContainText("relay-42");
        await page.screenshot({ path: info.outputPath("relay-terminal-390.png") });
        const opened = sockets.length;
        // 다중화 연결과 터미널 연결.
        expect(opened, sockets.join("\n")).toBeGreaterThanOrEqual(2);

        await page.getByRole("button", { name: "열린 세션", exact: true }).tap();
        await right.getByRole("button", { name: "새 대화 시작", exact: true }).tap();
        await expect(page.getByTestId("project-view").filter({ visible: true })).toBeVisible();
        await page.getByRole("button", { name: "열린 세션", exact: true }).tap();
        await terminals.getByTestId("mobile-open-tab").getByRole("button", { name, exact: true }).tap();
        await expect(view).toHaveAttribute("data-conn", "open");
        // 돌아왔을 때 이전 화면이 그대로 있고 새 연결을 맺지 않는다.
        await expect(output).toContainText("relay-42");
        await run("echo back-$((40+2))");
        await expect(output).toContainText("back-42");
        expect(sockets.length, sockets.join("\n")).toBe(opened);
        await expectNoConnectionNoise(page);
    } finally {
        await api("POST", `/terminals/${terminal.id}/kill`);
    }
});

test("지연이 있는 터미널은 친 글자를 에코보다 먼저 보이고 비밀번호는 보이지 않는다", async ({ page }, info) => {
    test.skip(!local(), "격리된 로컬 스택에 지연을 넣어 검사한다");
    const p = await project("relay-predict");
    const name = "예측 터미널";
    const terminal = await api<{ id: string }>("POST", `/projects/${p.id}/terminals`, { name });
    try {
        await enter(page);
        await openProject(page, p.name);
        await page.getByRole("button", { name: "열린 세션", exact: true }).tap();
        await page.getByTestId("mobile-drawer-right").getByRole("region", { name: "터미널", exact: true }).getByRole("button", { name, exact: true }).tap();
        const view = page.getByTestId("terminal-view").filter({ visible: true });
        await expect(view).toHaveAttribute("data-conn", "open");
        const output = view.locator(".xterm-rows");
        const prediction = view.getByTestId("terminal-prediction");
        await view.locator(".xterm").tap();
        await page.keyboard.type("PS1='> '; clear; echo ready-$((40+2))");
        await page.keyboard.press("Enter");
        await expect(output).toContainText("ready-42");
        await net("delay", 300);

        await page.keyboard.type(": a");
        await expect(output).toContainText("> : a");
        await page.keyboard.type("bcdef");
        // 왕복 600ms 이상이 걸리는 에코보다 먼저 겹쳐 보인다.
        await expect(prediction).toHaveText("bcdef", { timeout: 400 });
        expect(await output.textContent()).not.toContain("abcdef");
        // 조합 중인 한글은 아직 앞에 있는 실제 커서가 아니라 예측한 글자 뒤에 놓인다.
        const composing = await view.locator("textarea.xterm-helper-textarea").evaluate((element) => {
            element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
            element.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "하" }));
            const layer = document.querySelector('[data-testid="terminal-prediction"]')!;
            return { left: document.querySelector(".composition-view")!.getBoundingClientRect().left, cursor: layer.lastElementChild!.getBoundingClientRect().left };
        });
        await page.screenshot({ path: info.outputPath("relay-prediction-390.png") });
        expect(Math.abs(composing.left - composing.cursor)).toBeLessThan(2);
        await view.locator("textarea.xterm-helper-textarea").evaluate((element) => element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" })));
        await expect(output).toContainText("> : abcdef");
        await expect(prediction).toBeHidden();
        expect((await output.textContent())!.split("abcdef")).toHaveLength(2);

        await page.keyboard.press("Enter");
        await page.keyboard.type("read -s secret; echo got-$secret");
        await page.keyboard.press("Enter");
        await expect(output).toContainText("read -s secret; echo got-$secret");
        await expect(prediction).toBeHidden();
        await page.evaluate(() => {
            const state = window as unknown as { predicted: string };
            state.predicted = "";
            const layer = document.querySelector('[data-testid="terminal-prediction"]')!;
            new MutationObserver(() => { state.predicted += layer.textContent; }).observe(layer, { childList: true, subtree: true });
        });
        await page.keyboard.type("hunter2", { delay: 150 });
        await page.keyboard.press("Enter");
        await expect(output).toContainText("got-hunter2");
        expect(await page.evaluate(() => (window as unknown as { predicted: string }).predicted)).toBe("");
        await expectNoConnectionNoise(page);
    } finally {
        await api("POST", `/terminals/${terminal.id}/kill`);
    }
});

test("백그라운드 중 소켓이 정리돼도 복귀 후 오류 없이 다시 연결한다", async ({ page }) => {
    const p = await project("relay-resume");
    const sockets = countRelaySockets(page);
    await enter(page);
    await openProject(page, p.name);
    await freeze(page, async () => {
        // 로컬: OS가 백그라운드 탭의 소켓을 끊은 상황. 스테이징: 잠시 네트워크가 사라진 상황.
        if (local()) await net("cut");
        else { await page.context().setOffline(true); await new Promise((r) => setTimeout(r, 3_000)); await page.context().setOffline(false); }
    });
    // 복귀 직후 사용자가 바로 조작한다. 오류 없이 새 연결로 이어져야 한다.
    const view = await openProject(page, p.name);
    await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 20_000 });
    await expect(page.getByTestId("connection-toast")).toHaveCount(0, { timeout: 15_000 });
    await expect(view.getByLabel("메시지 입력", { exact: true })).toBeEnabled();
    await expectNoConnectionNoise(page);
    expect(sockets.length).toBeGreaterThanOrEqual(2);
});

test("온라인 표시가 유지된 절전 복귀에서 죽은 소켓을 교체하고 새 대화 내용을 자동으로 받는다", async ({ page }, info) => {
    test.skip(!local(), "네트워크 조건을 주입하는 로컬 시험");
    const p = await project("relay-silent-resume");
    let connections = 0, blockFirstSocket = false;
    await page.routeWebSocket((url) => url.href === target().endpoint, (socket) => {
        const first = ++connections === 1;
        const relay = socket.connectToServer();
        socket.onMessage((data) => { if (!first || !blockFirstSocket) relay.send(data); });
        relay.onMessage((data) => { if (!first || !blockFirstSocket) socket.send(data); });
    });
    await enter(page);
    const view = await openProject(page, p.name);
    await composerOption(view, "보내기 방식", "save");
    const original = "복귀 전에 연 대화";
    await view.getByLabel("메시지 입력", { exact: true }).fill(original);
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    const sessionView = page.getByTestId("session-view").filter({ visible: true });
    await expect(sessionView.getByTestId("msg-user")).toHaveText(original);
    const rows = await api<{ items: { id: string }[] }>("GET", `/projects/${p.id}/sessions`);
    const sid = rows.items[0]!.id;
    const fixtureTabs = `/layouts/${workspaceTabsKey(p.id)}`;
    try {
        await expect.poll(async () => (await api<{ revision: number }>("GET", fixtureTabs)).revision).toBeGreaterThan(0);
        const fresh = "화면이 꺼진 사이 도착한 메시지";
        let resumedAt = 0;
        await freeze(page, async () => {
            blockFirstSocket = true;
            await api("POST", `/sessions/${sid}/messages`, { text: fresh });
            resumedAt = performance.now();
        });
        expect(await page.evaluate(() => navigator.onLine)).toBe(true);
        await expect.poll(() => connections, { timeout: 4_000 }).toBe(2);
        const reconnectMs = Math.round(performance.now() - resumedAt);
        await expect(sessionView.getByTestId("msg-user").last()).toHaveText(fresh, { timeout: 4_000 });
        const refreshedMs = Math.round(performance.now() - resumedAt);
        info.annotations.push({ type: "resume-ms", description: JSON.stringify({ reconnectMs, refreshedMs }) });
        console.log(JSON.stringify({ scenario: "relay resume with silent old socket", reconnectMs, refreshedMs }));
        await expect(page.getByTestId("conn")).toHaveText("연결됨");
        await expectNoConnectionNoise(page);
    } finally {
        await page.close();
        // 이 시험이 만든 공유 배치를 비워 다음 시험의 서버 공용 이어보기에 영향을 주지 않는다.
        const { revision } = await api<{ revision: number }>("GET", fixtureTabs);
        if (revision) await api("PUT", fixtureTabs, { expected_revision: revision, layout: emptyLayout() });
    }
});

test("응답 없는 죽은 연결은 확인 후 새로 연결하고 화면별 오류를 띄우지 않는다", async ({ page }, info) => {
    test.skip(!local(), "응답 없는 연결 주입은 로컬 스택에서만 가능하다");
    const p = await project("relay-dead");
    const sockets = countRelaySockets(page);
    await enter(page);
    await openProject(page, p.name);
    // 연결은 열린 채 아무 frame도 오가지 않는다. heartbeat(15초)+응답 대기(10초) 안에 죽은 연결로 판단해야 한다.
    await net("blackhole", true);
    await expect.poll(() => sockets.length, { timeout: 40_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId("connection-toast")).toBeVisible({ timeout: 20_000 });
    await expectNoConnectionNoise(page);
    await page.screenshot({ path: info.outputPath("relay-connection-toast-390.png") });
    await net("blackhole", false);
    const view = await openProject(page, p.name);
    await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 30_000 });
    await expect(page.getByTestId("connection-toast")).toHaveCount(0, { timeout: 15_000 });
    await expect(view.getByLabel("메시지 입력", { exact: true })).toBeEnabled();
    await expectNoConnectionNoise(page);
});

test("지연이 있어도 큰 파일은 흐름 제어 창을 넘어 끝까지 전달된다", async ({ page }) => {
    // 48KB chunk × 8(ACK 창)보다 큰 본문. 창이 막히거나 ACK를 잃으면 끝까지 오지 않는다.
    const content = Array.from({ length: 12_000 }, (_, i) => `line ${String(i).padStart(5, "0")} ${"x".repeat(40)}`).join("\n");
    const p = await project("relay-large", { "large.txt": content });
    await enter(page);
    if (local()) await net("delay", 80);
    await openProject(page, p.name);
    await openProjectFiles(page);
    const files = page.getByTestId("files-view").filter({ visible: true });
    await files.getByRole("button", { name: "large.txt", exact: true }).click();
    await expect(files.getByLabel("파일 내용")).toHaveValue(content, { timeout: 30_000 });
    await expectNoConnectionNoise(page);
});

test("지연이 있는 relay 새로고침에서 프로젝트를 복원하고 미전송 입력은 저장하지 않는다", async ({ page }, info) => {
    test.skip(!local(), "격리된 로컬 스택의 고정 지연으로 비교한다");
    const p = await project("relay-reload");
    await enter(page);
    const view = await openProject(page, p.name);
    await expect(page.getByTestId("navigation-context").locator('[aria-current="page"]')).toHaveText(p.name);
    const draft = "새로고침 전의 미전송 입력";
    await view.getByLabel("메시지 입력", { exact: true }).fill(draft);
    const layoutKey = await page.evaluate(() => `${localStorage.getItem("grove.device.id")}-narrow`);
    const savedLayoutKey = projectLayoutKey(layoutKey, p.id);
    await expect.poll(async () => {
        const remote = await api<{ layout: unknown }>("GET", `/layouts/${encodeURIComponent(savedLayoutKey)}`);
        return JSON.stringify(remote.layout).includes(p.id);
    }).toBe(true);
    await net("delay", 100);
    // Playwright assertion의 재확인 간격이 아니라 브라우저가 실제 화면을 그린 시각을 잰다.
    await page.addInitScript((name) => {
        const state = window as unknown as { projectRestoredAt?: number };
        const check = () => {
            if (state.projectRestoredAt !== undefined) return;
            const current = document.querySelector('[data-testid="navigation-context"] [aria-current="page"]');
            const view = [...document.querySelectorAll<HTMLElement>('[data-testid="project-view"]')]
                .find((node) => node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0);
            const input = view?.querySelector<HTMLTextAreaElement>('textarea[aria-label="메시지 입력"]');
            if (current?.textContent?.trim() !== name || !input || input.value !== "") return;
            requestAnimationFrame(() => {
                if (state.projectRestoredAt === undefined) state.projectRestoredAt = performance.now();
                observer.disconnect();
            });
        };
        const observer = new MutationObserver(check);
        observer.observe(document, { childList: true, subtree: true, characterData: true });
        check();
    }, p.name);
    const timings: number[] = [];
    for (let i = 0; i < 3; i++) {
        await page.reload();
        const restored = page.getByTestId("project-view").filter({ visible: true });
        await expect(page.getByTestId("navigation-context").locator('[aria-current="page"]')).toHaveText(p.name, { timeout: 20_000 });
        await expect(restored.getByLabel("메시지 입력", { exact: true })).toHaveValue("");
        await expect.poll(() => page.evaluate(() => typeof (window as unknown as { projectRestoredAt?: number }).projectRestoredAt)).toBe("number");
        timings.push(await page.evaluate(() => Math.round((window as unknown as { projectRestoredAt: number }).projectRestoredAt)));
    }
    info.annotations.push({ type: "reload-project-ms", description: JSON.stringify(timings) });
    console.log(JSON.stringify({ scenario: "relay reload with 100ms per direction", reloadProjectMs: timings }));
    await page.screenshot({ path: info.outputPath("relay-restored-project-390.png"), animations: "disabled" });
    expect([...timings].sort((a, b) => a - b)[1], "이전 약 3초의 복원을 2초 미만으로 유지한다").toBeLessThan(2000);
});
