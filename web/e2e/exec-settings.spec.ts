import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { apiCall, ensureProfile, login, openProjectSettings, requireToolApproval, script, state } from "./helpers";
import { frames } from "./fixture";

async function setup(page: Page) {
    const root = mkdtempSync(join(state().projA, "exec-settings-"));
    mkdirSync(join(root, "work"));
    const project = await apiCall<{ id: string; name: string }>("POST", "/projects", { root_path: root });
    await requireToolApproval(project.id);
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, {});
    await login(page);
    await page.getByTestId("project-row").getByRole("button", { name: project.name, exact: true }).click();
    await openProjectSettings(page);
    await page.getByTestId("settings-menu").getByRole("button", { name: "원본 설정", exact: true }).click();
    return { project, session, panel: page.getByTestId("settings") };
}

test("셸·한도·대기 시간은 기본값으로 고정하고 화면과 목록에서 묻지 않는다", async ({ page }, info) => {
    const { panel } = await setup(page);
    await expect(panel.getByTestId("source-settings")).toBeVisible();
    const registry = (await apiCall<{ key: string }[]>("GET", "/settings/registry")).map((def) => def.key);
    const fixed = {
        "exec.shell": "명령 실행 셸", "runs.max_active": "동시", "runs.provider_max_active": "동시", "runs.account_max_active": "동시",
        "runs.budget.max_minutes": "시간 예산", "runs.claude_activity_limit": "도구 활동", "approval.ttl_secs": "승인",
        "memory.interval_minutes": "메모리", "context.input_reserve_tokens": "여유분", "context.compaction_checks": "압축",
        "context.compact_min_tokens": "압축", "context.auto_compact_max_failures": "압축",
    };
    for (const [key, query] of Object.entries(fixed)) {
        expect(registry).not.toContain(key);
        await page.getByLabel("설정 검색", { exact: true }).fill(query);
        await expect(panel.getByTestId(`setting-${key}`)).toHaveCount(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath("context-settings-390.png") });
});

test("셸을 바꿔도 승인 대상은 고정되고 다음 계획만 새 값을 사용한다", async ({ page }) => {
    const { project, session } = await setup(page);
    const profile = await ensureProfile();
    let revision = 0;
    const save = async (value: string) => {
        await apiCall("PUT", `/settings/project/${project.id}/exec.shell`, { expected_revision: revision++, value });
    };
    type Call = { id: string; revision: number; target: { shell: string; limits?: unknown }; result: { stdout: string } };
    type Turn = { status: string; tool_calls: Call[] };
    const plan = async () => {
        await script({ frames: frames.tool("exec-settings", "shell", {
            command: "printf 'shell=%s\\n' \"$0\"",
        }) });
        await script({ frames: frames.text(["끝"]) });
        const accepted = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, { text: "run", profile_id: profile, tools: true });
        await expect.poll(async () => (await apiCall<Turn>("GET", `/turns/${accepted.turn.id}`)).status).toBe("awaiting_approval");
        return { id: accepted.turn.id, call: (await apiCall<Turn>("GET", `/turns/${accepted.turn.id}`)).tool_calls[0]! };
    };
    const approve = async (pending: Awaited<ReturnType<typeof plan>>) => {
        await apiCall("POST", `/tool-calls/${pending.call.id}/decision`, { decision: "approve", expected_revision: pending.call.revision });
        await expect.poll(async () => (await apiCall<Turn>("GET", `/turns/${pending.id}`)).status).toBe("completed");
        return (await apiCall<Turn>("GET", `/turns/${pending.id}`)).tool_calls[0]!;
    };
    await save("sh");
    const old = await plan();
    expect(old.call.target.shell).toBe("sh");
    expect(old.call.target.limits).toBeUndefined();
    await save("bash");
    const completed = await approve(old);
    expect(completed.target).toEqual(old.call.target);
    expect(completed.result.stdout).toContain("shell=sh\n");
    const next = await plan();
    expect(next.call.target.shell).toBe("bash");
    expect((await approve(next)).result.stdout).toContain("shell=bash\n");
});
