import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { apiCall, expectChoice, finishSetup, login, openDetails, openSessionMenu, openTool, registerBrowser, selectChoice, sessionView, showProjectView, state, toolDock, useWorkspaces } from "./helpers";

/// 다른 시험과 저장소를 공유하지 않도록 새 프로젝트 폴더에 저장소를 만든다.
async function freshRepo(tag: string) {
    const root = join(dirname(state().projA), `wt-${tag}-${Date.now()}`);
    mkdirSync(root, { recursive: true });
    const run = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    run("init", "-q", "-b", "main");
    run("config", "user.email", "e2e@example.invalid");
    run("config", "user.name", "E2E");
    writeFileSync(join(root, "a.txt"), "one\n");
    run("add", "a.txt");
    run("commit", "-q", "-m", "init");
    const p = await apiCall<{ id: string; name: string }>("POST", "/projects", { root_path: root });
    await useWorkspaces(p.id);
    return { root, run, p };
}

test("서버가 worktree 기능을 알리지 않으면 화면에서 숨긴다(기능 협상)", async ({ page }) => {
    const { p } = await freshRepo("cap");
    // 오래된 서버를 흉내 낸다: 이벤트 hello의 기능 목록에서 worktrees_v1을 뺀다.
    await page.route("**/api/v1/events**", (route) =>
        route.fulfill({
            status: 200,
            headers: { "content-type": "text/event-stream", "x-grove-protocol": "1" },
            body: `event: hello\ndata: ${JSON.stringify({ cursor: 0, protocol: 1, capabilities: ["trash_v1"] })}\n\n`,
        }),
    );
    // 가짜 stream은 hello 뒤 바로 끝나므로 연결 상태 대신 화면이 열리는지로 로그인 완료를 본다.
    await registerBrowser(page);
    await page.goto("/");
    await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" });
    await finishSetup(page);
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(p.name) }).first().click();
    await openTool(page, "워크스페이스");
    await expect(page.getByTestId("worktrees-panel")).toHaveCount(0);
});

test("worktree를 변경 처리 선택 후 만들고, 대화를 그 위치에서 실행·복귀하고, 제거한다", async ({ page }) => {
    const { root, run, p } = await freshRepo("ui");
    writeFileSync(join(root, "a.txt"), "one\nwip\n");
    await login(page);
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(p.name) }).first().click();
    const panel = page.getByTestId("worktrees-panel");
    await openDetails(panel, "워크스페이스");
    await panel.getByLabel("worktree 이름").fill("feat");
    await panel.getByRole("button", { name: "만들기" }).click();
    // 커밋하지 않은 변경이 있으면 두고 갈지·복사해 갈지 묻는다(GIT-009).
    const choice = panel.getByRole("group", { name: "커밋하지 않은 변경 처리" });
    await expect(choice).toContainText("1개");
    await choice.getByRole("button", { name: "복사해 가기" }).click();
    const row = panel.getByTestId("worktree-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("grove/feat");
    await expect(row).toContainText("변경 1개");
    const list = await apiCall<{ worktrees: { id: string; path: string }[] }>("GET", `/projects/${p.id}/worktrees`);
    const wt = list.worktrees[0]!;
    expect(readFileSync(join(wt.path, "a.txt"), "utf8")).toBe("one\nwip\n");
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("one\nwip\n");

    // 대화를 worktree로 옮기고 백그라운드 작업이 그 경로에서 실행되는지 확인한다(GIT-008).
    const sess = await apiCall<{ id: string }>("POST", `/projects/${p.id}/sessions`, { title: "wt 대화" });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: p.id, resource_id: sess.id });
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: /wt 대화/ }).first().click();
    const view = sessionView(page, sess.id);
    const place = page.getByRole("dialog", { name: "작업 위치·워크플로우", exact: true });
    const openPlace = async () => (await openSessionMenu(view)).getByRole("button", { name: "작업 위치·워크플로우", exact: true }).click();
    const where = place.getByLabel("워크스페이스");
    await openPlace();
    await expectChoice(where, "");
    await selectChoice(where, wt.id);
    await expectChoice(where, wt.id);
    await page.keyboard.press("Escape");
    const tasks = toolDock(view).getByTestId("tasks-panel");
    await openTool(view, "작업");
    await apiCall("POST", `/sessions/${sess.id}/tasks`, { command: "touch made-here.txt" });
    await expect(tasks.getByTestId("task-row").first()).toHaveAttribute("data-status", "completed");
    expect(existsSync(join(wt.path, "made-here.txt"))).toBe(true);
    expect(existsSync(join(root, "made-here.txt"))).toBe(false);

    // 대화가 들어가 있는 동안 제거 버튼은 막혀 있다. 복귀하면 제거할 수 있다(GIT-010).
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(p.name) }).first().click();
    // 프로젝트를 다시 고르면 마지막 대화 탭이 복원되므로 프로젝트 화면으로 돌아간다.
    await showProjectView(page);
    await openDetails(panel, "워크스페이스");
    await expect(row).toContainText("대화 1개");
    await expect(row.getByRole("button", { name: "제거" })).toBeDisabled();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: /wt 대화/ }).first().click();
    await openPlace();
    await selectChoice(where, "");
    await expectChoice(where, "");
    await page.keyboard.press("Escape");
    await page.getByTestId("sidebar").getByTestId("projects").getByRole("button", { name: new RegExp(p.name) }).first().click();
    await showProjectView(page);
    await openDetails(panel, "워크스페이스");
    await expect(row.getByRole("button", { name: "제거" })).toBeEnabled();
    // 변경이 있는 worktree는 서버가 센 변경 개수로 다시 확인받은 뒤에만 강제 제거한다.
    const asked: string[] = [];
    const answer = (accept: boolean[]) => {
        let i = 0;
        const h = (d: import("@playwright/test").Dialog) => {
            asked.push(d.message());
            void (accept[i++] ? d.accept() : d.dismiss());
            if (i >= accept.length) page.off("dialog", h);
        };
        page.on("dialog", h);
    };
    answer([true, false]);
    await row.getByRole("button", { name: "제거" }).click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]).toContain("변경 2개가 사라집니다");
    await expect(row.getByRole("button", { name: "제거" })).toBeEnabled();
    expect(existsSync(wt.path)).toBe(true);
    answer([true, true]);
    await row.getByRole("button", { name: "제거" }).click();
    await expect(panel.getByTestId("worktree-row")).toHaveCount(0);
    expect(existsSync(wt.path)).toBe(false);
    expect(run("branch", "--list", "grove/feat")).toContain("grove/feat");
});

test("워크스페이스 기준 커밋과 변경 수를 표시하고 미확인을 깨끗함과 구분한다", async ({ page }) => {
    const root = join(state().projA, "workspace-preview");
    mkdirSync(root);
    const p = await apiCall<{ id: string; name: string }>("POST", "/projects", { root_path: root });
    await useWorkspaces(p.id);
    const worktrees = ["feature", "review"].map((name, index) => ({
        id: name, project_id: p.id, name, path: join(root, name.repeat(16)), branch: `grove/${name}`, base: "1234567890abcdef",
        status: "active", created_at: new Date().toISOString(), removed_at: null, exists: true, dirty_count: index ? null : 3, sessions: index,
    }));
    await page.route(`**/projects/${p.id}/worktrees`, (route) => route.fulfill({ json: { is_repo: true, worktrees, unowned: [] } }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await login(page);
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByTestId("projects").getByRole("button", { name: new RegExp(p.name) }).first().click();
    const panel = page.getByTestId("worktrees-panel");
    await openDetails(panel, "워크스페이스");
    const rows = panel.getByTestId("worktree-row");
    await expect(rows.first()).toContainText("기준 커밋 12345678");
    await expect(rows.first()).toContainText("변경 3개");
    await expect(rows.last()).toContainText("변경 미확인");
    await expect(rows.last().getByRole("button", { name: "제거" })).toBeDisabled();
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await panel.screenshot({ path: test.info().outputPath("workspace.png") });
});
