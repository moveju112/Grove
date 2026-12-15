import { expect, test } from "@playwright/test";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { apiCall, login, openDetails, openSettings, selectChoice, sessionView, state } from "./helpers";

test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "격리된 CLI fixture 필요");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const file = "src/components/project-session-workspace-editor.tsx";

for (const protocol of ["codex_cli", "claude_code"] as const) {
    test(`${protocol}: 390px에서 실제 작업 순서를 스트리밍하고 완료된 diff를 다시 연다`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: protocol === "codex_cli" ? "light" : "dark" });
        await page.route("**/api/v1/updates/web-release?*", route => route.fulfill({ json: { newer: false, version: "0.1.36" } }));
        const root = await mkdtemp(join(dirname(state().projA), `cli-activity-${protocol}-`));
        await mkdir(dirname(join(root, file)), { recursive: true });
        await writeFile(join(root, "README.md"), "Run cargo to verify.\n");
        await writeFile(join(root, file), '// Project editor\nexport const editor = "legacy";\nexport const enabled = true;\n');
        const a = await apiCall<{ id: string }>("POST", "/projects", { root_path: root });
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
        let { turn } = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, {
            profile_id: profile.id, text: "fixture-detailed-activity", tools: false,
        });

        try {
            const live = view.getByTestId("partial");
            const release = async (stage: string) => {
                const ready = async () => (await readdir(directory)).find((name) => name.startsWith(`${stage}-ready-`) && !prior.includes(name));
                await expect.poll(ready).toBeTruthy();
                await writeFile(join(directory, (await ready())!.replace(`${stage}-ready-`, `${stage}-release-`)), "");
            };
            await expect(live.getByTestId("cli-work-thinking")).toHaveText("생각 중…");
            await expect(live.getByTestId("assistant-identity")).toContainText("생각 중…");
            await release("activity-think");

            const steps = live.getByTestId("cli-work-item");
            const ordered = (scope: typeof live) => scope.getByRole("list", { name: "작업 진행 순서" }).getByRole("listitem");
            const expectedOrder = [/생각함/, /먼저 README/, /파일 읽기.*README\.md/, /명령 실행 · cargo/, /생각함/, /편집기 설정을 수정/, /파일 수정/];
            await expect(ordered(live)).toHaveText(expectedOrder);
            await expect(steps).toHaveCount(3);
            await expect(steps.nth(0)).toContainText("README.md");
            await expect(steps.nth(1)).toContainText("명령 실행 · cargo");
            await expect(steps.nth(2)).toContainText(file);
            await expect(steps.nth(2)).toContainText("진행 중");
            await expect(live.getByTestId("assistant-identity")).toContainText(protocol === "codex_cli" ? "파일 변경 중" : "파일 수정 중");
            if (protocol === "codex_cli") {
                await expect(steps.nth(1)).toContainText("종료 코드 0 · 0.125초");
                await expect(live.getByTestId("cli-work-thinking").nth(1)).toContainText("검증은 cargo로 실행할 수 있어.");
            }
            await expect(live.getByTestId("partial-answer")).toHaveCount(0);
            await expect(live.getByTestId("cli-inline-diff")).toHaveCount(0);
            await expect(live).not.toContainText(/fixture internal thinking|fixture raw command|fixture raw output|raw patch/);
            await page.screenshot({ path: info.outputPath("cli-activity-390.png"), animations: "disabled" });
            const fits = await view.evaluate((el) => {
                const pane = el.closest<HTMLElement>('[data-testid="pane-body"]')!;
                return pane.scrollWidth <= pane.clientWidth + 1;
            });
            expect(fits).toBe(true);
            await page.reload();
            await expect(ordered(live)).toHaveText(expectedOrder);
            await release("activity");
            await expect(steps.nth(2)).toContainText("완료");
            await expect(steps.nth(2).getByTestId("cli-inline-stats")).toHaveText("+1 −1");
            const preview = steps.nth(2).getByTestId("cli-inline-diff");
            await expect(preview.locator("code > span")).toHaveText([
                "1 // Project editor", '2-export const editor = "legacy";', /^2\+export const editor = /, "3 export const enabled = true;",
            ]);
            const backgrounds = await preview.locator("code > span").evaluateAll((lines) => lines.map((line) => getComputedStyle(line).backgroundColor));
            expect(new Set(backgrounds).size).toBe(3);
            await expect(steps.nth(3)).toContainText("실패");
            await expect(steps.nth(3).getByTestId("cli-inline-diff")).toHaveCount(0);
            expect(await view.evaluate((el) => {
                const pane = el.closest<HTMLElement>('[data-testid="pane-body"]')!;
                return pane.scrollWidth <= pane.clientWidth + 1;
            })).toBe(true);
            await preview.scrollIntoViewIfNeeded();
            await page.screenshot({ path: info.outputPath("cli-inline-diff-390.png"), animations: "disabled" });
            await page.reload();
            await expect(preview).toContainText("export const editor");
            await expect(live.getByTestId("partial-answer")).toHaveCount(0);
            await release("activity-answer");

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
            const dialog = page.getByRole("dialog", { name: "작업 과정" });
            await expect(ordered(dialog)).toHaveText([...expectedOrder, /파일 수정.*실패/]);
            await expect(dialog.getByTestId("cli-work-item")).toHaveCount(4);
            await expect(dialog.getByTestId("cli-work-item").nth(2)).toContainText("완료");
            await expect(dialog.getByTestId("cli-inline-diff")).toHaveCount(1);
            await dialog.getByRole("button", { name: `${file} 변경 내용` }).click();
            await expect(dialog.getByTestId("cli-change-diff")).toContainText("+export const editor =");
            expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
            await dialog.getByRole("button", { name: "닫기", exact: true }).click();
            const saved = await apiCall<{ items: { role: string; content: { cli_work?: unknown } }[] }>("GET", `/sessions/${session.id}/messages`);
            expect(JSON.stringify(saved)).not.toMatch(/fixture raw command|fixture raw output|raw patch/);
            expect(JSON.stringify(saved.items.find((message) => message.role === "assistant")?.content.cli_work)).not.toContain("fixture internal thinking");
            await settings("collapse");
            await expect(answer.getByTestId("cli-work")).toHaveCount(0);
            await expect(answer.getByTestId("msg-progress")).toBeVisible();
            if (protocol === "claude_code") {
                ({ turn } = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, {
                    profile_id: profile.id, text: "fixture-port-check", tools: false,
                }));
                const identity = live.getByTestId("assistant-identity");
                await expect(identity).toContainText("SSH 포트 재확인 중 · 2회");
                await expect(live).not.toContainText("fixture.invalid");
                await page.screenshot({ path: info.outputPath("port-check-390.png"), animations: "disabled" });
                await page.reload();
                await expect(identity).toContainText("SSH 포트 재확인 중 · 2회");
                await release("port");
                await expect(identity).toContainText("명령 2개 실행 중");
                await release("parallel");
                await expect(identity).toContainText("tccli SSO 로그인 중");
                await expect(live).not.toContainText("fixture-private");
                await page.clock.setFixedTime(Date.now() + 65_000);
                await expect(identity).toContainText("tccli SSO 로그인 중 · 1분");
                await page.screenshot({ path: info.outputPath("login-390.png"), animations: "disabled" });
                await release("login");
                await expect(identity).toContainText("마지막 활동 1분 전");
                await release("idle");
                await expect(live).toHaveCount(0);
            }
        } finally {
            const current = await apiCall<{ status: string }>("GET", `/turns/${turn.id}`);
            if (["queued", "running", "awaiting_approval"].includes(current.status)) await apiCall("POST", `/turns/${turn.id}/cancel`);
        }
    });
}
