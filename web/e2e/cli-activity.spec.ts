import { expect, test } from "@playwright/test";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { apiCall, login, openSettings, selectChoice, sessionView, setServerSetting, state } from "./helpers";

test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "격리된 CLI fixture 필요");
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const file = "src/components/project-session-workspace-editor.tsx";

for (const protocol of ["codex_cli", "claude_code"] as const) {
    test(`${protocol}: 390px에서 생각·글·코드 수정만 순서대로 보이고 완료 뒤 그 자리에서 다시 편다`, async ({ page }, info) => {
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
        await setServerSetting("display.work_flow", "files");
        await login(page);
        const settings = async (mode: string) => {
            await openSettings(page, "daemon");
            await page.getByLabel("설정 검색").fill("대화 표시");
            await selectChoice(page.getByRole("combobox", { name: "진행사항 보기", exact: true }), mode);
            await expect(page.getByTestId("setting-display.progress")).toContainText("저장됨");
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
            await expect(live.getByTestId("assistant-identity")).toContainText("생각 중…");
            await release("activity-think");

            const steps = live.getByTestId("cli-work-item");
            const ordered = (scope: typeof live) => scope.getByRole("list", { name: "작업 진행 순서" }).getByRole("listitem");
            const thought = protocol === "claude_code" ? "fixture internal thinking" : "검증은 cargo로 실행할 수 있어.";
            const name = basename(file);
            // 명령·읽기와 내용 없는 생각은 줄로 남기지 않는다.
            const expectedOrder = [...(protocol === "claude_code" ? [thought] : []), /먼저 README/, thought, /편집기 설정을 수정/, new RegExp(name)];
            await expect(ordered(live)).toHaveText(expectedOrder);
            await expect(steps).toHaveText([`${name}진행 중`]);
            await expect(live.getByTestId("assistant-identity")).toContainText(protocol === "codex_cli" ? "파일 변경 중" : "파일 수정 중");
            await expect(live.getByTestId("partial-answer")).toHaveCount(0);
            await expect(live.getByTestId("cli-inline-diff")).toHaveCount(0);
            await expect(live).not.toContainText(/명령 실행|파일 읽기|완료|생각함|fixture raw command|fixture raw output|raw patch/);
            await page.screenshot({ path: info.outputPath("cli-activity-390.png"), animations: "disabled" });
            const fits = await view.evaluate((el) => {
                const pane = el.closest<HTMLElement>('[data-testid="pane-body"]')!;
                return pane.scrollWidth <= pane.clientWidth + 1;
            });
            expect(fits).toBe(true);
            await page.reload();
            await expect(ordered(live)).toHaveText(expectedOrder);
            await release("activity");
            await expect(steps.nth(0).getByTestId("cli-inline-stats")).toHaveText("+1 −1");
            const preview = steps.nth(0).getByTestId("cli-inline-diff");
            await expect(preview.locator("code > span")).toHaveText([
                "1 // Project editor", '2-export const editor = "legacy";', /^2\+export const editor = /, "3 export const enabled = true;",
            ]);
            const backgrounds = await preview.locator("code > span").evaluateAll((lines) => lines.map((line) => getComputedStyle(line).backgroundColor));
            expect(new Set(backgrounds).size).toBe(3);
            await expect(steps.nth(1)).toContainText("실패");
            await expect(steps.nth(1).getByTestId("cli-inline-diff")).toHaveCount(0);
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
            // 끝나면 한 줄로 접히고, 누르면 창을 띄우지 않고 그 자리에서 펴진다.
            const work = answer.getByTestId("cli-work");
            const toggle = work.getByRole("button", { name: /^작업 과정/ });
            await expect(toggle).toHaveAttribute("aria-expanded", "false");
            await expect(toggle).toContainText("파일 1개 수정+1 −1");
            await expect(work.getByTestId("cli-file-change")).toHaveText([/^project-session-workspace-editor\.tsx\+1 −1$/]);
            await expect(ordered(work)).toHaveCount(0);
            await page.screenshot({ path: info.outputPath("flow-folded-390.png"), animations: "disabled" });
            await toggle.click();
            await expect(toggle).toHaveAttribute("aria-expanded", "true");
            await expect(page.getByRole("dialog", { name: "작업 과정" })).toHaveCount(0);
            await expect(ordered(work)).toHaveText([...expectedOrder, `${name}실패`]);
            await expect(work.getByTestId("cli-inline-diff")).toHaveCount(1);
            await expect(work.getByTestId("cli-file-change")).toHaveCount(0);
            await page.screenshot({ path: info.outputPath("flow-open-390.png"), animations: "disabled" });
            const edit = work.getByRole("button", { name: `${file} 변경 내용`, exact: true }).first();
            await edit.click();
            await expect(work.getByTestId("cli-inline-diff")).toHaveCount(0);
            await edit.click();
            await expect(work.getByTestId("cli-inline-diff")).toContainText("export const editor");
            // 모양은 데몬에 저장돼 이 화면을 새로 열지 않아도 바뀐다.
            for (const [style, text] of [["summary", "파일 1개 수정"], ["steps", "수정 1"]] as const) {
                await setServerSetting("display.work_flow", style);
                await expect(work).toHaveAttribute("data-look", style);
                await expect(toggle).toContainText(text);
                await expect(ordered(work)).toHaveText([...expectedOrder, `${name}실패`]);
                await page.screenshot({ path: info.outputPath(`flow-${style}-open-390.png`), animations: "disabled" });
                await toggle.click();
                await page.screenshot({ path: info.outputPath(`flow-${style}-folded-390.png`), animations: "disabled" });
                expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
                await toggle.click();
            }
            const saved = await apiCall<{ items: { role: string; content: { cli_work?: unknown } }[] }>("GET", `/sessions/${session.id}/messages`);
            expect(JSON.stringify(saved)).not.toMatch(/fixture raw command|fixture raw output|raw patch/);
            // Codex의 추론 원문은 표시용 요약과 달리 싣지 않는다.
            if (protocol === "codex_cli") expect(JSON.stringify(saved.items.find((message) => message.role === "assistant")?.content.cli_work)).not.toContain("fixture internal thinking");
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
