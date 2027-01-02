import { type Locator, type Page, expect, test } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, ensureProfile, ensureProjects, login, openSettings, script, sessionView } from "./helpers";

// 기본값인 `먹` 디자인의 배치·색 계약. 공용 시험 설정은 `현재`로 고정돼 있어 여기서만 저장값을 비운다.
test.use({ storageState: { cookies: [], origins: [] } });

async function conversation(title: string) {
    const { a } = await ensureProjects();
    const profile = await ensureProfile();
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await script({ marker: title, frames: frames.text(["먹 답변 본문"]) });
    await apiCall("POST", `/sessions/${session.id}/turns`, { profile_id: profile, text: title, tools: false });
    await expect.poll(async () => JSON.stringify(await apiCall("GET", `/sessions/${session.id}/messages`)).includes("먹 답변 본문")).toBe(true);
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    return { project: a, session };
}

const recentRow = (page: Page, id: string) => page.locator(`[data-testid="recent-item"][data-session="${id}"]`);

/// 실제로 그린 글자색과 바로 뒤 불투명 배경의 대비.
function contrast(target: Locator) {
    return target.evaluate((node) => {
        const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
        const rgba = (color: string) => {
            ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data] as [number, number, number, number];
        };
        const light = (color: string) => {
            const [r, g, b] = rgba(color).slice(0, 3).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        let back: Element | null = node;
        while (back && rgba(getComputedStyle(back).backgroundColor)[3] < 255) back = back.parentElement;
        const [a, b] = [light(getComputedStyle(node).color), light(back ? getComputedStyle(back).backgroundColor : "#fff")].sort((x, y) => y - x) as [number, number];
        return (a + 0.05) / (b + 0.05);
    });
}

test("새 기기는 먹으로 시작하고 설정에서 현재로 바꾸면 이전 배치로 돌아가며 선택을 기억한다", async ({ page }) => {
    const { session } = await conversation("먹 디자인 전환");
    await login(page);
    await expect(page.locator("html")).toHaveAttribute("data-design", "ink");
    await recentRow(page, session.id).getByRole("button").first().click();
    const view = sessionView(page, session.id);
    await view.getByLabel("메시지 입력", { exact: true }).fill("디자인을 바꿔도 남는 초안");
    await expect(page.getByRole("banner")).toHaveCount(0);

    await openSettings(page, "local");
    const choose = async (to: string) => {
        await page.getByTestId("setting-design").getByRole("combobox", { name: "디자인" }).click();
        await page.getByRole("option", { name: to, exact: true }).click();
    };
    await choose("현재");
    await expect(page.locator("html")).toHaveAttribute("data-design", "current");
    await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(view.getByTestId("assistant-identity").first()).toBeVisible();
    await expect(view.getByLabel("메시지 입력", { exact: true })).toHaveValue("디자인을 바꿔도 남는 초안");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-design", "current");
    await expect(page.getByRole("banner")).toBeVisible();

    await openSettings(page, "local");
    await choose("먹");
    await expect(page.locator("html")).toHaveAttribute("data-design", "ink");
});

test("탐색은 설정·새 대화·프로젝트·최근 순서이고 최근은 현재와 같은 한 줄 행이다", async ({ page }) => {
    const { project, session } = await conversation("먹 탐색 순서");
    await login(page);
    const sidebar = page.getByTestId("sidebar");
    const tops = await Promise.all([
        sidebar.getByRole("button", { name: "설정", exact: true }),
        sidebar.getByRole("button", { name: "새 대화", exact: true }),
        sidebar.getByTestId("projects"),
        sidebar.getByRole("region", { name: "최근", exact: true }),
    ].map(async (target) => (await target.boundingBox())!.y));
    expect(tops).toEqual([...tops].sort((a, b) => a - b));

    const row = recentRow(page, session.id);
    await expect(row).toHaveAttribute("data-recent-state", "completed");
    await expect(row).not.toContainText(project.name);
    expect((await row.boundingBox())!.height).toBe(24);
    await row.getByRole("button").first().click();
    await expect(row).not.toHaveAttribute("data-recent-state", "completed");

    const answer = sessionView(page, session.id).getByTestId("msg-assistant").last();
    await expect(answer.getByTestId("assistant-identity")).toHaveCount(0);
    await expect(answer.getByTestId("msg-who")).toContainText(/fixture-model · (?!.*\d+:\d{2}:).*\d+:\d{2}/);

    // 키보드 초점으로도 숨기기를 찾을 수 있다.
    const hide = row.getByRole("button", { name: "최근에서 숨기기", exact: true });
    await hide.focus();
    await expect(hide).not.toHaveCSS("opacity", "0");
});

for (const theme of ["light", "dark", "soft", "light-gray", "charcoal"] as const) {
    test(`${theme}: 먹의 글자와 주 동작은 4.5:1 이상으로 읽힌다`, async ({ page }) => {
        await page.addInitScript((value) => localStorage.setItem("grove.device.prefs", JSON.stringify({ theme: value })), theme);
        const { session } = await conversation(`먹 대비 ${theme}`);
        await login(page);
        const row = recentRow(page, session.id);
        await expect(row).toHaveAttribute("data-recent-state", "completed");
        const sidebar = page.getByTestId("sidebar");
        // 실행·질문·완료는 행 배경이나 진행 줄로 보인다. 서버 상태 대신 행의 상태 속성만 바꿔 제목 대비를 잰다.
        for (const state of ["completed", "question", "running"]) {
            await row.evaluate((node, value) => { (node as HTMLElement).dataset.recentState = value; }, state);
            expect(await contrast(row.getByRole("button").first()), state).toBeGreaterThanOrEqual(4.5);
        }
        await row.getByRole("button").first().click();
        const view = sessionView(page, session.id);
        for (const [name, target] of [
            ["새 대화", sidebar.getByRole("button", { name: "새 대화", exact: true })],
            ["최근 시간", row.getByTestId("recent-time")],
            ["내 말풍선", view.locator('.astryx-chat-message-bubble[data-sender="user"]').last()],
            ["답변", view.getByTestId("markdown").last()], ["답변 끝줄", view.getByTestId("msg-assistant").last().getByTestId("msg-who")],
        ] as [string, Locator][]) expect(await contrast(target), name).toBeGreaterThanOrEqual(4.5);
        await openSettings(page);
        await expect(page.getByTestId("settings-body")).toBeVisible();
        expect(await contrast(page.getByTestId("settings-menu").locator('[aria-current="page"]')), "설정 메뉴").toBeGreaterThanOrEqual(4.5);
    });
}
