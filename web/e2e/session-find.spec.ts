import { expect, test } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, ensureProfile, ensureProjects, freshProject, login, openTool, script, sessionView } from "./helpers";

// 도구 패널의 찾기에서 내 메시지를 고르거나 검색해 그 위치로 이동하고, 선택한 글을 입력창에 인용한다.
for (const width of [1400, 390]) {
    test.describe(`${width}px 대화 안 찾기와 인용`, () => {
        test.use({ viewport: { width, height: 844 }, isMobile: width < 760, hasTouch: width < 760, reducedMotion: "reduce" });

        test("찾은 메시지로 이동하고 선택한 글을 인용한다", async ({ page }, info) => {
            const project = await freshProject("session-find-");
            const word = `needle${Date.now()}`;
            const title = `찾기 대화 ${word}`;
            const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title });
            for (let i = 0; i < 230; i++) {
                await apiCall("POST", `/sessions/${session.id}/messages`, { text: i === 10 ? `여기에 ${word} 가 있다` : `채움 메시지 ${i}` });
            }
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title }).click();
            const view = sessionView(page, session.id);
            await expect(view).toBeVisible();

            // 검색어가 없으면 내가 보낸 메시지를 최신순으로 보여 주고 더 불러온다.
            await openTool(view, "찾기");
            const dock = view.getByTestId("session-find");
            const hits = dock.getByTestId("find-hit");
            await expect(hits).toHaveCount(30);
            await expect(hits.first()).toContainText("채움 메시지 229");
            await page.screenshot({ path: info.outputPath(`session-find-${width}.png`) });
            await dock.getByRole("button", { name: "더 보기", exact: true }).click();
            await expect(hits).toHaveCount(60);

            await dock.getByLabel("이 대화에서 찾기").fill(`${word}없음`);
            await expect(dock.getByText("찾은 메시지가 없어요.")).toBeVisible();
            await dock.getByLabel("이 대화에서 찾기").fill(word.toUpperCase());
            await expect(hits).toHaveCount(1);
            await expect(hits).toContainText(word);

            // 첫 화면 밖의 메시지도 읽어 와 그 위치로 이동한다. 대화를 가리던 패널은 닫는다.
            await hits.getByRole("button").click();
            const target = view.locator('[data-seq][data-highlighted="true"]');
            await expect(target).toHaveCount(1, { timeout: 15_000 });
            await expect(target).toContainText(word);
            await expect(target).toBeInViewport();
            await expect(view.getByTestId("tool-dock")).toBeHidden();

            // 대화 글을 선택한 동안에만 인용 버튼이 뜨고, 누르면 쓰던 글 뒤에 인용 블록이 붙는다.
            const input = view.locator("[data-composer-input]");
            await input.fill("먼저 쓴 글");
            const quote = page.getByTestId("quote-selection");
            await expect(quote).toHaveCount(0);
            await target.getByText(new RegExp(word)).evaluate((node) => {
                const range = document.createRange();
                range.selectNodeContents(node);
                const selection = document.getSelection()!;
                selection.removeAllRanges();
                selection.addRange(range);
            });
            const button = quote.getByRole("button", { name: "선택한 글 인용", exact: true });
            await expect(button).toBeInViewport();
            await page.screenshot({ path: info.outputPath(`session-quote-${width}.png`) });
            if (width < 760) await button.tap(); else await button.click();
            await expect(input).toHaveValue(`먼저 쓴 글\n\n> 여기에 ${word} 가 있다\n\n`);
            await expect(input).toBeFocused();
            await expect(quote).toHaveCount(0);

            // 입력창에서 고른 글에는 인용 버튼을 띄우지 않는다.
            await input.selectText();
            await expect(quote).toHaveCount(0);
        });

        test("답변에서 찾은 곳으로 이동하고 답변의 일부를 인용한다", async ({ page }) => {
            const { a } = await ensureProjects();
            const profile = await ensureProfile();
            const stamp = Date.now();
            const title = `답변 찾기 ${stamp}`;
            const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
            const question = `질문 ${stamp}`;
            await script({ frames: frames.text([`첫 문단이다.\n\n둘째 문단에 answer${stamp} 가 있다.`]), marker: question });
            const { turn } = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, { text: question, profile_id: profile, tools: false });
            await expect.poll(async () => (await apiCall<{ id: string; status: string }[]>("GET", `/sessions/${session.id}/turns`))
                .find((t) => t.id === turn.id)?.status, { timeout: 15_000 }).toBe("completed");
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
            const view = sessionView(page, session.id);
            await expect(view.getByTestId("msg-assistant")).toContainText(`answer${stamp}`);

            await openTool(view, "찾기");
            const hits = view.getByTestId("session-find").getByTestId("find-hit");
            // 검색어가 없으면 내 질문만, 있으면 답변도 나온다.
            await expect(hits).toHaveCount(1);
            await expect(hits).toContainText(question);
            await view.getByLabel("이 대화에서 찾기").fill(`answer${stamp}`);
            await expect(hits).toHaveCount(1);
            await expect(hits).toContainText("답변");
            await hits.getByRole("button").click();
            const target = view.locator('[data-seq][data-highlighted="true"]');
            await expect(target).toHaveCount(1, { timeout: 15_000 });
            await expect(target).toContainText(`answer${stamp}`);
            // 닫히는 중인 전체 화면 패널 뒤의 대화는 아직 선택할 수 없다.
            await expect(view.getByTestId("tool-dock")).toBeHidden();

            await target.getByText(new RegExp(`answer${stamp}`)).evaluate((node) => {
                const range = document.createRange();
                range.selectNodeContents(node);
                const selection = document.getSelection()!;
                selection.removeAllRanges();
                selection.addRange(range);
            });
            const button = page.getByTestId("quote-selection").getByRole("button", { name: "선택한 글 인용", exact: true });
            if (width < 760) await button.tap(); else await button.click();
            await expect(view.locator("[data-composer-input]")).toHaveValue(`> 둘째 문단에 answer${stamp} 가 있다.\n\n`);

            // 여러 메시지에 걸친 선택은 인용하지 않는다.
            await view.locator('[data-session-msgs]').evaluate((node) => {
                const range = document.createRange();
                range.selectNodeContents(node);
                const selection = document.getSelection()!;
                selection.removeAllRanges();
                selection.addRange(range);
            });
            await expect(page.getByTestId("quote-selection")).toHaveCount(0);
        });
    });
}
