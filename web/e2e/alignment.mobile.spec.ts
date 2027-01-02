import { expect, test, type Locator } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, ensureProfile, ensureProjects, login, openSettings, script, sessionView } from "./helpers";

// 같은 묶음의 글과 아이콘은 한 세로선에서 시작하고 끝난다. Android는 입력창을 따로 그리므로 그 환경으로 잰다.
test.use({ deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" });

const edges = (target: Locator) => target.evaluate((node) => {
    const box = node.getBoundingClientRect(), css = getComputedStyle(node);
    return { left: box.left + parseFloat(css.paddingLeft), right: box.right - parseFloat(css.paddingRight) };
});
const same = (a: number, b: number, name: string) => expect(Math.abs(a - b), `${name}: ${a} / ${b}`).toBeLessThanOrEqual(1);

test("입력창의 안내 글·첨부·모델은 같은 선에서 시작한다", async ({ page }, info) => {
    await ensureProfile();
    const main = await apiCall<{ session_id: string }>("GET", "/main");
    await page.route("**/available-models", async (route) => {
        const response = await route.fetch(), body = await response.json() as { models: object[] };
        await route.fulfill({ response, json: { ...body, models: [{ id: "fixture-model", name: "GPT-6.1 Terra" }] } });
    });
    await login(page);
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByTestId("main-chat-entry").filter({ visible: true }).click();
    const view = sessionView(page, main.session_id), bar = view.getByTestId("composer-bar");
    const input = view.getByLabel("메시지 입력", { exact: true });
    for (const [width, expanded] of [[390, "false"], [300, "true"]] as const) {
        await page.setViewportSize({ width, height: 844 });
        await expect(bar).toHaveAttribute("data-model-expanded", expanded);
        const start = (await edges(input)).left;
        same(start, (await edges(view.getByRole("button", { name: "파일 첨부", exact: true }).locator("svg"))).left, `${width}px 첨부`);
        if (expanded === "true") same(start, (await edges(view.getByTestId("model-label").locator("svg"))).left, `${width}px 모델`);
        await page.screenshot({ path: info.outputPath(`composer-${width}.png`) });
    }
});

test("메시지 조작은 답변의 왼쪽 선과 말풍선의 오른쪽 끝에 맞는다", async ({ page }) => {
    const { a } = await ensureProjects(), profile = await ensureProfile(), title = "정렬 확인 대화";
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await script({ marker: title, frames: frames.text(["정렬을 재는 답변"]) });
    await apiCall("POST", `/sessions/${session.id}/turns`, { profile_id: profile, text: title, tools: false });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    await login(page);
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByTestId("mobile-drawer-left").locator(`[data-session="${session.id}"]`).getByRole("button").first().click();
    const view = sessionView(page, session.id), answer = view.getByTestId("msg-assistant");
    await expect(answer).toContainText("정렬을 재는 답변");
    same((await edges(answer.getByTestId("markdown"))).left, (await edges(answer.getByTestId("msg-copy").locator("svg"))).left, "답변 복사");
    const bubble = (await view.locator('.ui-chat-message-bubble[data-sender="user"]').boundingBox())!;
    const more = (await view.getByRole("button", { name: "메시지 작업", exact: true }).boundingBox())!;
    same(bubble.x + bubble.width, more.x + more.width - 8, "메시지 작업");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("설정의 값은 도움말이 있어도 오른쪽 끝이 같고 구분 탭의 이름은 가운데에 있다", async ({ page }) => {
    await login(page);
    await openSettings(page, "local");
    const right = async (id: string) => (await edges(page.getByTestId(`setting-${id}`).getByRole("combobox").locator("svg").last())).right;
    const theme = await right("theme");
    for (const id of ["navigation-layout", "enter", "running-send", "terminal-paste"]) same(theme, await right(id), id);
    const tab = page.getByRole("tab", { name: "로컬 설정", exact: true });
    const box = (await tab.boundingBox())!, label = (await tab.locator("[data-label]").boundingBox())!;
    same(box.x + box.width / 2, label.x + label.width / 2, "로컬 설정");
});
