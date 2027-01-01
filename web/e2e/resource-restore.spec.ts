import { expect, test, type Response, type Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { apiCall, ensureProjects, freshProject, login, openProjectFiles, openProjectTerminal, setWorkspaceTabs, state } from "./helpers";
import { emptyLayout } from "../app/state/layout";
import { projectLayoutKey } from "../app/state/projectLayout";

for (const operation of ["rename", "delete"] as const) {
    test(`파일 ${operation} 뒤 파일 탭은 다른 대상을 추측하거나 재생성하지 않고 편집 사본만 복구한다`, async ({ page }) => {
        const a = await freshProject("file-restore-");
        const project = await apiCall<{ root_path: string }>("GET", `/projects/${a.id}`);
        const folder = mkdtempSync(join(project.root_path, "restore-"));
        const path = join(folder, "source.txt");
        const moved = join(folder, "moved.txt");
        writeFileSync(path, "original disk fixture");
        await login(page);
        await page.getByTestId("project-row").getByRole("button", { name: a.name, exact: true }).click();
        await openProjectFiles(page);
        const view = page.getByTestId("files-view");
        await view.getByRole("button", { name: new RegExp(`${basename(folder)}$`) }).click();
        await view.getByRole("button", { name: "source.txt", exact: true }).click();
        await expect(view.getByLabel("파일 내용")).toHaveValue("original disk fixture");
        await view.getByLabel("파일 내용").fill("my unsaved recovery fixture");
        if (operation === "rename") renameSync(path, moved);
        else unlinkSync(path);
        await page.getByRole("button", { name: "새 대화 탭", exact: true }).click();
        let saves = 0;
        page.on("request", (r) => { if (r.method() === "PUT" && r.url().includes(`/projects/${a.id}/files/content`)) saves++; });
        await page.getByRole("tablist").getByTestId("tab-title").filter({ hasText: `파일 · ${a.name}` }).click();
        await expect(view.getByRole("alert")).toContainText("파일을 열 수 없습니다");
        const recovery = view.getByLabel("복구용 편집 사본");
        await expect(recovery).toHaveValue("my unsaved recovery fixture");
        await expect(recovery).toHaveJSProperty("readOnly", true);
        await expect(view.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
        await view.getByRole("button", { name: "파일 다시 확인", exact: true }).click();
        await expect(recovery).toHaveValue("my unsaved recovery fixture");
        expect(saves).toBe(0);
        expect(existsSync(path)).toBe(false);
        if (operation === "rename") expect(readFileSync(moved, "utf8")).toBe("original disk fixture");
        // 사용자가 원래 경로를 복구한 뒤 명시적으로 확인·저장해야 파일이 바뀐다.
        writeFileSync(path, "original disk fixture");
        await view.getByRole("button", { name: "파일 다시 확인", exact: true }).click();
        await expect(view.getByLabel("파일 내용")).toHaveValue("my unsaved recovery fixture");
        expect(readFileSync(path, "utf8")).toBe("original disk fixture");
        await view.getByRole("button", { name: "저장", exact: true }).click();
        await expect(view.getByRole("status").filter({ hasText: /\S/ })).toHaveText("저장됨");
        expect(readFileSync(path, "utf8")).toBe("my unsaved recovery fixture");
    });
}

test("접근 불가 프로젝트를 프로젝트 목록에서 열어도 새 위치를 추측하거나 작업을 자동 시작하지 않는다", async ({ page }) => {
    const folder = mkdtempSync(join(dirname(state().projA), "missing-project-"));
    const root = join(folder, "root");
    mkdirSync(root);
    const title = basename(folder);
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: root, name: title });
    renameSync(root, join(folder, "moved"));
    let starts = 0;
    page.on("request", (r) => { if (r.method() === "POST" && new RegExp(`/projects/${project.id}/(sessions|terminals)$`).test(r.url())) starts++; });
    await login(page);
    await page.getByTestId("project-row").getByRole("button", { name: `${title} (경로 없음)`, exact: true }).click();
    const warning = page.getByTestId("project-missing");
    const view = page.getByTestId("project-view").filter({ has: warning });
    await expect(warning).toContainText("프로젝트 경로에 접근할 수 없습니다");
    await expect(view.getByRole("button", { name: "새 대화", exact: true })).toHaveCount(0);
    await expect(view.getByLabel("메시지 입력")).toBeVisible();
    await expect(view.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
    expect(starts).toBe(0);
    expect(existsSync(root)).toBe(false);
});

test("배치에 남은 없는 프로젝트 ID는 오류로 표시하고 다른 프로젝트에 입력을 보내지 않는다", async ({ page }) => {
    const missing = randomUUID();
    await page.addInitScript((id) => localStorage.setItem(`grove.draft.project:${id}#missing-tab`, JSON.stringify({
        text: "missing project draft fixture", baseRevision: 0, updatedAt: 1,
    })), missing);
    await page.route("**/api/v1/layouts/*", (route) => route.request().method() === "GET" ? route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ revision: 0, layout: { schema: 1, focused_leaf: "missing-leaf", root: {
            type: "leaf", id: "missing-leaf", active_tab: "missing-tab", tabs: [
                { id: "missing-tab", kind: "project", project_id: missing, resource_id: missing, title: "missing project fixture" },
            ],
        } } }),
    }) : route.continue());
    await login(page);
    await expect(page.getByRole("heading", { name: "프로젝트를 열 수 없습니다", exact: true })).toBeVisible();
    await expect(page.getByLabel("메시지 입력")).toBeVisible();
    await expect(page.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "프로젝트 다시 확인", exact: true })).toBeVisible();
    const checked = page.waitForResponse((r) => r.url().endsWith(`/projects/${missing}`) && r.request().method() === "GET");
    await page.getByRole("button", { name: "프로젝트 다시 확인", exact: true }).click();
    expect((await checked).status()).toBe(404);
    await expect(page.getByLabel("메시지 입력")).toBeVisible();
    await expect(page.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
});

for (const status of ["exited", "deleted"] as const) {
    test(`${status} 터미널 탭을 복원해도 새 프로세스나 접속 티켓을 만들지 않는다`, async ({ page }) => {
        const { a } = await ensureProjects();
        const name = `restore-terminal-${status}-${Date.now()}`;
        const terminal = await apiCall<{ id: string }>("POST", `/projects/${a.id}/terminals`, { name });
        const killed = await apiCall<{ status: string }>("POST", `/terminals/${terminal.id}/kill`, {});
        expect(killed.status).toBe("exited");
        const device = `terminal-restore-${randomUUID()}`;
        await apiCall("PUT", `/layouts/${projectLayoutKey(device, a.id)}`, { expected_revision: 0, layout: {
            schema: 1, focused_leaf: "main", root: { type: "leaf", id: "main", active_tab: "term", tabs: [
                { id: "term", kind: "terminal", project_id: a.id, resource_id: terminal.id, title: name },
            ] },
        } });
        // 앞 시험이 남긴 공유 대화가 복원할 터미널 탭보다 먼저 선택되지 않게 한다.
        await setWorkspaceTabs(a.id, emptyLayout());
        // 서버가 이어보기로 앞 시험의 마지막 프로젝트를 열지 않고 이 기기의 선택을 쓰게 한다.
        await page.route("**/api/v1/layouts/workspace-resume", (route) => route.fulfill({
            contentType: "application/json", body: JSON.stringify({ revision: 0, layout: null }),
        }));
        await page.addInitScript(({ device, project }) => {
            localStorage.setItem("grove.device.id", device);
            localStorage.setItem(`grove.layout.selected.${device}`, project);
        }, { device, project: a.id });
        if (status === "deleted") await apiCall("DELETE", `/terminals/${terminal.id}`, {});
        let starts = 0;
        const ticketStatuses: number[] = [];
        const isTicketResponse = (r: Response) => r.request().method() === "POST" && r.url().endsWith(`/terminals/${terminal.id}/ticket`);
        page.on("request", (r) => {
            if (r.method() === "POST" && r.url().endsWith(`/projects/${a.id}/terminals`)) starts++;
        });
        page.on("response", (r) => {
            if (isTicketResponse(r)) ticketStatuses.push(r.status());
        });
        await login(page);
        const view = page.getByTestId("terminal-view");
        await expect(view).toHaveAttribute("data-conn", status === "exited" ? "readonly" : "missing");
        await expect(view.getByTestId("terminal-status")).toHaveCount(0);
        if (status === "deleted") await expect(view.getByRole("alert")).toContainText("터미널이 없습니다");
        await expect(view.getByRole("button", { name: "종료", exact: true })).toHaveCount(0);
        if (status === "deleted") {
            const checked = page.waitForResponse(isTicketResponse);
            await view.getByRole("button", { name: "터미널 다시 확인", exact: true }).click();
            await checked;
            await expect(view).toHaveAttribute("data-conn", "missing");
        }
        expect(ticketStatuses).toEqual(status === "exited" ? [409] : [404, 404]);
        expect(starts).toBe(0);
    });
}

test("터미널을 닫으면 진행 중인 접속 준비를 취소하고 늦은 티켓으로 연결하지 않는다", async ({ page }) => {
    const { a } = await ensureProjects();
    const name = `terminal-close-${Date.now()}`;
    const terminal = await apiCall<{ id: string }>("POST", `/projects/${a.id}/terminals`, { name });
    await page.addInitScript((id) => {
        const original = window.fetch;
        window.fetch = (input, init) => {
            if (String(input).endsWith(`/terminals/${id}/ticket`)) {
                init?.signal?.addEventListener("abort", () => { document.documentElement.dataset.terminalTicketAborted = "true"; }, { once: true });
            }
            return original(input, init);
        };
    }, terminal.id);
    let deliver!: () => void;
    const gate = new Promise<void>((resolve) => { deliver = resolve; });
    let accepted = false;
    let sockets = 0;
    let responseDelivered!: () => void;
    const delivered = new Promise<void>((resolve) => { responseDelivered = resolve; });
    const ticketPath = `**/api/v1/terminals/${terminal.id}/ticket`;
    page.on("websocket", (socket) => { if (new URL(socket.url()).pathname.startsWith("/api/v1/terminal-ws/")) sockets++; });
    const ticketRoute = async (route: Route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        const body = await response.body();
        accepted = true;
        await gate;
        if (!route.request().failure()) await route.fulfill({ status: response.status(), headers: response.headers(), body });
        responseDelivered();
    };
    await page.route(ticketPath, ticketRoute);
    try {
        await login(page);
        await openProjectTerminal(page, a.name, name);
        await expect.poll(() => accepted).toBe(true);
        await page.getByRole("tab", { selected: true }).getByRole("button", { name: "탭 닫기", exact: true }).click();
        await expect(page.getByTestId("terminal-view")).toHaveCount(0);
        await expect(page.locator("html")).toHaveAttribute("data-terminal-ticket-aborted", "true");
        // 실제 fetch의 AbortSignal을 확인한 뒤 늦은 응답을 전달한다.
        deliver();
        await delivered;
        expect(sockets).toBe(0);
    } finally {
        deliver();
        try { await apiCall("POST", `/terminals/${terminal.id}/kill`, {}); }
        finally { await page.unroute(ticketPath, ticketRoute); }
    }
});
