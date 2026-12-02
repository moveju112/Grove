import { expect, test } from "@playwright/test";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { apiCall, ensureProjects, login, openDetails, openSettings, selectChoice, sessionView, state } from "./helpers";

test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "격리된 CLI fixture 필요");

const file = "src/components/project-session-workspace-editor.tsx";

for (const protocol of ["codex_cli", "claude_code"] as const) {
    test(`${protocol}: 390px에서 도구 활동을 실시간으로 보고 완료 후 다시 연다`, async ({ page }, info) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const { a } = await ensureProjects();
        const profile = await apiCall<{ id: string }>("POST", `/agent-backends/${protocol}/connect`);
        const title = `도구 활동 ${protocol}`;
        const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
        await login(page);
        const settings = async (mode: string) => {
            await openSettings(page, "local");
            await page.getByLabel("설정 검색").fill("대화 표시");
            await selectChoice(page.getByRole("combobox", { name: "진행사항 보기" }), mode);
            await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
        };
        await settings("detailed");
        const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
        if (await sidebar.getAttribute("aria-expanded") === "false") await sidebar.click();
        await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
        const view = sessionView(page, session.id);
        const directory = state().cliDir!;
        const prior = await readdir(directory);
        const { turn } = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, {
            profile_id: profile.id, text: "fixture-detailed-activity", tools: false,
        });

        try {
            const live = view.getByTestId("partial");
            const steps = live.getByTestId("cli-work-item");
            await expect(steps).toHaveCount(3);
            await expect(steps.nth(0)).toContainText("README.md");
            await expect(steps.nth(1)).toContainText("명령 실행 · cargo");
            await expect(steps.nth(2)).toContainText(file);
            await expect(steps.nth(2)).toContainText("진행 중");
            await expect(live.getByTestId("partial-answer")).toHaveCount(0);
            await page.screenshot({ path: info.outputPath("cli-activity-390.png"), animations: "disabled" });
            const fits = await view.evaluate((el) => {
                const pane = el.closest<HTMLElement>('[data-testid="pane-body"]')!;
                return pane.scrollWidth <= pane.clientWidth + 1;
            });
            expect(fits).toBe(true);
            const ready = async () => (await readdir(directory)).find((name) => name.startsWith("activity-ready-") && !prior.includes(name));
            await expect.poll(ready).toBeTruthy();
            await writeFile(join(directory, (await ready())!.replace("activity-ready-", "activity-release-")), "");

            const answer = view.getByTestId("msg-assistant");
            await expect(answer.getByTestId("msg-answer")).toContainText("에이전트 답변");
            await expect(live).toHaveCount(0);
            const changes = await apiCall<{ id: string; path: string }[]>("GET", `/sessions/${session.id}/file-changes`);
            const changed = changes.find((item) => item.path === file);
            expect(changed).toBeDefined();
            const { diff } = await apiCall<{ diff: string }>("GET", `/file-changes/${changed!.id}/diff`);
            expect(diff).toContain("+export const editor =");
            await page.reload();
            await openDetails(answer.getByTestId("cli-work"));
            const dialog = page.getByRole("dialog", { name: "CLI 작업" });
            await expect(dialog.getByTestId("cli-work-item")).toHaveCount(3);
            await expect(dialog.getByTestId("cli-work-item").nth(2)).toContainText("완료");
            await expect(dialog.getByTestId("cli-work-item").nth(2)).toContainText(file);
            await dialog.getByRole("button", { name: "닫기", exact: true }).click();
            const saved = await apiCall("GET", `/sessions/${session.id}/messages`);
            expect(JSON.stringify(saved)).not.toMatch(/fixture raw command|fixture raw output|raw patch/);
            await settings("collapse");
            await expect(answer.getByTestId("cli-work")).toHaveCount(0);
        } finally {
            const current = await apiCall<{ status: string }>("GET", `/turns/${turn.id}`);
            if (["queued", "running", "awaiting_approval"].includes(current.status)) await apiCall("POST", `/turns/${turn.id}/cancel`);
        }
    });
}
