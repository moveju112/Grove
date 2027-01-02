import { type Locator, type Page, expect, test } from "@playwright/test";
import { allTabs, emptyLayout, type Layout } from "../app/state/layout";
import { projectLayout } from "../app/state/projectLayout";
import { workspaceTabs, workspaceTabsKey } from "../app/state/workspaceTabs";

/// 특정 대화 화면. 앞선 시험이 분할 배치를 남겨 대화 화면이 여러 개일 수 있어 항상 대화 ID로 고른다.
export function sessionView(page: Page, sessionId: string): Locator {
    return page.locator(`[data-testid="session-view"][data-session="${sessionId}"]`);
}

export function settingsGroupHeader(row: Locator): Locator {
    return row.locator("xpath=ancestor::*[@data-ui='settings-group'][1]").locator(":scope > header");
}

export async function openAddMenu(page: Page) {
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
    await page.getByRole("button", { name: "프로젝트·폴더 추가", exact: true }).click();
    const menu = page.getByRole("menu").filter({ visible: true });
    await expect(menu.getByRole("menuitem", { name: "프로젝트 추가", exact: true })).toBeVisible();
    return menu;
}

export async function openUsage(page: Page) {
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
    await page.getByRole("button", { name: "사용량", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "사용량", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveJSProperty("open", true);
    expect(await dialog.evaluate((node) => node.matches(":modal"))).toBe(true);
    await expect.poll(() => dialog.evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).isIdentity)).toBe(true);
    const panel = dialog.getByTestId("usage-panel");
    await expect(panel).toBeVisible();
    if (page.viewportSize()!.width <= 760) await expect(page.getByTestId("mobile-drawer-left")).toBeHidden();
    return panel;
}

export async function openAddProject(page: Page) {
    const menu = await openAddMenu(page);
    await menu.getByRole("menuitem", { name: "프로젝트 추가", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "프로젝트 추가", exact: true });
    await expect(dialog).toBeVisible();
    return dialog;
}

export async function startProjectConversation(view: Locator) {
    if (view.page().viewportSize()!.width > 760) {
        const input = view.getByLabel("메시지 입력", { exact: true });
        const back = projectScreenButton(view.page());
        await expect(input.or(back).first()).toBeVisible();
        if (!await input.isVisible()) await back.click();
        await view.getByLabel("메시지 입력", { exact: true }).click();
    }
    else await view.page().getByRole("banner").getByRole("button", { name: "새 대화", exact: true }).click();
    await expect(view.getByLabel("메시지 입력", { exact: true })).toBeFocused();
}

export async function splitNewConversation(pane: Locator, edge: "right" | "bottom") {
    const target = pane.page().locator(`[data-testid="pane"][data-leaf="${await pane.getAttribute("data-leaf")}"]`);
    const bounds = (await target.boundingBox())!;
    await target.getByRole("button", { name: "새 대화 탭", exact: true }).dragTo(target, {
        targetPosition: edge === "right"
            ? { x: bounds.width - 12, y: bounds.height / 2 }
            : { x: bounds.width / 2, y: bounds.height - 12 },
    });
}

export async function splitRecentItem(row: Locator) {
    // 프로젝트 분할에서는 영역마다 초점 pane이 있으므로 선택된 프로젝트의 것을 고른다.
    const pane = row.page().locator('[data-project-focused="true"]').getByTestId("pane").and(row.page().locator('[data-focused="true"]')).filter({ visible: true });
    const bounds = (await pane.boundingBox())!;
    await row.getByRole("button").first().dragTo(pane, {
        targetPosition: { x: bounds.width - 12, y: bounds.height / 2 },
    });
}

// 승인 대기 시험은 기본 전체 권한에 기대지 않고 격리된 시험 프로젝트의 정책을 명시한다.
export async function requireToolApproval(projectId: string) {
    await setProjectToolPermission(projectId, "ask", false);
}

/// 프로젝트 덮어쓰기를 지워 서버 기본 도구 권한으로 되돌린다. 시험 서버는 spec 사이에 상태를 공유한다.
export async function resetToolPermission(projectId: string) {
    await setProjectToolPermission(projectId, null, null);
}

async function setProjectToolPermission(projectId: string, mode: "ask" | null, fullAccess: boolean | null) {
    const settings = await apiCall<{ items: { key: string; layers: { project?: { revision: number } } }[] }>(
        "GET", `/settings/effective?project_id=${projectId}`);
    for (const [key, value] of [["tools.mode", mode], ["tools.full_access", fullAccess]] as const) {
        const permission = settings.items.find((item) => item.key === key)!;
        if (value === null && !permission.layers.project) continue;
        await apiCall("PUT", `/settings/project/${projectId}/${key}`, {
            expected_revision: permission.layers.project?.revision ?? 0, value,
        });
    }
}

/// 탭 패널 또는 상세 대화상자의 실제 사용자 진입점을 연다.
export async function openDetails(panel: Locator, tool?: string, scope: Locator | Page = panel.page()) {
    if (tool) await openTool(scope, tool);
    await expect(panel).toBeAttached();
    const tab = panel.locator("xpath=ancestor-or-self::*[@role='tabpanel' and ancestor::*[@data-testid='tool-dock']]").first();
    if (await tab.count()) {
        const button = panel.page().locator(`[role=tab][aria-controls="${await tab.getAttribute("id")}"]`);
        await openToolDock(button);
        await button.click();
    }
    const popup = panel.locator("xpath=ancestor-or-self::*[@popover and not(@role='tooltip')] | ./*[@popover and not(@role='tooltip')]").first();
    if (await popup.count() && !(await popup.isVisible())) {
        await panel.page().getByRole("button").and(panel.page().locator(`[aria-controls="${await popup.getAttribute("id")}"]`)).click();
    }
    const trigger = panel.locator('button[aria-haspopup="dialog"]:not([aria-controls])').filter({ visible: true }).first();
    if (await trigger.count() && !(await panel.getByRole("dialog").count())) {
        await trigger.click();
        await expect(panel.getByRole("dialog")).toBeVisible();
    }
    await expect(panel).toBeVisible();
}

/// 탭이 숨겨져 있으면 같은 pane의 패널 버튼으로 먼저 연다.
async function openToolDock(tab: Locator) {
    if (await tab.isVisible()) return;
    const host = tab.locator("xpath=ancestor::*[@data-ui='side-host'][1]");
    await focusToolPane(host);
    await paneTrigger(host).click();
    await expect(tab).toBeVisible();
}

/// 데스크톱 탭 줄과 모바일 본문 헤더에서 같은 pane의 패널 버튼을 찾는다.
export function toolTrigger(scope: Locator | Page) {
    return paneTrigger(toolHost(scope));
}

/// 대화·프로젝트 화면과 그 옆 패널을 함께 담는 자리.
const toolHost = (scope: Locator | Page) => scope.locator('[data-ui="workbench"]').filter({ visible: true }).first()
    .locator("xpath=ancestor::*[@data-ui='side-host'][1]");

/// 화면의 도구 패널. 넓은 화면에서는 대화 옆에 있어 대화 요소 안에서 찾을 수 없다.
export function toolDock(scope: Locator | Page) {
    return scope.locator('[data-ui="workbench"]').first().locator("xpath=ancestor::*[@data-ui='side-host'][1]").getByTestId("tool-dock");
}

/// 도구 패널 머리줄의 대화 메뉴를 연다.
export async function openSessionMenu(scope: Locator | Page) {
    await focusToolPane(toolHost(scope));
    const trigger = toolTrigger(scope);
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
    const dock = toolDock(scope);
    await dock.getByRole("button", { name: "대화 메뉴", exact: true }).click();
    const menu = dock.getByRole("dialog", { name: "대화 메뉴", exact: true });
    await expect(menu).toBeVisible();
    return menu;
}

/// 모바일은 같은 버튼을 상단 바에 둔다.
function paneTrigger(host: Locator) {
    const named = { name: "도구 패널", exact: true } as const;
    return host.getByTestId("pane").getByRole("button", named)
        .or(host.page().getByRole("banner").getByRole("button", named));
}

async function focusToolPane(host: Locator) {
    const pane = host.getByTestId("pane");
    const activeTab = pane.getByRole("tablist", { name: "열린 대화와 화면" }).getByRole("tab", { selected: true }).getByTestId("tab-title");
    if (await pane.getAttribute("data-focused") === "false" && await activeTab.isVisible()) await activeTab.focus();
}

/// 보이는 대화·프로젝트 화면의 도구 탭을 연다.
export async function openTool(scope: Locator | Page, name: string) {
    await focusToolPane(toolHost(scope));
    const trigger = toolTrigger(scope);
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
    const tab = toolDock(scope).getByRole("tab", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`) });
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
}

/// 열린 도구 패널의 탭이 넘치지 않고 모두 보이는지 확인한다. 좁은 화면에서 탭이 많으면 3칸씩 두 줄로 놓는다.
export async function expectToolTabsFit(scope: Locator | Page, narrow: boolean) {
    const strip = toolDock(scope).filter({ visible: true }).getByRole("tablist", { name: /도구$/ });
    const shape = await strip.evaluate((node) => ({
        overflow: node.scrollWidth - node.clientWidth,
        tabs: [...node.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => {
            const box = tab.getBoundingClientRect();
            return { name: tab.textContent ?? "", clipped: tab.scrollWidth - tab.clientWidth, width: box.width, height: box.height, top: Math.round(box.top) };
        }),
    }));
    expect(shape.overflow, JSON.stringify(shape)).toBeLessThanOrEqual(1);
    for (const tab of shape.tabs) {
        expect(tab.clipped, `${tab.name} 탭의 글자가 칸을 넘침`).toBeLessThanOrEqual(0);
        if (narrow) {
            expect(tab.width, tab.name).toBeGreaterThanOrEqual(44);
            expect(tab.height, tab.name).toBeGreaterThanOrEqual(44);
        }
    }
    expect(new Set(shape.tabs.map((tab) => tab.top)).size).toBe(narrow && shape.tabs.length > 4 ? Math.ceil(shape.tabs.length / 3) : 1);
}

export async function openContext(view: Locator) {
    await view.getByRole("button", { name: "context 사용량", exact: true }).click();
    const panel = view.page().getByRole("dialog", { name: "context 사용량", exact: true });
    await expect(panel).toBeVisible();
    return panel;
}

/// 프로젝트 화면(새 대화)으로 가는 조작. 상단 바가 있으면 현재 위치에서, 없는 넓은 화면은 탭 줄의 새 대화 탭에서 연다.
export function projectScreenButton(page: Page) {
    return page.getByTestId("navigation-context").getByRole("button", { name: /프로젝트 화면으로$/ })
        .or(page.locator('[data-testid="workspace"]:not(:has([role="banner"])) [data-testid="pane"][data-focused="true"]')
            .getByRole("button", { name: "새 대화 탭", exact: true }))
        .filter({ visible: true }).first();
}

/// 지금 고른 프로젝트. 넓은 화면은 사이드바의 행, 좁은 화면은 상단 바로 확인한다.
export async function expectSelectedProject(page: Page, name: string) {
    const narrow = page.viewportSize()!.width <= 760;
    await expect(narrow ? page.getByTestId("navigation-context")
        : page.getByTestId("sidebar").getByTestId("project-row").locator('[aria-current="page"]')).toContainText(name);
}

/// 사이드바에서 고른 프로젝트가 복원된 대화 탭을 보이면 현재 위치의 프로젝트 화면으로 돌아간다.
/// 시험 서버는 spec 사이에 프로젝트별 공유 탭을 남기므로 프로젝트 화면이 바로 열린다고 가정하지 않는다.
export async function showProjectView(page: Page) {
    const view = page.getByTestId("project-view").filter({ visible: true }).first();
    const back = projectScreenButton(page);
    await expect(view.or(back).first()).toBeVisible();
    if (!await view.isVisible()) await back.click();
    await expect(view).toBeVisible();
    return view;
}

/// 프로젝트 도구에서 파일을 별도 탭으로 연다.
export async function openProjectFiles(page: Page) {
    const head = await showProjectView(page);
    await openTool(head, "파일");
    await page.getByRole("button", { name: "파일 탭으로 열기", exact: true }).filter({ visible: true }).click();
    // 닫히는 중인 도구 패널의 파일 화면에 조작하지 않도록 파일 탭만 남을 때까지 기다린다.
    await expect(page.getByTestId("tool-dock").getByTestId("files-view").filter({ visible: true })).toHaveCount(0);
    await expect(page.getByTestId("files-view").filter({ visible: true })).toHaveCount(1);
}

export async function openProjectTerminal(page: Page, projectName: string, terminalName: string) {
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
    await page.getByTestId("project-row").getByRole("button", { name: projectName, exact: true }).click();
    const projectScreen = projectScreenButton(page);
    if (await projectScreen.isVisible()) await projectScreen.click();
    const project = page.getByTestId("project-view").filter({ visible: true }).first();
    const list = toolDock(project).getByTestId("terminal-list");
    await openDetails(list, "터미널", project);
    await list.getByRole("button", { name: terminalName, exact: true }).click();
}

/// 현재 프로젝트 화면의 도구 패널에서 프로젝트 범위 설정을 연다.
export async function openProjectSettings(page: Page) {
    const pane = page.locator('[data-testid="pane"][data-focused="true"]').filter({ visible: true });
    const view = pane.getByTestId("project-view").filter({ visible: true });
    const back = projectScreenButton(page);
    await expect(view.or(back).first()).toBeVisible();
    if (!await view.isVisible()) await back.click();
    await expect(view).toBeVisible();
    await openTool(view, "설정");
    await toolDock(view).getByRole("button", { name: "프로젝트 설정", exact: true }).click();
    await expect(page.getByTestId("settings")).toBeVisible();
}

export async function modelSettings(scope: Locator | Page) {
    const page = "page" in scope ? scope.page() : scope;
    await page.bringToFront();
    const trigger = scope.getByRole("button", { name: "모델 설정", exact: true });
    if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
    const panel = page.getByTestId("model-settings").filter({ visible: true });
    await expect(panel).toBeVisible();
    return panel;
}

export async function composerSetting(scope: Locator | Page, label: string) {
    // 추론 단계는 모델 설정 안이 아니라 입력창 칩 옆의 메뉴 버튼이다.
    if (label === "추론") return scope.getByRole("button", { name: "추론", exact: true });
    return (await modelSettings(scope)).getByRole(label === "모델 프로필" ? "button" : label === "Fast" ? "switch" : "combobox", { name: label, exact: true });
}

export async function closeModelSettings(scope: Locator | Page) {
    const page = "page" in scope ? scope.page() : scope;
    const panel = page.getByTestId("model-settings").filter({ visible: true });
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(scope.getByRole("button", { name: "모델 설정", exact: true })).toBeFocused();
}

export async function expectComposerSetting(scope: Locator | Page, label: string, value: string) {
    const page = "page" in scope ? scope.page() : scope;
    const focused = await page.evaluateHandle(() => document.activeElement as HTMLElement);
    const control = await composerSetting(scope, label);
    if (label === "추론") {
        await expectChoice(control, value);
        await focused.dispose();
        return;
    }
    if (label === "Fast") await expect(control).toBeChecked({ checked: value === "true" });
    else await expectChoice(control, value);
    await closeModelSettings(scope);
    // 조회용 단언이 다른 pane을 활성화한 채 남기지 않는다.
    await focused.evaluate((node) => node.focus());
    await focused.dispose();
}

export async function composerOption(view: Locator, label: string, value: string | boolean) {
    if (label === "보내기 방식" || label === "도구") {
        const command = label === "도구" ? `/tools ${value ? "on" : "off"}` : `/save ${value === "save" ? "on" : "off"}`;
        await composerCommand(view, command);
        return;
    }
    if (label === "추론") {
        await selectChoice(await composerSetting(view, label), String(value));
        return;
    }
    if (["모델 프로필", "Fast"].includes(label)) {
        const control = await composerSetting(view, label);
        if (label === "Fast") await control.setChecked(String(value) === "true");
        else await selectChoice(control, String(value));
        await closeModelSettings(view);
        return;
    }
    await selectChoice(view.getByLabel(label, { exact: true }), String(value));
}

export async function runningSendMode(page: Page, value: "queue" | "steer" | "interrupt") {
    await openSettings(page, "daemon");
    await page.getByLabel("설정 검색", { exact: true }).fill("실행 중 보내기 방식");
    await selectChoice(page.getByTestId("setting-composer.running_send").getByLabel("실행 중 보내기 방식", { exact: true }), value);
    await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
}

export async function composerCommand(view: Locator, command: string) {
    await expect(view.page().locator("[data-mobile-drawer][open]")).toHaveCount(0);
    const box = view.getByLabel("메시지 입력", { exact: true });
    const text = () => box.evaluate((node) => node instanceof HTMLTextAreaElement ? node.value : (node as HTMLElement).innerText);
    const draft = await text();
    await box.fill(command);
    await box.press("Control+Enter");
    await expect.poll(text).toBe("");
    await box.fill(draft);
}

export async function profileAction(row: Locator, label: string) {
    const menu = row.getByTestId("profile-heading").getByRole("button", { name: / 관리$/ });
    if (await menu.getAttribute("aria-expanded") !== "true") await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    const popup = row.page().locator(`[id=${JSON.stringify(await menu.getAttribute("aria-controls"))}]`);
    await popup.getByRole("button", { name: label, exact: true }).click();
}
import { mkdtempSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ISSUANCE_PASSWORD, STATE } from "./global-setup";

export type E2EState = { work: string; token: string; projA: string; projB: string; fixturePort: number; cliDir?: string };

export function state(): E2EState {
    return JSON.parse(readFileSync(STATE, "utf8")) as E2EState;
}

const BASE = "http://127.0.0.1:17741";
let n = 0;

/// 시험 준비용 로컬 API 호출. UI 동작 검증은 브라우저로 한다.
export async function apiCall<T>(method: string, path: string, body?: unknown, token = state().token): Promise<T> {
    return apiCallAt<T>(BASE, token, method, path, body);
}

// 시험 서버 하나를 모든 시험이 이어서 쓴다. 앞 시험이 남긴 대화 탭은 새 화면에 이어서 열리고,
// 남긴 CLI 연결은 기본 모델이 되므로 시험마다 첫 호출 전에 비운다.
let preparedFor = "";
let prepared = Promise.resolve();

async function clearLeftovers() {
    // apiCall은 이 정리가 끝나기를 기다리므로 바로 요청한다.
    const local: typeof apiCall = (method, path, body) => request(BASE, state().token, method, path, body);
    for (;;) {
        const { layout } = await local<{ layout: Layout | null }>("GET", "/layouts/workspace-resume");
        const project = layout && allTabs(layout)[0]?.project_id;
        if (!project) break;
        await saveWorkspaceTabs(local, project, emptyLayout());
    }
    const profiles = await local<{ id: string; name: string }[]>("GET", "/model-profiles");
    for (const profile of profiles) if (profile.name !== "fixture") await local("DELETE", `/model-profiles/${profile.id}`);
    // Canopy를 처음 열 때 뜨는 안내가 다른 시험의 화면을 가리지 않게 닫아 둔다.
    await local("POST", "/main/guide/close");
}

async function apiCallAt<T>(base: string, token: string, method: string, path: string, body?: unknown): Promise<T> {
    const current = `${test.info().testId}:${test.info().retry}:${test.info().repeatEachIndex}`;
    if (base === BASE && preparedFor !== current) {
        preparedFor = current;
        prepared = clearLeftovers();
    }
    await prepared;
    return request<T>(base, token, method, path, body);
}

async function request<T>(base: string, token: string, method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(new URL("/api/v1" + path, base), {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": `e2e-${Date.now()}-${n++}` },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const t = await r.text();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t}`);
    return (t ? JSON.parse(t) : null) as T;
}

/// 시험용 링크는 격리 데몬에 미리 설정한 발급 비밀번호를 함께 보낸다.
export function issueTestPairing<T = { id: string; code: string }>(name: string, password: string, base = BASE, token = state().token) {
    return apiCallAt<T>(base, token, "POST", "/pairings", { name, password, issuance_password: ISSUANCE_PASSWORD });
}

/// 프로젝트를 워크스페이스(worktree)를 쓰는 프로젝트 모드로 바꾼다. 새 프로젝트는 단일 모드다.
export async function useWorkspaces(projectId: string): Promise<void> {
    const p = await apiCall<{ revision: number }>("GET", `/projects/${projectId}`);
    await apiCall("PATCH", `/projects/${projectId}`, { expected_revision: p.revision, workspace_mode: "project" });
}

/// 바이너리/텍스트 원문 GET(검증용).
export async function apiText(path: string): Promise<string> {
    const r = await fetch(BASE + "/api/v1" + path, { headers: { authorization: `Bearer ${state().token}` } });
    if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
    return r.text();
}

export async function script(step: { frames: string[]; delayMs?: number; hang?: boolean; marker?: string; status?: number; error?: string }) {
    await fetch(`http://127.0.0.1:${state().fixturePort}/script`, {
        method: "POST", body: JSON.stringify({ ...step, owner: `${test.info().testId}:${test.info().retry}` }),
    });
}

/// `hang`으로 멈춰 둔 응답을 정상 완료한다.
export async function releaseScript() {
    await fetch(`http://127.0.0.1:${state().fixturePort}/release`, { method: "POST" });
}

/// 접은 사이드바는 상태가 있는 대화부터 여섯 개만 보인다. 앞선 시험이 남긴 대화가 자리를 모두 차지하지 않게 숨긴다.
export async function hideOtherRecents(sessionId: string) {
    const { items } = await apiCall<{ items: { id: string; revision: number; resource_id: string }[] }>("GET", "/recent?filter=all&limit=200");
    for (const item of items) {
        if (item.resource_id !== sessionId) await apiCall("PATCH", `/recent/${item.id}`, { expected_revision: item.revision, hidden: true });
    }
}

export async function ensureProjects(): Promise<{ a: { id: string; name: string }; b: { id: string; name: string } }> {
    const s = state();
    const list = await apiCall<{ id: string; root_path: string; name: string }[]>("GET", "/projects");
    const find = async (root: string) => list.find((p) => p.root_path === root) ?? (await apiCall<{ id: string; name: string }>("POST", "/projects", { root_path: root }));
    return { a: await find(s.projA), b: await find(s.projB) };
}

/// 이 시험만 쓰는 프로젝트. 공용 프로젝트는 앞선 시험의 파일이 쌓여 찾는 파일이 다음 페이지로 밀릴 수 있다.
export async function freshProject(prefix: string): Promise<{ id: string; name: string; root_path: string }> {
    return apiCall("POST", "/projects", { root_path: mkdtempSync(join(dirname(state().projA), prefix)) });
}

/// 프로젝트의 공유 대화 탭을 이 시험의 배치로 맞춘다. 같은 프로젝트를 쓴 앞 시험의 탭이 기기 배치에 합쳐지지 않게 한다.
/// 서버는 마지막에 저장한 공유 탭의 프로젝트에서 이어가므로, 처음 보일 프로젝트를 마지막에 맞춘다.
export const setWorkspaceTabs = (projectId: string, layout: Layout) => saveWorkspaceTabs(apiCall, projectId, layout);

async function saveWorkspaceTabs(call: typeof apiCall, projectId: string, layout: Layout) {
    const path = `/layouts/${workspaceTabsKey(projectId)}`;
    const tabs = workspaceTabs(projectLayout(layout, projectId));
    for (let attempt = 0; ; attempt++) {
        const { revision } = await call<{ revision: number }>("GET", path);
        try {
            await call("PUT", path, { expected_revision: revision, layout: tabs });
            return;
        } catch (error) {
            // 닫히는 화면이 보낸 마지막 저장이 조회와 저장 사이에 도착하면 최신 revision으로 다시 맞춘다.
            if (attempt === 2 || !String(error).includes("revision_conflict")) throw error;
        }
    }
}

export async function ensureProfile(): Promise<string> {
    const list = await apiCall<{ id: string; name: string }[]>("GET", "/model-profiles");
    const f = list.find((p) => p.name === "fixture");
    if (f) return f.id;
    const sec = await apiCall<{ id: string }>("POST", "/secrets", { label: "fixture", value: "sk-e2e-fixture-0000" });
    const p = await apiCall<{ id: string }>("POST", "/model-profiles", {
        name: "fixture",
        protocol: "openai",
        base_url: `http://127.0.0.1:${state().fixturePort}/v1`,
        model: "fixture-model",
        secret_id: sec.id,
    });
    return p.id;
}

export async function registerBrowser(page: Page, base = BASE, local = state().token, name = "E2E 테스트 브라우저") {
    const password = "test-only browser pairing password";
    const link = await issueTestPairing(name, password, base, local);
    const request = await apiCallAt<{ code: string }>(base, local, "POST", "/auth/pairing", { code: link.code, password, name });
    const { device_id: id } = await apiCallAt<{ device_id: string }>(base, local, "POST", `/pairings/${link.id}/requests/${request.code.split(".")[0]}`, {});
    const response = await page.request.post(new URL("/api/v1/auth/pairing/claim", base).href, { data: { code: request.code } });
    expect(response.status()).toBe(200);
    const { access_token: token } = await response.json() as { access_token: string };
    return { id, token };
}

/// 기기가 함께 쓰는 선택은 데몬에 남는다. 시험마다 새 브라우저처럼 시작하도록 정한 적 없는 상태로 돌린다.
const SHARED_CHOICES = ["composer.running_send", "composer.last_model", "display.recent_windows", "display.recent_window",
    "display.all_models", "display.project_sort", "display.project_order"];
async function resetSharedChoices() {
    const { items } = await apiCall<{ items: { key: string; layers: { server?: { value: unknown; revision: number } } }[] }>("GET", "/settings/effective");
    for (const { key, layers: { server } } of items) {
        if (SHARED_CHOICES.includes(key) && server && server.value !== null) await apiCall("PUT", `/settings/server/-/${key}`, { expected_revision: server.revision, value: null });
    }
}

export async function sharedChoice(key: string) {
    const { items } = await apiCall<{ items: { key: string; effective: unknown }[] }>("GET", "/settings/effective");
    return items.find((item) => item.key === key)!.effective;
}

export async function login(page: Page, { keepShared = false } = {}) {
    if (!keepShared) await resetSharedChoices();
    const device = await registerBrowser(page);
    await page.goto("/");
    await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" });
    await finishSetup(page);
    await expect(page.getByTestId("conn")).toHaveText("연결됨", { timeout: 15_000 });
    return device;
}

export async function finishSetup(page: Page, allowDaemon = true) {
    const wizard = page.getByTestId("setup-wizard");
    const conn = page.getByTestId("conn");
    for (let step = 0; step < (allowDaemon ? 5 : 2); step++) {
        const next = wizard.getByRole("button", { name: /^(다음|설정 완료)$/ });
        await expect(next.or(conn).first()).toBeVisible({ timeout: 15_000 });
        if (await conn.isVisible()) return;
        if (!allowDaemon) await expect(wizard).toContainText("로컬 설정");
        await next.click();
    }
}

/// 데몬이 공유하는 설정을 화면을 거치지 않고 정한다.
export async function setServerSetting(key: string, value: unknown) {
    const { items } = await apiCall<{ items: { key: string; layers: { server?: { revision: number } } }[] }>("GET", "/settings/effective");
    await apiCall("PUT", `/settings/server/-/${key}`, { expected_revision: items.find((item) => item.key === key)!.layers.server?.revision ?? 0, value });
}

export async function openSettings(page: Page, area: "local" | "daemon" = "daemon") {
    if (page.viewportSize()!.width <= 760) {
        const trigger = page.getByRole("button", { name: "사이드바", exact: true });
        if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
        const drawer = page.getByTestId("mobile-drawer-left");
        await drawer.getByRole("button", { name: "설정", exact: true }).click();
        await expect(drawer).toHaveJSProperty("open", false);
    } else await page.getByTestId("sidebar").or(page.getByTestId("sidebar-rail"))
        .getByRole("button", { name: "설정", exact: true }).click();
    await page.getByTestId("settings").getByRole("tab", { name: area === "local" ? "로컬 설정" : "데몬 설정", exact: true }).click();
}

export async function activateMobileTab(page: Page, title: string) {
    await page.getByRole("button", { name: "열린 세션", exact: true }).click();
    const drawer = page.getByTestId("mobile-drawer-right");
    await drawer.getByRole("button", { name: title, exact: true }).click();
    await expect(drawer).toHaveJSProperty("open", false);
}

export async function closeMobileSidebar(page: Page) {
    if (await page.getByRole("button", { name: "사이드바", exact: true }).getAttribute("aria-expanded") === "true") {
        const drawer = page.getByTestId("mobile-drawer-left");
        await drawer.getByRole("button", { name: "탐색 메뉴 닫기", exact: true }).click();
        await expect(drawer).toHaveJSProperty("open", false);
    }
    if (page.viewportSize()!.width <= 760) await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", false);
}

/// 실제 선택창이나 모델 하위 메뉴를 열어 값을 고른다.
export async function selectChoice(control: Locator, value: string) {
    control = control.and(control.page().locator("button"));
    if (await control.getAttribute("data-testid") === "model-effort") {
        // 추론 막대는 키보드로 한 칸씩 옮긴다(마우스·터치 프로젝트 공통). 목록에 없는 현재 값은 ←로 auto에 닿은 뒤 출발한다.
        const stops = await effortStops(control);
        const target = stops.indexOf(value);
        if (target < 0) throw new Error(`추론 막대에 ${value} 칸이 없습니다: ${stops.join(", ")}`);
        const slider = control.page().getByTestId("effort-slider").filter({ visible: true });
        let at = stops.indexOf((await control.getAttribute("data-selected-value")) ?? "");
        if (at < 0) {
            await slider.press("ArrowLeft");
            await expect(control).toHaveAttribute("data-selected-value", stops[0]!);
            at = 0;
        }
        while (at !== target) {
            const forward = target > at;
            await slider.press(forward ? "ArrowRight" : "ArrowLeft");
            at += forward ? 1 : -1;
            await expect(control).toHaveAttribute("data-selected-value", stops[at]!);
        }
        await control.page().keyboard.press("Escape");
        await expect(control).toHaveAttribute("aria-expanded", "false");
        return;
    }
    if (await control.getAttribute("aria-haspopup") === "menu") {
        if (value === "" || value === "__role_disabled__") {
            if (await control.getAttribute("aria-expanded") !== "true") await control.click();
            const id = await control.getAttribute("aria-controls");
            await control.page().locator(`[id=${JSON.stringify(id)}]`).getByRole("menuitemradio")
                .and(control.page().locator(`[data-option-value=${JSON.stringify(value)}]`)).click();
            await expect(control).toHaveAttribute("data-selected-value", value);
            return;
        }
        const profileId = value.startsWith("[") ? (JSON.parse(value) as string[])[0]! : value;
        const option = (await modelChoices(control, profileId)).and(control.page().locator(`[data-option-value=${JSON.stringify(value)}]`));
        // 최신 버전만 보이는 목록에서 이전 버전을 고르면 사용자처럼 전체 목록을 켠다.
        const showAll = control.page().getByTestId(`model-profile-models-${profileId}`).filter({ visible: true })
            .getByRole("menuitemcheckbox", { name: /^전체 모델 보기/ });
        await expect(option.or(showAll).first()).toBeVisible();
        if (!await option.isVisible()) {
            await showAll.click();
            await expect(showAll).toHaveAttribute("aria-checked", "true");
        }
        await option.click();
        await expect(control).toHaveAttribute("data-selected-value", value);
        return;
    }
    control = control.and(control.page().getByRole("combobox"));
    await control.click();
    await expect(control).toHaveAttribute("aria-expanded", "true");
    const id = await control.getAttribute("aria-controls");
    const list = control.page().locator(`[id=${JSON.stringify(id)}]`);
    await list.getByRole("option").filter({ has: control.page().locator(`[data-option-value=${JSON.stringify(value)}]`) }).click();
    await expect(control).toHaveAttribute("data-selected-value", value);
}

export async function expectChoice(control: Locator, value: string) {
    await expect(control.and(control.page().locator("button"))).toHaveAttribute("data-selected-value", value);
}

async function modelChoices(control: Locator, profileId: string) {
    if (await control.getAttribute("aria-expanded") !== "true") await control.click();
    const menu = control.page().getByTestId(`model-profile-models-${profileId}`).filter({ visible: true });
    if (!await menu.isVisible()) {
        const id = await control.getAttribute("aria-controls");
        await control.page().locator(`[id=${JSON.stringify(id)}]`).locator(`[data-profile-id=${JSON.stringify(profileId)}]`).click();
    }
    await expect(menu).toBeVisible();
    return menu.getByRole("menuitemradio");
}

/// 추론 막대를 열어 고를 수 있는 칸을 auto부터 순서대로 읽는다. 막대는 열어 둔다.
export async function effortStops(control: Locator): Promise<string[]> {
    control = control.and(control.page().locator("button"));
    if (await control.getAttribute("aria-expanded") !== "true") await control.click();
    const slider = control.page().getByTestId("effort-slider").filter({ visible: true });
    await expect(slider).toBeVisible();
    return ((await slider.getAttribute("data-stops")) ?? "").split(" ").filter(Boolean);
}

export async function choiceOptions(control: Locator) {
    control = control.and(control.page().locator("button"));
    if (await control.getAttribute("aria-haspopup") === "menu") {
        return modelChoices(control, (await control.getAttribute("data-selected-profile"))!);
    }
    control = control.and(control.page().getByRole("combobox"));
    if (await control.getAttribute("aria-expanded") !== "true") await control.click();
    await expect(control).toHaveAttribute("aria-expanded", "true");
    return control.page().locator(`[id=${JSON.stringify(await control.getAttribute("aria-controls"))}]`).getByRole("option");
}

/// 시험이 만든 모델 프로필을 지운다(공유 시험 서버에서 기본 프로필이 바뀌지 않게).
export async function removeProfiles(match: (name: string) => boolean): Promise<void> {
    const list = await apiCall<{ id: string; name: string }[]>("GET", "/model-profiles");
    for (const p of list.filter((x) => match(x.name))) await apiCall("DELETE", `/model-profiles/${p.id}`);
}

type EffectiveLayers = { items: { key: string; layers: { server?: { revision: number } } }[] };

/// 음성 입력 설정을 켜거나 끄고, null이면 기본값으로 되돌린다.
export async function setVoice(value: boolean | null) {
    const item = (await apiCall<EffectiveLayers>("GET", "/settings/effective")).items.find((entry) => entry.key === "voice.enabled")!;
    await apiCall("PUT", "/settings/server/-/voice.enabled", { expected_revision: item.layers.server?.revision ?? 0, value });
}
