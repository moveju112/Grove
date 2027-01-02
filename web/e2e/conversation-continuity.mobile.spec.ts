import { expect, test, type Page } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, ensureProfile, freshProject, login, script, sessionView } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function open(page: Page, title: string) {
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    await expect(page.getByTestId("mobile-drawer-left")).toBeHidden();
}

async function setup(page: Page, ...names: string[]) {
    const project = await freshProject("continuity-");
    const profile = await ensureProfile();
    const stamp = Date.now();
    const sessions = [];
    for (const name of names) {
        const title = `${name} ${stamp}`;
        const { id } = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title });
        await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: id });
        sessions.push({ id, title, view: sessionView(page, id) });
    }
    await login(page);
    await open(page, sessions[0]!.title);
    return { profile, sessions };
}

test("뒤로 가면 보던 대화로 돌아가고 닫은 대화는 건너뛴다", async ({ page }) => {
    const { sessions: [a, b, c] } = await setup(page, "첫째", "둘째", "셋째");
    await expect(a!.view).toBeVisible();
    await open(page, b!.title);
    await open(page, c!.title);
    await page.goBack();
    await expect(b!.view).toBeVisible();
    await page.goForward();
    await expect(c!.view).toBeVisible();
    await page.goBack();
    await page.goBack();
    await expect(a!.view).toBeVisible();
    // 열린 창은 창만 닫고 대화는 그대로 둔다.
    await open(page, c!.title);
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await expect(page.getByTestId("mobile-drawer-left")).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("mobile-drawer-left")).toBeHidden();
    await expect(c!.view).toBeVisible();
    await open(page, b!.title);
    // 지나온 대화 c를 닫으면 b에서 바로 a로 간다.
    await page.getByRole("button", { name: "열린 세션", exact: true }).click();
    await page.getByRole("button", { name: `${c!.title} 탭 닫기`, exact: true }).click();
    await expect(page.getByTestId("mobile-open-tab").filter({ hasText: c!.title })).toHaveCount(0);
    await page.getByTestId("mobile-open-tab").filter({ hasText: b!.title }).getByRole("button").first().click();
    await expect(page.locator("dialog:modal")).toHaveCount(0);
    await page.goBack();
    await expect(a!.view).toBeVisible();
});

test("질문은 고른 뒤 답하기로 보내고, 쓰던 답과 답한 내용이 남는다", async ({ page }, info) => {
    const { profile, sessions: [a, b] } = await setup(page, "질문", "다른 대화");
    await script({ marker: "물어", frames: frames.tool("ask-touch", "ask_user", { question: "어디에 배포할까요?", options: [{ label: "운영 서버", description: "바로 반영" }, { label: "시험 서버" }], allow_free_text: true }) });
    await script({ marker: "물어", frames: frames.text(["시험 서버에 배포할게요."]) });
    await apiCall("POST", `/sessions/${a!.id}/turns`, { profile_id: profile, tools: true, text: "물어보고 진행해" });
    const card = a!.view.getByTestId("question");
    await card.getByLabel("직접 입력").fill("밤에 해줘");
    await card.getByRole("button", { name: "운영 서버", exact: true }).tap();
    await card.getByRole("button", { name: "시험 서버", exact: true }).tap();
    await expect(card.getByRole("button", { name: "운영 서버", exact: true })).toHaveAttribute("aria-pressed", "false");
    await open(page, b!.title);
    await open(page, a!.title);
    await expect(card.getByLabel("직접 입력")).toHaveValue("밤에 해줘");
    await expect(card.getByRole("button", { name: "시험 서버", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: info.outputPath("question.png") });
    await card.getByRole("button", { name: "답하기", exact: true }).tap();
    await expect(a!.view.getByText("시험 서버에 배포할게요.")).toBeVisible();
    const answered = a!.view.getByTestId("answered-question");
    await expect(answered).toContainText("어디에 배포할까요?");
    await expect(answered).toContainText("시험 서버\n밤에 해줘");
    await page.screenshot({ path: info.outputPath("answered.png") });
    await page.reload();
    await expect(answered).toContainText("시험 서버");
});

test("취소해도 받은 답변이 남고 대기 메시지는 고쳐 쓸 수 있다", async ({ page }, info) => {
    const { sessions: [a] } = await setup(page, "취소");
    const { view } = a!;
    const box = view.getByLabel("메시지 입력", { exact: true });
    await script({ marker: "시작", frames: frames.text(["절반쯤 쓴 **답변**"]).slice(0, 1), hang: true });
    await box.fill("시작해줘");
    await view.getByRole("button", { name: "보내기", exact: true }).tap();
    await expect(view.getByTestId("partial")).toContainText("절반쯤 쓴");
    await box.fill("추가로 이것도 오타잇음");
    await view.getByRole("button", { name: "합치기", exact: true }).tap();
    await expect(view.getByTestId("followup")).toHaveCount(1);
    page.once("dialog", (d) => d.accept());
    await view.getByTestId("turn-status").getByRole("button", { name: "취소" }).tap();
    await expect(view.getByTestId("partial-answer")).toContainText("절반쯤 쓴 답변");
    await expect(view.getByTestId("msg-turn-ended")).toContainText("요청 취소");
    await expect(view.getByTestId("followups").getByRole("button", { name: "지금 시작" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("cancelled.png") });
    await view.getByRole("button", { name: /대기 메시지 수정/ }).tap();
    await expect(view.getByTestId("followup")).toHaveCount(0);
    await expect(box).toHaveValue("추가로 이것도 오타잇음");
});

test("사진을 많이 고르면 8장까지 받고 남은 수를 알린다", async ({ page }, info) => {
    const { sessions: [a] } = await setup(page, "사진");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    await a!.view.getByTestId("attachment-picker").locator('input[type="file"]').setInputFiles(
        Array.from({ length: 10 }, (_, i) => ({ name: `p${i}.png`, mimeType: "image/png", buffer: png })));
    const selection = a!.view.getByTestId("attachment-selection");
    await expect(selection.getByRole("button", { name: /첨부 제거/ })).toHaveCount(8);
    await expect(selection.getByRole("alert")).toHaveText("첨부는 최대 8개라 2개는 넣지 않았어요.");
    await page.screenshot({ path: info.outputPath("photos.png") });
});
