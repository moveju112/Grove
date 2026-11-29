import { expect, test, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { apiCall, ensureProjects, login, openProjectTerminal } from "./helpers";

// xterm이 단말 종류 질의(ESC[c)에 보내는 응답 ESC[?1;2c.
const REPLY = "1b5b3f313b3263";

async function openTerminal(page: Page) {
    const { a } = await ensureProjects();
    const name = `reattach-${randomUUID()}`;
    const terminal = await apiCall<{ id: string }>("POST", `/projects/${a.id}/terminals`, { name });
    const tickets: string[] = [];
    page.on("request", (request) => {
        if (new URL(request.url()).pathname.endsWith(`/terminals/${terminal.id}/ticket`)) tickets.push(request.url());
    });
    await login(page);
    await openProjectTerminal(page, a.name, name);
    const view = page.getByTestId("terminal-view");
    await expect(view).toHaveAttribute("data-conn", "open");
    return { view, id: terminal.id, name, tickets };
}

/** 단말 질의를 한 번 보낸 뒤 raw PTY가 받은 누적 바이트를 출력한다. xterm의 응답도 입력으로 들어온다. */
async function queryOnce(page: Page, view: Locator) {
    await view.locator(".xterm").click();
    const program = "import os,tty; tty.setraw(0); print(\"\\x1b[cINPUT-\"+\"READY\",flush=True); data=b\"\"; exec(\"while True:\\n data+=os.read(0,4096)\\n print(\\\"\\\\r\\\\nHEX:\\\"+data.hex(),flush=True)\")";
    await page.keyboard.type(`python3 -u -c '${program}'`);
    await page.keyboard.press("Enter");
    const output = view.locator(".xterm-rows");
    await expect(output).toContainText("INPUT-READY");
    await expect(output).toContainText(`HEX:${REPLY}`);
    return output;
}

test("화면을 다시 받아도 과거 단말 질의에 다시 응답하지 않는다", async ({ page }) => {
    const { view, id } = await openTerminal(page);
    try {
        const output = await queryOnce(page, view);
        await page.reload();
        await expect(view).toHaveAttribute("data-conn", "open");
        await expect(output).toContainText(`HEX:${REPLY}`);
        await view.locator(".xterm").click();
        await page.keyboard.type("z");
        // 재생한 질의에 다시 응답했다면 누적 값에 응답이 한 번 더 끼어든다.
        await expect(output).toContainText(`HEX:${REPLY}7a`);
    } finally {
        await apiCall("POST", `/terminals/${id}/kill`);
    }
});

test("다른 탭에 다녀와도 터미널 연결과 화면을 그대로 이어 쓴다", async ({ page }) => {
    const { view, id, name, tickets } = await openTerminal(page);
    try {
        const pane = page.locator('[data-testid="pane"][data-focused="true"]').filter({ visible: true });
        const leave = async () => {
            await pane.getByRole("button", { name: "새 대화 탭", exact: true }).click();
            await expect(view).toHaveCount(0);
        };
        const comeBack = async () => {
            await pane.getByTestId("tab-title").filter({ hasText: name }).click();
            await expect(view).toHaveAttribute("data-conn", "open");
        };
        // 화면에서 뗀 동안 나온 출력도 돌아왔을 때 보인다. 출력 시점은 서버 캡처로 확인한다.
        await view.locator(".xterm").click();
        await page.keyboard.type("sleep 2; echo late-$((40+2))");
        await page.keyboard.press("Enter");
        await leave();
        await expect.poll(async () => (await apiCall<{ lines: string[] }>("GET", `/terminals/${id}/capture`)).lines.join("\n"), { timeout: 10_000 }).toContain("late-42");
        await comeBack();
        await expect(view.locator(".xterm-rows")).toContainText("late-42");

        const output = await queryOnce(page, view);
        await leave();
        await comeBack();
        await expect(output).toContainText(`HEX:${REPLY}`);
        await view.locator(".xterm").click();
        await page.keyboard.type("z");
        await expect(output).toContainText(`HEX:${REPLY}7a`);
        // 돌아올 때 새 연결을 맺지 않는다.
        expect(tickets).toHaveLength(1);
    } finally {
        await apiCall("POST", `/terminals/${id}/kill`);
    }
});
