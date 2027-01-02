import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { frames } from "./fixture";
import { apiCall, closeModelSettings, composerCommand, composerOption, composerSetting, ensureProfile, ensureProjects, expectChoice, expectComposerSetting, login, modelSettings, openProjectSettings, script, selectChoice, sessionView, splitNewConversation, startProjectConversation, state } from "./helpers";

type Effective = { items: { key: string; effective: unknown; layers: Record<string, { value: unknown; revision: number }> }[] };
const defaultsKey = "model.default_profile";
const summaryKey = "context.summary_profile";

async function setting(project: string, key: string, value: unknown) {
    const effective = await apiCall<Effective>("GET", `/settings/effective?project_id=${project}`);
    const scope = key === summaryKey ? "server" : "project";
    const revision = effective.items.find((item) => item.key === key)?.layers[scope]?.revision ?? 0;
    return apiCall("PUT", `/settings/${scope}/${scope === "server" ? "-" : project}/${key}`, { expected_revision: revision, value });
}
async function fixture() {
    await ensureProfile();
    const { a, b } = await ensureProjects();
    const prefix = `model-default-${randomUUID()}`;
    const create = (suffix: string) => apiCall<{ id: string }>("POST", "/model-profiles", {
        name: `${prefix}-${suffix}`, protocol: "openai", base_url: `http://127.0.0.1:${state().fixturePort}/v1`, model: `fixture-default-${suffix}`,
    });
    const primary = await create("a"), secondary = await create("b");
    const backups: { project: string; key: string; value: unknown }[] = [];
    for (const [project, key] of [[a.id, defaultsKey], [a.id, summaryKey], [b.id, defaultsKey],
        [a.id, "context.early_compact"], [a.id, "context.auto_compact_percent"], [a.id, "context.input_reserve_tokens"], [a.id, "context.auto_clear_minutes"]]) {
        const effective = await apiCall<Effective>("GET", `/settings/effective?project_id=${project}`);
        backups.push({ project: project!, key: key!, value: effective.items.find((item) => item.key === key)?.layers[key === summaryKey ? "server" : "project"]?.value ?? null });
    }
    const removed = new Set<string>();
    return { a, b, primary, secondary, prefix, removed, cleanup: async () => {
        for (const backup of backups) await setting(backup.project, backup.key, backup.value);
        for (const profile of [primary, secondary]) if (!removed.has(profile.id)) await apiCall("DELETE", `/model-profiles/${profile.id}`);
    } };
}
async function openSettings(page: Page, project: { id: string; name: string }) {
    await login(page);
    await page.getByTestId("project-row").getByRole("button", { name: project.name, exact: true }).click();
    await openProjectSettings(page);
}

test("다른 대화에서 모델만 바꿔도 새 대화에 사용할 최신 추론 강도는 유지된다", async ({ page, context }) => {
    test.setTimeout(45_000);
    const f = await fixture();
    const second = await context.newPage();
    try {
        await setting(f.a.id, defaultsKey, f.primary.id);
        const sessions = await Promise.all(["first", "second", "new"].map(async (role) => {
            const title = `${role} ${f.prefix}`;
            const session = await apiCall<{ id: string }>("POST", `/projects/${f.a.id}/sessions`, { title });
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: f.a.id, resource_id: session.id });
            return { ...session, title };
        }));
        const open = async (target: Page, index: number) => {
            const session = sessions[index]!;
            await target.bringToFront();
            const sidebar = target.getByRole("button", { name: "사이드바", exact: true });
            if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
            await target.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: session.title, exact: true }).click();
            return sessionView(target, session.id);
        };
        await login(page);
        const firstView = await open(page, 0);
        await composerOption(firstView, "추론", "low");
        await second.goto("/");
        await expect(second.getByTestId("conn")).toHaveText("연결됨");
        const secondView = await open(second, 1);
        await expectComposerSetting(secondView, "추론", "low");

        await composerOption(firstView, "추론", "high");
        await composerCommand(secondView, `/model ${f.prefix}-b`);
        await expectComposerSetting(secondView, "모델 프로필", f.secondary.id);
        await expectComposerSetting(secondView, "추론", "low");
        await expectComposerSetting(firstView, "추론", "high");
        // PC 입력 중 Alt+←/→는 초안을 건드리지 않고 추론 단계만 옮기며, 끝에서는 멈춘다.
        const input = firstView.getByLabel("메시지 입력");
        await input.fill("단축키 초안");
        await input.press("Alt+ArrowLeft");
        await expectComposerSetting(firstView, "추론", "medium");
        await input.press("Alt+ArrowRight");
        await input.press("Alt+ArrowRight");
        await expectComposerSetting(firstView, "추론", "high");
        await expect(input).toHaveValue("단축키 초안");
        await firstView.getByTestId("model-effort").click();
        await expect(page.getByTestId("effort-shortcut").filter({ visible: true })).toHaveCount(1);
        await page.screenshot({ path: test.info().outputPath("effort-menu.png"), animations: "disabled" });
        // 막대에 초점이 있어도 Alt+←/→는 브라우저 뒤로 가기가 아니라 단계 이동이다.
        const slider = page.getByTestId("effort-slider").filter({ visible: true });
        await expect(slider).toBeFocused();
        const url = page.url();
        await page.keyboard.press("Alt+ArrowLeft");
        await expectComposerSetting(firstView, "추론", "medium");
        await page.keyboard.press("Alt+ArrowRight");
        await expectComposerSetting(firstView, "추론", "high");
        expect(page.url()).toBe(url);
        // 트랙의 칸을 누르면 그 단계로 옮긴다.
        const track = (await slider.boundingBox())!;
        await page.mouse.click(track.x + 14, track.y + track.height / 2);
        await expectComposerSetting(firstView, "추론", "auto");
        await page.mouse.click(track.x + track.width - 14, track.y + track.height / 2);
        await expectComposerSetting(firstView, "추론", "high");
        await slider.focus();
        await page.keyboard.press("Escape");
        await expect(firstView.getByTestId("model-effort")).toBeFocused();
        // 모델 설정 팝오버의 추론 선택도 칩 옆 막대와 같은 값을 바꾼다.
        // 팝오버에서는 모든 단계 이름이 보이고, 이름을 누르면 그 칸을 고른다.
        const panel = await modelSettings(firstView);
        const scale = panel.getByTestId("effort-scale");
        await expect(scale).toHaveAttribute("data-selected-value", "high");
        await expect(scale).toHaveAttribute("data-stops", "auto low medium high");
        const name = (await panel.getByText("MEDIUM", { exact: true }).boundingBox())!;
        await page.mouse.click(name.x + name.width / 2, name.y + name.height / 2);
        await expect(scale).toHaveAttribute("data-selected-value", "medium");
        await page.screenshot({ path: test.info().outputPath("effort-scale.png"), animations: "disabled" });
        await scale.focus();
        await page.keyboard.press("Alt+ArrowLeft");
        await expect(scale).toHaveAttribute("data-selected-value", "low");
        await page.keyboard.press("ArrowRight");
        await expect(scale).toHaveAttribute("data-selected-value", "medium");
        await closeModelSettings(firstView);
        await expectComposerSetting(firstView, "추론", "medium");
        await composerOption(firstView, "추론", "high");
        await input.fill("");
        const newView = await open(second, 2);
        await expectComposerSetting(newView, "추론", "high");
        await second.reload();
        await expectComposerSetting(newView, "추론", "high");
    } finally { await second.close(); await f.cleanup(); }
});

test("Alt+←/→는 입력창 밖에서도 현재 영역의 추론 단계만 옮긴다", async ({ page }) => {
    const f = await fixture();
    try {
        await setting(f.a.id, defaultsKey, f.primary.id);
        const title = `effort-key ${f.prefix}`;
        const session = await apiCall<{ id: string }>("POST", `/projects/${f.a.id}/sessions`, { title });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: f.a.id, resource_id: session.id });
        await login(page);
        await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title, exact: true }).click();
        const view = sessionView(page, session.id);
        await composerOption(view, "추론", "high");
        const url = page.url();
        const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await blur();
        await page.keyboard.press("Alt+ArrowLeft");
        await expectComposerSetting(view, "추론", "medium");
        // 사이드바 버튼에 초점이 있어도 같다.
        await page.getByRole("button", { name: "사이드바", exact: true }).focus();
        await page.keyboard.press("Alt+ArrowLeft");
        await expectComposerSetting(view, "추론", "low");
        expect(page.url()).toBe(url);
        // 다른 글 입력의 단어 이동은 빼앗지 않는다.
        await page.evaluate(() => {
            const input = document.createElement("input");
            input.id = "other-input";
            document.body.append(input);
            input.focus();
        });
        await page.keyboard.press("Alt+ArrowRight");
        await expectComposerSetting(view, "추론", "low");
        await page.evaluate(() => document.getElementById("other-input")!.remove());

        // 분할하면 초점이 있는 영역만 바뀐다.
        const panes = page.getByTestId("pane").filter({ visible: true });
        await splitNewConversation(panes.first(), "right");
        await expect(panes).toHaveCount(2);
        const left = panes.first(), right = panes.last();
        await expect(right).toHaveAttribute("data-focused", "true");
        await expectComposerSetting(right, "추론", "low");
        await blur();
        await page.keyboard.press("Alt+ArrowRight");
        await expectComposerSetting(right, "추론", "medium");
        await expectComposerSetting(left, "추론", "low");
        await left.getByRole("tab", { selected: true }).click();
        await expect(left).toHaveAttribute("data-focused", "true");
        await blur();
        await page.keyboard.press("Alt+ArrowLeft");
        await expectComposerSetting(left, "추론", "auto");
        await expectComposerSetting(right, "추론", "medium");
    } finally { await f.cleanup(); }
});

test("프로젝트 기본값은 새 입력창에만 적용하고 기기 선택·다른 프로젝트·기존 탭을 바꾸지 않는다", async ({ page }) => {
    const f = await fixture();
    try {
        await setting(f.a.id, defaultsKey, f.primary.id);
        await setting(f.b.id, defaultsKey, "");
        await page.addInitScript((profileId) => localStorage.setItem("grove.composer.options", JSON.stringify({
            mode: "model", profileId, agentId: null, tools: false,
        })), f.secondary.id);
        await login(page);
        const projects = page.getByTestId("project-row");
        await projects.getByRole("button", { name: f.a.name, exact: true }).click();
        await startProjectConversation(page.getByTestId("project-view").filter({ visible: true }));
        await expectComposerSetting(page, "모델 프로필", f.primary.id);
        await script({ marker: f.prefix, frames: frames.text(["default model fixture complete"]) });
        await page.getByLabel("메시지 입력").fill(f.prefix);
        await page.getByRole("button", { name: "보내기", exact: true }).click();
        const view = page.getByTestId("session-view");
        await expect(view.getByTestId("msg-assistant")).toContainText("default model fixture complete");
        const requests = await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as { model: string; messages: unknown[] }[];
        expect(requests.filter((request) => JSON.stringify(request.messages).includes(f.prefix)).map((request) => request.model)).toEqual(["fixture-default-a"]);
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem("grove.composer.options")!).profileId)).toBe(f.secondary.id);
        await setting(f.a.id, defaultsKey, f.secondary.id);
        await expectComposerSetting(view, "모델 프로필", f.primary.id);
        await page.reload();
        await expectComposerSetting(view, "모델 프로필", f.primary.id);
        await projects.getByRole("button", { name: f.b.name, exact: true }).click();
        await startProjectConversation(page.getByTestId("project-view").filter({ visible: true }));
        await expectComposerSetting(page, "모델 프로필", f.secondary.id);
    } finally { await f.cleanup(); }
});

test("폰에서 보낸 모델을 기존 PC 탭에 복원하고 다음 메시지도 그 모델로 보낸다", async ({ page, browser, baseURL }) => {
    test.setTimeout(45_000);
    const f = await fixture();
    const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
        await setting(f.a.id, defaultsKey, f.secondary.id);
        const title = `handoff ${f.prefix}`;
        const session = await apiCall<{ id: string }>("POST", `/projects/${f.a.id}/sessions`, { title });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: f.a.id, resource_id: session.id });
        const open = async (target: Page) => {
            await login(target);
            const sidebar = target.getByRole("button", { name: "사이드바", exact: true });
            if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
            await target.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title, exact: true }).click();
            return sessionView(target, session.id);
        };
        const desktop = await open(page);
        await expect(desktop.getByTestId("model-summary")).toHaveText("fixture-default-b");
        const mobile = await open(await phone.newPage());
        const choice = JSON.stringify([f.primary.id, "fixture-model"]);
        await selectChoice(await composerSetting(mobile, "모델 프로필"), choice);
        await mobile.getByLabel("메시지 입력").tap();
        for (const [view, marker] of [[mobile, "phone"], [desktop, "pc"]] as const) {
            if (marker === "pc") {
                await page.reload();
                await expect(view.getByTestId("model-summary")).toHaveText("fixture-model");
            }
            const text = `${title} ${marker}`;
            await script({ marker: text, frames: frames.text([`답변 ${marker}`]) });
            await view.getByLabel("메시지 입력").fill(text);
            await view.getByRole("button", { name: "보내기", exact: true }).click();
            await expect(view.getByTestId("msg-assistant").last()).toContainText(`답변 ${marker}`);
        }
        const turns = await apiCall<{ profile_id: string; definition: { model_selection: { model: string } } }[]>("GET", `/sessions/${session.id}/turns`);
        expect(turns.map(t => [t.profile_id, t.definition.model_selection.model])).toEqual([
            [f.primary.id, "fixture-model"], [f.primary.id, "fixture-model"],
        ]);
        await expect(desktop.getByTestId("turn-status")).toHaveCount(0);
        await composerCommand(desktop, `/model ${f.prefix}-b`);
        await expect(desktop.getByTestId("model-summary")).toHaveText("fixture-default-b");
        await page.reload();
        await expect(desktop.getByTestId("model-summary")).toHaveText("fixture-default-b");
    } finally { await phone.close(); await f.cleanup(); }
});

test("기본/요약 모델은 이름·전송 대상으로 고르고 revision 충돌에서 선택을 보존한다", async ({ page }) => {
    const f = await fixture();
    try {
        await openSettings(page, f.a);
        const search = page.getByLabel("설정 검색");
        await search.fill("기본 모델 프로필");
        const row = page.getByTestId(`setting-${defaultsKey}`);
        await selectChoice(row.getByLabel("기본 모델 프로필", { exact: true }), f.primary.id);
        await expect(row).toContainText("전송 대상:");
        await expect(row.getByRole("status").filter({ hasText: /\S/ })).toContainText("저장됨");
        await page.route(`**/api/v1/settings/project/${f.a.id}/${defaultsKey}`, async (route) => {
            await setting(f.a.id, defaultsKey, f.primary.id);
            await route.continue();
        }, { times: 1 });
        await selectChoice(row.getByLabel("기본 모델 프로필", { exact: true }), f.secondary.id);
        await expect(row.getByRole("status").filter({ hasText: /\S/ })).toContainText("내 입력은 보존");
        await expectChoice(row.getByLabel("기본 모델 프로필", { exact: true }), f.secondary.id);
        await row.getByRole("button", { name: "내 수정 적용", exact: true }).click();
        await expect(row.getByRole("status").filter({ hasText: /\S/ })).toContainText("저장됨");
        await search.fill("압축 요약 모델");
        const summary = page.getByTestId(`setting-${summaryKey}`);
        await selectChoice(summary.getByLabel("압축 요약 모델", { exact: true }), f.primary.id);
        await expect(page.getByTestId("workflow-context-compressor")).toContainText("저장됨");
        const effective = await apiCall<Effective>("GET", `/settings/effective?project_id=${f.a.id}`);
        expect(effective.items.find((item) => item.key === summaryKey)?.effective).toBe(f.primary.id);
        const session = await apiCall<{ id: string }>("POST", `/projects/${f.a.id}/sessions`, { title: `${f.prefix} context` });
        for (let i = 0; i < 3; i++) await apiCall("POST", `/sessions/${session.id}/messages`, { text: `${f.prefix} summary ${i}` });
        const baseline = await apiCall<{ reserve_tokens: number }>("GET", `/sessions/${session.id}/context?profile_id=${f.secondary.id}`);
        const previousReserve = effective.items.find((item) => item.key === "context.input_reserve_tokens")!.effective as number;
        await search.fill("긴 대화 일찍 압축");
        const early = page.getByTestId("setting-context.early_compact");
        const earlyValue = async () => (await apiCall<Effective>("GET", `/settings/effective?project_id=${f.a.id}`)).items.find((item) => item.key === "context.early_compact")?.effective;
        expect(await earlyValue()).toBe(false);
        for (const on of [true, false]) {
            await selectChoice(early.getByLabel("긴 대화 일찍 압축", { exact: true }), String(on));
            await expect.poll(earlyValue).toBe(on);
        }
        for (const [key, query, value] of [
            ["context.auto_compact_percent", "자동 압축 기준", "50"],
            ["context.auto_clear_minutes", "idle 뒤 이전 대화", "10"],
        ]) {
            await search.fill(query!);
            const control = page.getByTestId(`setting-${key}`);
            await control.getByRole("spinbutton").fill(value!);
            await control.getByRole("spinbutton").blur();
            await expect(control.getByRole("status").filter({ hasText: /\S/ })).toContainText("저장됨");
        }
        // 화면에서 묻지 않는 고정값도 직접 저장하면 그대로 적용된다.
        await apiCall("PUT", `/settings/project/${f.a.id}/context.input_reserve_tokens`, {
            expected_revision: effective.items.find((item) => item.key === "context.input_reserve_tokens")!.layers.project?.revision ?? 0, value: 500,
        });
        const usage = await apiCall<{ reserve_tokens: number; auto_clear_minutes: number }>("GET", `/sessions/${session.id}/context?profile_id=${f.secondary.id}`);
        expect(usage.reserve_tokens - baseline.reserve_tokens).toBe(500 - previousReserve);
        expect(usage.auto_clear_minutes).toBe(10);
        await script({ marker: f.prefix, frames: frames.text(["selected summary model fixture"]) });
        const compacted = await apiCall<{ compacted: boolean; message: { content: { profile_id: string; summary: string } } }>(
            "POST", `/sessions/${session.id}/compact`, { profile_id: f.secondary.id });
        expect(compacted.compacted).toBe(true);
        expect(compacted.message.content).toMatchObject({ profile_id: f.primary.id, summary: "selected summary model fixture" });
        const requests = await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as { model: string; messages: unknown[] }[];
        expect(requests.filter((request) => JSON.stringify(request.messages).includes(f.prefix)).map((request) => request.model)).toEqual(["fixture-default-a"]);
        await search.fill("압축 요약 모델");
        await selectChoice(summary.getByLabel("압축 요약 모델", { exact: true }), "");
        await expect(page.getByTestId("workflow-context-compressor")).toContainText("저장됨");
        await expectChoice(summary.getByLabel("압축 요약 모델", { exact: true }), "");
    } finally { await f.cleanup(); }
});

test("선택한 프로필이 삭제돼도 다른 공급자로 보내지 않고 선택과 미전송 입력을 유지한다", async ({ page }) => {
    const f = await fixture();
    try {
        await setting(f.a.id, defaultsKey, "");
        await page.addInitScript((profileId) => localStorage.setItem("grove.composer.options", JSON.stringify({
            mode: "model", profileId, agentId: null, tools: false,
        })), f.primary.id);
        await login(page);
        await page.getByTestId("project-row").getByRole("button", { name: f.a.name, exact: true }).click();
        await startProjectConversation(page.getByTestId("project-view").filter({ visible: true }));
        const area = page.getByLabel("메시지 입력");
        await expectComposerSetting(page, "모델 프로필", f.primary.id);
        await area.fill(`${f.prefix} never send implicitly`);
        await apiCall("DELETE", `/model-profiles/${f.primary.id}`);
        f.removed.add(f.primary.id);
        await expect(page.getByTestId("profile-missing")).toBeVisible();
        await expectComposerSetting(page, "모델 프로필", f.primary.id);
        await expect(page.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
        const draftTab = page.getByRole("tab", { selected: true }).getByTestId("tab-title").filter({ visible: true });
        const draftTitle = (await draftTab.innerText()).trim();
        await page.reload();
        await page.getByRole("tab").getByRole("button", { name: draftTitle, exact: true }).click();
        await expect(page.getByTestId("profile-missing")).toBeVisible();
        await expect(area).toHaveValue(`${f.prefix} never send implicitly`);
        const mutations: string[] = [];
        page.on("request", (request) => {
            if (request.method() === "POST" && /\/(sessions|turns)$/.test(new URL(request.url()).pathname)) mutations.push(request.url());
        });
        await area.press("Control+Enter");
        expect(mutations).toEqual([]);
        await selectChoice(await composerSetting(page, "모델 프로필"), f.secondary.id);
        await closeModelSettings(page);
        await expect(page.getByTestId("profile-missing")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "보내기", exact: true })).toBeEnabled();
    } finally { await f.cleanup(); }
});

test("기본값 조회 실패는 임의 모델로 보내지 않고 재확인 후 같은 입력을 이어 쓴다", async ({ page }) => {
    const f = await fixture();
    try {
        await setting(f.a.id, defaultsKey, f.primary.id);
        await page.route(`**/api/v1/settings/effective?project_id=${f.a.id}`, (route) => route.fulfill({
            status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "fixture_unavailable", message: "fixture unavailable", retryable: true } }),
        }));
        await login(page);
        await page.getByTestId("project-row").getByRole("button", { name: f.a.name, exact: true }).click();
        await startProjectConversation(page.getByTestId("project-view").filter({ visible: true }));
        await page.getByLabel("메시지 입력").fill("keep while defaults unavailable");
        await expect(page.getByText("모델 선택 정보를 불러오지 못했습니다.", { exact: false })).toBeVisible();
        await expect(page.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
        await page.unrouteAll();
        await page.getByRole("button", { name: "모델 설정 다시 확인", exact: true }).click();
        await expectComposerSetting(page, "모델 프로필", f.primary.id);
        await expect(page.getByLabel("메시지 입력")).toHaveValue("keep while defaults unavailable");
        await expect(page.getByRole("button", { name: "보내기", exact: true })).toBeEnabled();
    } finally { await page.unrouteAll(); await f.cleanup(); }
});
