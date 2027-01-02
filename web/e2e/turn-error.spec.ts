import { expect, test, type Locator } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, composerOption, ensureProfile, ensureProjects, login, openDetails, script, sessionView, state } from "./helpers";

test.use({ timezoneId: "Pacific/Honolulu" });

test("사용자 중지 기록은 진행 시각과 종료 코드를 시간순으로 보여준다", async ({ page }, info) => {
    await page.setViewportSize({ width: 1040, height: 650 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.addInitScript(() => localStorage.setItem("grove.device.prefs", JSON.stringify({ clock: "24h" })));
    const { a } = await ensureProjects();
    await ensureProfile();
    const title = "오류 로그 확인";
    const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title, exact: true }).first().click();
    const view = sessionView(page, session.id);
    await composerOption(view, "보내기 방식", "model");
    const input = view.getByLabel("메시지 입력");
    const send = view.getByRole("button", { name: "보내기", exact: true });
    await script({ frames: frames.text(["오류 로그는 프로젝트의 logs/error 폴더에 있어요."]) });
    await input.fill("최근 오류 로그 위치 알려줘");
    await send.click();
    await expect(view.getByTestId("msg-assistant").filter({ hasText: "오류 로그는" })).toBeVisible();
    await script({ frames: [JSON.stringify({ choices: [{ delta: { reasoning_content: "최근 로그를 확인하는 중" } }] })], hang: true });
    await input.fill("최근 기록도 정리해줘");
    await send.click();
    await expect(view.getByTestId("partial")).toBeVisible();
    page.once("dialog", (confirmation) => confirmation.accept());
    await view.getByTestId("turn-status").getByRole("button", { name: "취소", exact: true }).click();

    const trigger = view.getByRole("button", { name: "요청 종료 기록", exact: true });
    await trigger.click();
    const dialog = view.getByRole("dialog", { name: "요청 종료 기록", exact: true });
    await expect(dialog.getByRole("heading", { name: "사용자가 요청을 중지했어요" })).toBeVisible();
    const rows = dialog.getByRole("listitem");
    await expect(rows.nth(0)).toContainText("마지막 진행");
    await expect(rows.nth(1)).toContainText(/요청 종료.*상태 cancelled.*코드 user_stop/);
    const [progress, ended] = await rows.locator("time").evaluateAll((nodes) => nodes.map((node) => Date.parse((node as HTMLTimeElement).dateTime)));
    expect(progress).toBeLessThanOrEqual(ended!);
    await page.screenshot({ path: info.outputPath("turn-cancelled-dialog-1040.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.mouse.click(24, 24);
    await expect(dialog).toBeHidden();
});

async function expectFailureLayout(view: Locator, width: number) {
    const err = view.getByTestId("turn-ended");
    await expect(err).toBeVisible();
    await expect(view.getByTestId("composer")).toBeVisible();
    await expect(err.getByTestId("turn-timing")).toContainText("소요 시간");
    await expect(view.getByTestId("turn-timing")).toHaveCount(1);
    await expect(err.getByTestId("turn-timing")).not.toContainText("실패");
    await expect(view.locator("[data-session-msgs]").getByTestId("msg-turn-ended")).toHaveCount(0);
    const error = (await err.boundingBox())!;
    const composer = (await view.getByTestId("composer").boundingBox())!;
    expect(Math.abs(error.x - composer.x)).toBeLessThan(2);
    expect(Math.abs(error.width - composer.width)).toBeLessThan(2);
    expect(error.x).toBeGreaterThanOrEqual(0);
    expect(error.x + error.width).toBeLessThanOrEqual(width);
    expect(error.y + error.height).toBeLessThanOrEqual(composer.y);
    expect(await err.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
}

// UI-006: 실패한 요청은 원인 메시지와 함께 오류로 표시하고, 자동으로 다시 실행하지 않는다고 알린다.
test("실패한 요청은 원인과 함께 오류로 표시된다", async ({ page }, info) => {
    const { a } = await ensureProjects();
    await ensureProfile();
    const title = `오류 대화 ${Date.now()}`;
    const s = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: s.id });
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    const view = page.getByTestId("session-view");
    // 재시도하지 않는 모델 오류(400)로 첫 응답에서 실패
    await script({ frames: [], status: 400, error: "fixture rejected request" });
    await composerOption(view, "보내기 방식", "model");
    await view.getByLabel("메시지 입력").fill("길게 답해");
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    const err = view.getByTestId("turn-ended");
    await expect(err).toBeVisible({ timeout: 15_000 });
    await expect(err).toHaveAttribute("role", "alert");
    await expect(err).toContainText("요청이 실패했어요");
    await expect(err).toContainText("fixture rejected request");
    await expect(err).toContainText("자동으로 다시 실행하지 않아요");
    // 같은 실패는 입력창 위 한 곳에만 표시하고, 모바일에서도 입력창과 읽기 폭을 맞춘다.
    await expect(view.locator("[data-session-msgs]").getByTestId("msg-turn-ended")).toHaveCount(0);
    await expectFailureLayout(view, 1400);
    await page.screenshot({ path: info.outputPath("turn-error-1400.png") });
    const cause = view.getByTestId("msg-turn-ended").first();
    await openDetails(cause);
    const dialog = cause.getByRole("dialog");
    const rows = dialog.getByRole("listitem");
    await expect(rows.nth(0)).toContainText("마지막 진행");
    await expect(rows.nth(1)).toContainText("요청 종료");
    await expect(rows.nth(1)).toContainText("bad_request");
    const times = rows.locator("time[datetime]");
    await expect(times).toHaveCount(2);
    const serverTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const time of await times.all()) {
        await expect(time).toHaveAttribute("datetime", /Z$/);
        const local = await time.evaluate((element, timeZone) => new Date((element as HTMLTimeElement).dateTime)
            .toLocaleTimeString(undefined, { timeZone }), serverTimeZone);
        await expect(time).toHaveText(local);
    }
    // RUN-024: 첫 응답이 거절되면 완료한 모델 응답은 0단계로 기록한다.
    const scope = "모델 응답 0단계";
    await expect(cause.getByTestId("end-scope")).toContainText(scope);
    await expect(dialog.getByRole("heading", { name: "요청이 실패했어요" })).toBeVisible();
    await expect(dialog).toContainText("최종 답변이 생성되지 않았어요.");
    await expect(dialog.locator("footer")).toContainText("입력창에서 같은 요청이나 새 메시지를 보낼 수 있어요.");
    await page.reload();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    await openDetails(cause);
    await expect(cause.getByTestId("end-scope")).toContainText(scope);
    await page.keyboard.press("Escape");

    // RUN-019: '다시 실행'하면 같은 글로 새 요청을 보낸다
    await script({ frames: frames.text(["다시 실행한 답"]) });
    await err.getByRole("button", { name: "다시 실행" }).click();
    await expect(view.getByTestId("msg-assistant").filter({ hasText: "다시 실행한 답" })).toHaveCount(1, { timeout: 15_000 });
    await expect(view.getByTestId("turn-ended")).toHaveCount(0);
    await expect(view.getByTestId("msg-user").filter({ hasText: "길게 답해" })).toHaveCount(2);
    // 확인한 실패는 대화 흐름 안의 한 줄 구분선으로 남고, 코드는 상세에서 본다.
    await expect(cause).toContainText("요청 실패 · HTTP 400: fixture rejected request");
    await openDetails(cause);
    await expect(cause.getByRole("dialog")).toContainText("bad_request");
    await page.keyboard.press("Escape");

    // 다시 실패시키고 '닫기(포기)': 배너가 닫히고 새로고침 뒤에도 다시 뜨지 않는다
    await script({ frames: [], status: 400, error: "fixture rejected request" });
    await view.getByLabel("메시지 입력").fill("또 길게");
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    await expect(view.getByTestId("turn-ended")).toBeVisible({ timeout: 15_000 });
    await expect(err.getByRole("button", { name: "새 요청 쓰기", exact: true })).toHaveCount(0);
    const input = view.getByLabel("메시지 입력");
    await input.fill("입력창에서 바로 작성");
    await expect(input).toHaveValue("입력창에서 바로 작성");
    await view.getByTestId("turn-ended").getByRole("button", { name: "닫기(포기)" }).click();
    await expect(view.getByTestId("turn-ended")).toHaveCount(0);
    await expect(input).toHaveValue("입력창에서 바로 작성");
    await page.reload();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    await expect(page.getByTestId("session-view").getByTestId("msg-user").filter({ hasText: "또 길게" })).toHaveCount(1);
    await expect(page.getByTestId("session-view").getByTestId("turn-ended")).toHaveCount(0);
    const ended = page.getByTestId("session-view").getByTestId("msg-turn-ended");
    await expect(ended).toHaveCount(2);
    const column = (await page.getByTestId("session-view").locator("[data-session-msgs]").boundingBox())!;
    for (const line of await ended.all()) {
        const box = (await line.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(column.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width + 1);
    }
});

test("이어서 진행은 바꾼 프로필과 모델로 내부 지시만 보내고 작성 중인 초안을 보존한다", async ({ page }) => {
    const { a } = await ensureProjects();
    const target = await ensureProfile();
    const title = `retry-model-${Date.now()}`;
    const original = await apiCall<{ id: string }>("POST", "/model-profiles", {
        name: title, protocol: "openai", base_url: `http://127.0.0.1:${state().fixturePort}/v1`, model: "original-model",
    });
    const s = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: s.id });
    try {
        await login(page);
        await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: title, exact: true }).click();
        const view = sessionView(page, s.id);
        await composerOption(view, "모델 프로필", original.id);
        await script({ marker: title, frames: [JSON.stringify({ choices: [{ delta: { content: "중단된 응답" } }] })] });
        const input = view.getByLabel("메시지 입력");
        await input.fill(title);
        await view.getByRole("button", { name: "보내기", exact: true }).click();
        const retry = view.getByTestId("turn-ended").getByRole("button", { name: "이어서 진행", exact: true });
        await expect(retry).toBeVisible({ timeout: 15_000 });
        await input.fill("보내지 않은 새 초안");
        await composerOption(view, "모델 프로필", target);
        await script({ marker: title, frames: frames.text(["바꾼 모델의 답변"]) });
        await retry.click();
        await expect(view.getByTestId("msg-assistant").last()).toContainText("바꾼 모델의 답변");
        // 이어서 진행하라는 지시는 모델에만 보내고 내가 쓴 글처럼 보이지 않는다.
        await expect(view.getByTestId("msg-user")).toHaveCount(1);
        await expect(input).toHaveValue("보내지 않은 새 초안");
        const turns = await apiCall<{ profile_id: string }[]>("GET", `/sessions/${s.id}/turns`);
        expect(turns).toHaveLength(2);
        expect(turns.some((t) => t.profile_id === target)).toBe(true);
        const requests = await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as { model: string; messages: unknown[] }[];
        const mine = requests.filter((r) => JSON.stringify(r.messages).includes(title));
        expect(mine.map((r) => r.model)).toEqual(["original-model", "fixture-model"]);
        expect(JSON.stringify(mine[1]!.messages)).toContain("이어서 진행해줘");
    } finally {
        await apiCall("DELETE", `/model-profiles/${original.id}`);
    }
});

test("390px에서도 오류·복구 버튼은 입력창 폭 안에 표시된다", async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    const { a } = await ensureProjects();
    await ensureProfile();
    const title = `모바일 오류 ${Date.now()}`;
    const s = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: s.id });
    await login(page);
    const sidebar = page.getByRole("button", { name: "사이드바", exact: true });
    if (await sidebar.getAttribute("aria-expanded") !== "true") await sidebar.click();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    const view = page.getByTestId("session-view");
    await script({ frames: [JSON.stringify({ choices: [{ delta: { content: "끊기기 전 문장" } }] })] });
    await composerOption(view, "보내기 방식", "model");
    await view.getByLabel("메시지 입력").fill("중단 오류 확인");
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    const err = view.getByTestId("turn-ended");
    await expect(err).toBeVisible({ timeout: 15_000 });
    await expectFailureLayout(view, 390);
    await expect(err.getByTestId("turn-evidence")).toContainText("확정되지 않은 응답 · 8자");
    await expect(err.getByRole("button", { name: "이어서 진행", exact: true })).toBeVisible();
    await expect(err.getByRole("button", { name: "새 요청 쓰기", exact: true })).toHaveCount(0);
    await expect(err.locator("header").getByRole("button", { name: "닫기(포기)", exact: true })).toBeVisible();
    await expect(err.locator("footer").getByRole("button", { name: "오류 상세", exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("turn-error-390.png") });
    const details = err.getByTestId("msg-turn-ended");
    await openDetails(details);
    const dialog = details.getByRole("dialog");
    await expect(dialog).toContainText(/모델 응답 대기 한도: \d+초 \(설정 › 모델·키 › 모델 프로필 › 상세 설정에서 변경\)/);
    await expect(dialog).not.toContainText("Codex 이벤트:");
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().width < innerWidth)).toBe(true);
    const close = dialog.getByRole("button", { name: "닫기", exact: true });
    const box = (await close.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: info.outputPath("turn-error-dialog-390.png"), animations: "disabled" });
    await close.click();
    await expect(dialog).toBeHidden();
});

// REC-009·010: 별도 확인 필요 메뉴 없이도 대화의 실패·중단 증거와 명시적 확인 절차는 유지한다.
test("끊긴 응답의 중단 증거는 다른 대화·reload 뒤에도 보존하고 대화에서 명시적으로 확인한다", async ({ page }) => {
    const { a } = await ensureProjects();
    await ensureProfile();
    const title = `중단 증거 ${Date.now()}`;
    const s = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: s.id });
    await login(page);
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    const view = page.getByTestId("session-view");
    // 완료 신호 없이 연결이 끝나는 응답
    await script({ frames: [JSON.stringify({ choices: [{ delta: { content: "끊기기 전 문장" } }] })] });
    await composerOption(view, "보내기 방식", "model");
    await view.getByLabel("메시지 입력").fill("길게 써 줘");
    await view.getByRole("button", { name: "보내기", exact: true }).click();
    const err = view.getByTestId("turn-ended");
    await expect(err).toBeVisible({ timeout: 15_000 });
    const evidence = err.getByTestId("turn-evidence");
    await expect(evidence).toContainText("확정되지 않은 응답 · 8자");
    await openDetails(evidence);
    await expect(evidence.locator("pre code")).toHaveText("끊기기 전 문장");
    await expect(view.getByTestId("msg-assistant")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("recovery")).toHaveCount(0);
    const recovery = () => apiCall<{ items: { session_id: string; evidence: { text_chars: number } }[] }>("GET", "/recovery");
    expect((await recovery()).items.find((item) => item.session_id === s.id)?.evidence.text_chars).toBe(8);
    // 다른 대화를 연 뒤 기존 최근 목록으로 돌아와도 경고와 원문을 잃지 않는다.
    const other = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title: `${title} 다른` });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: other.id });
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(`${title} 다른`) }).first().click();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: new RegExp(title) }).filter({ hasNotText: `${title} 다른` }).first().click();
    await expect(page.getByTestId("session-view").getByTestId("turn-evidence")).toBeVisible();
    await page.reload();
    expect((await recovery()).items.some((item) => item.session_id === s.id)).toBe(true);
    await expect(page.getByTestId("session-view").getByTestId("turn-evidence")).toBeVisible();
    await page.getByTestId("session-view").getByTestId("turn-ended").getByRole("button", { name: "닫기(포기)" }).click();
    await expect(page.getByTestId("session-view").getByTestId("turn-ended")).toHaveCount(0);
    expect((await apiCall<{ items: { session_id: string }[] }>("GET", "/recovery")).items.some((item) => item.session_id === s.id)).toBe(false);
});
