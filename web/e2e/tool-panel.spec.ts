import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { apiCall, expectToolTabsFit, freshProject, hideOtherRecents, login, openSessionMenu, openTool, sessionView, state, toolDock, toolTrigger } from "./helpers";

type Call = { id: string; status: string };
const settled = async (path: string, done: (status: string) => boolean) => {
    for (let i = 0; i < 100; i++) {
        const row = await apiCall<{ status?: string; task?: { status: string } }>("GET", path);
        if (done(row.status ?? row.task!.status)) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`끝나지 않음: ${path}`);
};

/// 요청 두 개의 파일 변경, 명령 두 개, 답변을 기다리는 하위 에이전트가 있는 대화.
async function seed(title: string) {
    const project = await freshProject("tool-panel");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title });
    const child = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "코드 검토" });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
    const write = async (path: string, content: string) => {
        const call = await apiCall<Call>("POST", `/sessions/${session.id}/tool-requests`, { name: "write", args: { path, content } });
        await settled(`/tool-calls/${call.id}`, (status) => status === "succeeded");
    };
    await write("README.md", "# 안내\n");
    await write("src/schedule.rs", "fn next() {\n    now + HOUR\n}\n");
    await write("extension/very/deep/folder/with-a-quite-long-file-name.test.ts", "export {};\n");
    const db = new DatabaseSync(join(state().work, "data", "grove.db"));
    try {
        db.exec("PRAGMA busy_timeout = 5000");
        const at = (minute: number) => new Date(Date.now() - (10 - minute) * 60_000).toISOString();
        const turn = (id: string, seq: number, text: string, sid = session.id, status = "completed") => {
            db.prepare("INSERT INTO messages(id,session_id,seq,role,content,turn_id,created_at) VALUES(?,?,?,'user',?,?,?)").run(`m-${id}`, sid, seq, JSON.stringify({ text }), id, at(seq));
            db.prepare("INSERT INTO turns(id,session_id,status,request_message_id,owner_epoch,created_at,updated_at,finished_at) VALUES(?,?,?,?,'e',?,?,?)")
                .run(id, sid, status, `m-${id}`, at(seq), at(seq), at(seq));
        };
        turn(`t1-${session.id}`, 1, "README에 안내를 적어줘");
        turn(`t2-${session.id}`, 2, "\n확인 간격을 한 곳에서 정하게 바꿔줘\n시험도 더해줘");
        db.prepare("UPDATE sessions SET last_message_seq = 2 WHERE id = ?").run(session.id);
        db.prepare("UPDATE file_changes SET turn_id = ? WHERE session_id = ? AND path = 'README.md'").run(`t1-${session.id}`, session.id);
        db.prepare("UPDATE file_changes SET turn_id = ? WHERE session_id = ? AND path != 'README.md'").run(`t2-${session.id}`, session.id);
        db.prepare(`INSERT INTO agent_runs(id,parent_session_id,child_session_id,agent_id,profile_id,tools_enabled,depth,status,created_at,updated_at)
            VALUES(?,?,?,'reviewer','p',0,1,'completed',?,?)`).run(`r-${session.id}`, session.id, child.id, at(5), at(5));
    } finally { db.close(); }
    // 몇 분 전에 쓴 대화로 꾸미므로, 앞선 시험의 더 새로운 대화가 많으면 최근 목록의 첫 쪽에서 밀려난다.
    await hideOtherRecents(session.id);
    const done = await apiCall<{ id: string }>("POST", `/sessions/${session.id}/tasks`, { command: "echo 첫-작업-끝" });
    await settled(`/tasks/${done.id}`, (status) => status === "completed");
    await apiCall("POST", `/sessions/${session.id}/tasks`, { command: "echo 빌드-시작 >&2; sleep 30" });
    return { project, session, child };
}

for (const [width, height] of [[1400, 860], [930, 860], [390, 844]] as const) {
    test.describe(`${width}px 도구 패널`, () => {
        test.use({ viewport: { width, height }, isMobile: width < 760, hasTouch: width < 760 });
        test("요청별 변경과 작업을 보고 대화 메뉴에서 나머지를 연다", async ({ page }, info) => {
            const title = `패널 ${width}-${Date.now()}`;
            const { session, child } = await seed(title);
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
            const view = sessionView(page, session.id);
            const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), animations: "disabled" });
            const input = view.getByLabel("메시지 입력");
            const typed = () => input.evaluate((node) => (node as HTMLTextAreaElement).value ?? node.textContent);
            // 좁은 화면은 사이드바가 닫히며 초점을 한 번 옮기므로 글이 들어갈 때까지 쓴다.
            await expect(async () => { await input.fill("쓰던 글"); expect(await typed()).toBe("쓰던 글"); }).toPass();

            await openTool(view, "변경");
            const dock = toolDock(view);
            await expect(dock.getByRole("tab")).toHaveText([/^변경/, /^작업/]);
            await expectToolTabsFit(view, width < 760);
            // 넓으면 대화 옆에, 좁으면 대화 자리를 덮는다.
            const chat = (await view.evaluate((node) => node.closest('[data-testid="pane"]')!.getBoundingClientRect().toJSON())) as DOMRect;
            const box = (await dock.boundingBox())!;
            if (width === 1400) expect(box.x).toBeGreaterThanOrEqual(chat.right);
            else expect(Math.abs(box.x - chat.x)).toBeLessThanOrEqual(1);
            const groups = dock.getByTestId("change-group");
            await expect(groups).toHaveCount(2);
            await expect(groups.nth(0)).toContainText("확인 간격을 한 곳에서 정하게 바꿔줘");
            await expect(groups.nth(0)).toContainText("파일 2개");
            await expect(groups.nth(1)).toContainText("README에 안내를 적어줘");
            await expect(groups.nth(0).getByTestId("change-row")).toHaveCount(2);
            await expect(groups.nth(1).getByTestId("change-row")).toHaveCount(0);
            await groups.nth(0).getByRole("button", { name: /src\/schedule\.rs/ }).click();
            await expect(groups.nth(0).getByTestId("change-diff")).toContainText("now + HOUR");
            await shot("changes");
            await openTool(view, "작업");
            await expect(dock.getByRole("tab", { name: /^작업/ })).toContainText("1");
            const running = dock.locator('[data-testid="task-row"][data-status="running"]');
            // 진행 상황을 stderr에만 쓰는 명령도 고르지 않고 보인다.
            await expect(running.getByTestId("task-output")).toContainText("빌드-시작");
            await expect(dock.getByTestId("agent-run")).toContainText("reviewer");
            await shot("tasks");
            await running.getByRole("button", { name: "취소", exact: true }).click();
            await expect(running).toHaveCount(0);
            await openTool(view, "변경");
            await dock.getByRole("button", { name: "전체 비교", exact: true }).click();
            await expect(dock.getByTestId("review-row")).toHaveCount(3);

            const menu = await openSessionMenu(view);
            await shot("menu");
            await menu.getByRole("button", { name: "작업 위치·워크플로우", exact: true }).click();
            const place = page.getByRole("dialog", { name: "작업 위치·워크플로우", exact: true });
            await expect(place).toContainText("워크플로우");
            await shot("place");
            await page.keyboard.press("Escape");
            await expect(place).toBeHidden();
            await expect(dock).toBeVisible();

            await page.keyboard.press("Escape");
            await expect(dock).toBeHidden();
            await expect(toolTrigger(view)).toBeFocused();
            expect(await typed()).toBe("쓰던 글");

            await openTool(view, "작업");
            await dock.getByRole("button", { name: "reviewer 대화 열기", exact: true }).click();
            await expect(sessionView(page, child.id)).toBeVisible();
            await openTool(sessionView(page, child.id), "작업");
            await toolDock(sessionView(page, child.id)).getByRole("button", { name: "부모 대화 열기", exact: true }).click();
            await expect(view).toBeVisible();
        });
    });
}

test("창 폭이 바뀌어도 패널에서 고른 상태를 잃지 않는다", async ({ page }) => {
    const title = `패널 폭 ${Date.now()}`;
    const { session } = await seed(title);
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    const view = sessionView(page, session.id);
    await openTool(view, "변경");
    await toolDock(view).getByTestId("change-group").nth(1).getByRole("button", { expanded: false }).first().click();
    for (const width of [390, 930, 1400]) {
        await page.setViewportSize({ width, height: 860 });
        const shown = sessionView(page, session.id).filter({ visible: true });
        if (width === 390 && !await toolDock(shown).isVisible()) continue;
        await expect(toolDock(shown).getByTestId("change-group").nth(1).getByTestId("change-row")).toHaveCount(1);
    }
});
