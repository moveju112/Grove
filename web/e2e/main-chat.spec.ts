import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { frames } from "./fixture";
import { apiCall, ensureProfile, freshProject, login, openSettings, releaseScript, script, selectChoice, sessionView, setVoice, state } from "./helpers";

// 메인 대화: 한 번 말하면 여러 프로젝트의 대화가 나눠 일하고, 진행·질문·답변 전체를 메인에서 보고 바로 이어서 말한다.
const MAIN = "main chat of Grove";
const SHOTS = process.env.GROVE_SHOTS;

async function requestCount(): Promise<number> {
    const all = await (await fetch(`http://127.0.0.1:${state().fixturePort}/requests`)).json() as unknown[];
    return all.filter((r) => JSON.stringify(r).includes(MAIN)).length;
}

const git = (root: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root });

// 첨부·모델·음성·보내기는 어느 폭에서도 한 줄이다. 좁으면 이름표가 먼저 짧아지고, 그래도 넘치는 모델 이름은 끝을 생략한다.
for (const [width, name, text] of [
    [1280, "Sonnet 5.6", "Canopy 모델"], [390, "Sonnet 5.6", "Canopy 모델"], [320, "Sonnet 5.6", "Canopy"],
    [390, "GPT-6.1 Terra", "Canopy 모델"], [390, "GPT-5.6 Codex Max", "Canopy 모델"], [320, "GPT-6.1 Terra", "Canopy"], [390, "Claude Sonnet 5.6 Extended Context", "Canopy"],
] as const) {
    test.describe(`이름표 ${width}px · ${name}`, () => {
        test.use({ viewport: { width, height: width < 760 ? 844 : 900 }, isMobile: width < 760, hasTouch: width < 760 });
        // 음성 버튼까지 있는 가장 좁은 줄로 잰다.
        test.beforeEach(() => setVoice(true));
        test.afterEach(() => setVoice(null));
        test("입력창이 Canopy에만 쓰는 모델임을 이름표로 보인다", async ({ page }) => {
            await ensureProfile();
            const project = await freshProject("이름표-");
            const main = await apiCall<{ session_id: string }>("GET", "/main");
            await page.route("**/available-models", async (route) => {
                const response = await route.fetch(), body = await response.json() as { models: object[] };
                await route.fulfill({ response, json: { ...body, models: [{ id: "fixture-model", name }] } });
            });
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByTestId("main-chat-entry").filter({ visible: true }).click();
            const view = sessionView(page, main.session_id);
            const trigger = view.getByRole("button", { name: "Canopy 모델 설정", exact: true });
            await expect(trigger.getByTestId("model-summary")).toHaveText(name);
            // 추론 강도는 줄에 없고 모델 설정 안에서 바꾼다.
            await expect(view.getByTestId("model-effort")).toHaveCount(0);
            await trigger.click();
            await page.getByTestId("effort-scale").press("ArrowRight");
            await page.keyboard.press("Escape");
            await expect(trigger).toHaveAttribute("title", `Canopy 모델 · ${name} · low`);
            const voice = view.getByRole("button", { name: "음성 입력", exact: true });
            await expect(voice).toBeVisible();
            if (SHOTS) {
                mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({ path: `${SHOTS}/label-${width}-${name.replaceAll(" ", "_")}.png` });
            }
            const label = trigger.getByTestId("model-label");
            await expect(label).toHaveText(text);
            const box = async (target: typeof label) => (await target.boundingBox())!;
            const [l, m, t, attach, mic, send] = [await box(label), await box(trigger.getByTestId("model-summary")), await box(trigger), await box(view.getByRole("button", { name: "파일 첨부", exact: true })), await box(voice), await box(view.getByRole("button", { name: "보내기", exact: true }))];
            expect(l.height).toBeLessThan(26);
            expect(m.height).toBeLessThan(26);
            expect(Math.abs(l.y + l.height / 2 - m.y - m.height / 2)).toBeLessThan(3);
            expect(l.x + l.width).toBeLessThanOrEqual(m.x);
            expect(m.x + m.width).toBeLessThanOrEqual(t.x + t.width);
            expect(attach.x + attach.width).toBeLessThanOrEqual(t.x + 1);
            expect(t.x + t.width).toBeLessThanOrEqual(mic.x);
            expect(mic.x + mic.width).toBeLessThanOrEqual(send.x);
            for (const item of [t, attach, mic]) expect(Math.abs(item.y + item.height / 2 - send.y - send.height / 2)).toBeLessThan(3);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            if (width >= 760) return;
            // Canopy에서 고른 값은 새 대화로 넘어가지 않는다.
            await page.getByRole("banner").getByRole("button", { name: "새 대화", exact: true }).click();
            await page.getByRole("menuitem", { name: project.name, exact: true }).click();
            const fresh = page.getByTestId("project-view").filter({ visible: true });
            await expect(fresh.getByRole("button", { name: "모델 설정", exact: true })).toBeVisible();
            await expect(fresh.getByTestId("model-effort")).toHaveText("AUTO");
            await expect(fresh.getByTestId("model-label")).toHaveCount(0);
        });
    });
}

test("한 번도 고르지 않은 Canopy는 최신 Sonnet·LOW로 시작한다", async ({ page }) => {
    await ensureProfile();
    const main = await apiCall<{ session_id: string }>("GET", "/main");
    await page.route(/\/api\/v1\/model-profiles$/, async (route) => {
        const response = await route.fetch(), body = await response.json() as Record<string, unknown>[];
        await route.fulfill({ response, json: [...body, { ...body[0], id: "claude-e2e", name: "Claude", protocol: "claude_code", model: "default", enabled: true }] });
    });
    await page.route("**/model-profiles/claude-e2e/available-models", (route) => route.fulfill({ json: {
        profile_id: "claude-e2e", profile_revision: 1, fetched_at: new Date().toISOString(),
        models: [{ id: "claude-opus-5-6", name: "Opus 5.6", is_default: true }, { id: "claude-sonnet-5", name: "Sonnet 5" }, { id: "claude-sonnet-5-6", name: "Sonnet 5.6" }],
    } }));
    await page.route(`**/api/v1/sessions/${main.session_id}`, async (route) => {
        const response = await route.fetch(), body = await response.json() as Record<string, unknown>;
        delete body.last_model;
        await route.fulfill({ response, json: body });
    });
    await login(page);
    await page.getByTestId("main-chat-entry").filter({ visible: true }).click();
    const view = sessionView(page, main.session_id);
    await expect(view.getByTestId("model-summary")).toHaveText("Sonnet 5.6");
    await expect(view.getByRole("button", { name: "Canopy 모델 설정", exact: true })).toHaveAttribute("title", "Canopy 모델 · Sonnet 5.6 · low");
});

for (const width of [390, 1280]) {
    test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width < 760 ? 844 : 900 }, isMobile: width < 760, hasTouch: width < 760 });
        test("같은 프로젝트의 별개 일을 동시에 하고 겹치면 합치기 전에 묻는다", async ({ page }) => {
            await page.emulateMedia({ reducedMotion: "reduce" });
            await ensureProfile();
            const project = await freshProject("동시앱-"), file = join(project.root_path, "문구.txt"), mark = `${width}-${Date.now()}`;
            writeFileSync(file, "처음\n");
            git(project.root_path, "init", "-q"); git(project.root_path, "add", "."); git(project.root_path, "commit", "-qm", "처음");
            const main = await apiCall<{ session_id: string }>("GET", "/main");
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByTestId("main-chat-entry").filter({ visible: true }).click();
            const view = sessionView(page, main.session_id), jobs = view.getByTestId("main-job").filter({ hasText: project.name });
            await script({ marker: MAIN, frames: frames.text(["```grove-jobs\n", JSON.stringify([
                { project: project.id.slice(-6), title: "긴 일", task: `긴-${mark}` },
                { project: project.id.slice(-6), title: "문구 바꾸기", task: `문구-${mark}`, parallel: true },
            ]), "\n```"]) });
            await script({ marker: `긴-${mark}`, frames: frames.text(["오래 걸리는 중이야."]).slice(0, 1), hang: true });
            await script({ marker: `문구-${mark}`, frames: frames.tool(`sed-${mark}`, "shell", { command: "echo 복사본 > 문구.txt" }) });
            await script({ marker: `문구-${mark}`, frames: frames.text(["문구를 바꿨어."]).slice(0, 1), hang: true });
            await view.getByLabel("메시지 입력").fill("긴 일이랑 문구 바꾸기 해 줘");
            await view.getByRole("button", { name: "보내기", exact: true }).click();
            await expect(jobs.filter({ hasText: "진행 중" })).toHaveCount(2);
            await expect(jobs.filter({ hasText: "문구를 바꿨어." })).toHaveCount(1);
            expect(readFileSync(file, "utf8")).toBe("처음\n");
            writeFileSync(file, "원래 폴더\n");
            await releaseScript();
            const answer = view.getByTestId("main-answer").filter({ hasText: "문구를 바꿨어." }).last(), held = answer.getByTestId("main-held");
            await expect(held).toContainText("문구.txt");
            expect(readFileSync(file, "utf8")).toBe("원래 폴더\n");
            await held.scrollIntoViewIfNeeded();
            if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${width}-8-겹침.png` }); }
            if (width < 760) {
                page.once("dialog", (dialog) => void dialog.accept());
                await held.getByRole("button", { name: "변경 버리기", exact: true }).click();
                await expect(held).toHaveCount(0);
                expect(readFileSync(file, "utf8")).toBe("원래 폴더\n");
                return;
            }
            await script({ marker: `문구-${mark}`, frames: frames.tool(`fix-${mark}`, "shell", { command: "echo 둘 다 > 문구.txt" }) });
            await script({ marker: `문구-${mark}`, frames: frames.text(["정리해서 합쳤어."]) });
            await held.getByRole("button", { name: "정리해서 합치기", exact: true }).click();
            await expect(view.getByTestId("main-answer").filter({ hasText: "정리해서 합쳤어." }).last()).toBeVisible();
            await expect(view.getByTestId("main-held")).toHaveCount(0);
            expect(readFileSync(file, "utf8")).toBe("둘 다\n");
        });

        test("나눠 맡긴 일의 진행·질문·답변을 메인에서 보고 바로 이어서 말한다", async ({ page }) => {
            const shot = async (name: string) => {
                if (!SHOTS) return;
                mkdirSync(SHOTS, { recursive: true });
                await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` });
            };
            await page.emulateMedia({ reducedMotion: "reduce" });
            const profile = await ensureProfile();
            const pay = await freshProject("결제앱-"), push = await freshProject("알림앱-");
            const main = await apiCall<{ session_id: string }>("GET", "/main");
            await login(page);
            if (width < 760) await page.getByRole("button", { name: "사이드바", exact: true }).click();
            await page.getByTestId("main-chat-entry").filter({ visible: true }).click();
            const view = sessionView(page, main.session_id);
            await expect(view).toBeVisible();
            await shot("0-처음");
            await expect(page.getByTestId("navigation-context").filter({ visible: true }).or(page.getByRole("tab", { name: /Canopy/ })).or(page.locator('[data-ui="main-title"]')).first()).toContainText("Canopy");

            const mark = `${width}-${Date.now()}`;
            const block = JSON.stringify([
                { project: pay.id.slice(-6), title: "결제 오류 문구 수정", task: `가-${mark}` },
                { project: push.id.slice(-6), title: "알림 묶어 보내기", task: `나-${mark}` },
            ]);
            await script({ marker: MAIN, frames: frames.text(["둘로 나눠서 맡길게.\n", "```grove-jobs\n", block, "\n```"]) });
            await script({ marker: `가-${mark}`, frames: frames.text(["오류 문구를 고치는 중이야."]).slice(0, 1), hang: true });
            await script({ marker: `나-${mark}`, frames: frames.tool(`ask-${mark}`, "ask_user", { question: "몇 분 단위로 묶을까요?", options: [{ label: "5분" }, { label: "10분" }], allow_free_text: false }) });
            await view.getByLabel("메시지 입력").fill("결제 오류 문구 고치고, 알림도 묶어서 보내 줘");
            await view.getByRole("button", { name: "보내기", exact: true }).click();

            const jobs = view.getByTestId("main-job");
            await expect(jobs).toHaveCount(2);
            await expect(view.getByTestId("main-handed").last()).toContainText("둘로 나눠서 맡길게.");
            await expect(view.getByTestId("main-handed").last()).not.toContainText("결제 오류 문구 수정");
            await expect(view).not.toContainText("grove-jobs");
            await expect(jobs.filter({ hasText: "결제 오류 문구 수정" })).toContainText("오류 문구를 고치는 중이야.");
            const asking = jobs.filter({ hasText: "알림 묶어 보내기" });
            await expect(asking).toContainText("답변 필요");
            // 답변이 필요한 일은 입력창 바로 위로 모은다.
            await expect(jobs.last()).toContainText("알림 묶어 보내기");
            await expect(jobs.getByTestId("main-job-model")).toHaveText(["fixture-model", "fixture-model"]);
            if (width < 760) await expect(page.getByTestId("navigation-context").filter({ visible: true })).toContainText("답변 필요 1 · 진행 중 1");
            else await expect(page.getByTestId("main-entry-job")).toHaveText([/알림 묶어 보내기.*답변 필요/, /결제 오류 문구 수정.*진행 중/]);
            // 보고 있는 메인에 이미 보이므로 같은 일을 상단 배너로 또 알리지 않는다.
            await expect(page.getByTestId("question-notice")).toHaveCount(0);
            await shot("1-진행");

            // 이어지는 말은 새 카드를 만들지 않고 진행 중인 일에 합친다.
            const unfinished = await apiCall<{ jobs: { id: string; project_id: string }[] }>("GET", "/main");
            const payJob = unfinished.jobs.find((job) => job.project_id === pay.id)!.id;
            await script({ marker: MAIN, frames: frames.text(["합칠게.\n", "```grove-jobs\n", JSON.stringify([{ job: payJob.slice(-6) }]), "\n```"]) });
            await view.getByLabel("메시지 입력").fill("영어 문구도 같이 고쳐 줘");
            await view.getByRole("button", { name: "보내기", exact: true }).click();
            await expect(view.getByTestId("main-merged").last()).toHaveText(`진행 중인 일에 합침 · ${pay.name} · 결제 오류 문구 수정`);
            await expect(jobs).toHaveCount(2);
            await shot("1b-합침");

            // 질문에는 메인에서 바로 답하고, 그 답으로 메인 모델을 부르지 않는다.
            const asked = await requestCount();
            await script({ marker: `나-${mark}`, frames: frames.text(["알림을 10분 단위로 묶었어.\n\n- 같은 사람에게 가는 알림만 묶어\n- 급한 알림은 바로 보내"]) });
            await asking.getByRole("button", { name: "10분", exact: true }).click();
            // 터치 화면은 고른 뒤 답하기로 보낸다.
            if (width < 760) await asking.getByRole("button", { name: "답하기", exact: true }).click();
            const answers = view.getByTestId("main-answer");
            const second = answers.filter({ hasText: "알림을 10분 단위로 묶었어." }).last();
            await expect(second).toContainText("급한 알림은 바로 보내");
            await script({ marker: `가-${mark}`, frames: frames.text(["영어 문구도 고쳤어."]) });
            await releaseScript();
            await expect(jobs).toHaveCount(0);
            const first = answers.filter({ hasText: pay.name }).last();
            await expect(first).toContainText("결제 오류 문구 수정");
            await expect(first).toContainText("영어 문구도 고쳤어.");

            // 답변에 이어서 말하면 그 대화로 바로 간다.
            await second.getByRole("button", { name: "이어서 말하기", exact: true }).click();
            await expect(view.getByTestId("reply-target")).toContainText("알림 묶어 보내기");
            await expect(view.getByLabel("메시지 입력")).toBeFocused();
            await shot("2-이어서");
            await script({ marker: `이어-${mark}`, frames: frames.text(["5분으로 바꿨어."]) });
            await view.getByLabel("메시지 입력").fill(`이어-${mark} 5분으로 바꿔 줘`);
            await view.getByRole("button", { name: "보내기", exact: true }).click();
            await expect(answers.filter({ hasText: "5분으로 바꿨어." }).last()).toContainText("알림 묶어 보내기");
            await expect(view.getByTestId("reply-target")).toHaveCount(0);
            expect(await requestCount()).toBe(asked);
            await shot("3-답변");

            await page.reload();
            await expect(answers.filter({ hasText: "5분으로 바꿨어." }).last()).toBeVisible();
            // 새로 열어도 답변이 남고, 최근 목록에는 메인이 섞이지 않으며, 메인에서 읽은 답은 일한 대화에서도 읽음이다.
            const worked = (await apiCall<{ items: { id: string }[] }>("GET", `/projects/${push.id}/sessions`)).items[0]!.id;
            await expect.poll(async () => (await apiCall<{ unread: boolean }>("GET", `/sessions/${worked}`)).unread).toBe(false);
            const { items } = await apiCall<{ items: { resource_id: string }[] }>("GET", "/recent?filter=all&limit=200");
            expect(items.some((item) => item.resource_id === main.session_id)).toBe(false);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

            const head = answers.filter({ hasText: "5분으로 바꿨어." }).last().getByTestId("main-origin");
            // 작업 과정도 일반 대화처럼 `진행사항 보기` 설정을 따른다. 기본값에서는 진행 글만 보이고, 명령 줄은 어느 설정에서도 보이지 않는다.
            await page.route(`**/api/v1/sessions/${worked}/messages*`, async (route) => {
                const response = await route.fetch(), body = await response.json() as { items: { role: string; content: Record<string, unknown> }[] };
                const last = body.items.filter((item) => item.role === "assistant").at(-1);
                if (last) Object.assign(last.content, {
                    response_parts: ["설정 파일을 확인할게.", last.content.text],
                    cli_work: [{ kind: "text", phase: "commentary", text: "설정 파일을 확인할게." }, { kind: "tool", index: 0 }, { kind: "tool", index: 1 }, { kind: "text", phase: "final_answer", text: last.content.text }],
                    cli_activity: [{ kind: "command", name: "shell", status: "completed", program: "ls" },
                        { kind: "tool", name: "Edit", status: "completed", paths: ["src/limit.ts"] }],
                });
                await route.fulfill({ response, json: body });
            });
            await head.click();
            if (width >= 760) {
                // 넓은 화면은 Canopy를 둔 채 옆에서 보고, 닫으면 쓰던 글과 초점이 그대로다.
                const peek = page.getByTestId("main-peek");
                await expect(peek.getByTestId("session-view")).toContainText("5분으로 바꿨어.");
                await expect(peek.getByLabel("메시지 입력")).toHaveCount(0);
                await expect(peek).not.toHaveAttribute("data-covers");
                await expect(peek).toContainText("설정 파일을 확인할게.");
                await expect(peek).not.toContainText(/명령 실행|limit\.ts/);
                await openSettings(page, "daemon");
                await page.getByLabel("설정 검색").fill("대화 표시");
                await selectChoice(page.getByRole("combobox", { name: "진행사항 보기", exact: true }), "detailed");
                await expect(page.getByTestId("setting-display.progress")).toContainText("저장됨");
                await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
                await expect(peek).toContainText("limit.ts");
                await expect(peek).not.toContainText("명령 실행");
                await view.getByLabel("메시지 입력").fill("쓰던 글");
                await shot("4-옆패널");
                // 나란히 놓기에 좁은 창에서는 대화 자리를 덮는다.
                await page.setViewportSize({ width: 930, height: 900 });
                await expect(peek).toHaveAttribute("data-covers");
                await shot("5-좁은창");
                await peek.getByRole("button", { name: "작업 과정 닫기", exact: true }).click();
                await expect(peek).toBeHidden();
                await expect(view.getByLabel("메시지 입력")).toHaveValue("쓰던 글");
                await head.click();
                await expect(peek).toBeVisible();
                await page.keyboard.press("Escape");
                await expect(peek).toBeHidden();
                await expect(head).toBeFocused();
                await view.getByLabel("메시지 입력").fill("");
                await page.setViewportSize({ width, height: 900 });
                await head.click();
                await peek.getByRole("button", { name: "이 대화로 이동", exact: true }).click();
            }
            await expect(view).toBeHidden();
            await expect(page.getByTestId("session-view").filter({ visible: true })).toContainText("5분으로 바꿨어.");
            await shot("7-대화");
            if (width >= 760) {
                // 맡긴 대화는 열어 봐도 최근에 없고, 직접 말하면 그때부터 나온다.
                const listed = page.getByTestId("recent-item").filter({ hasText: "알림 묶어 보내기" });
                const read = page.waitForResponse((r) => r.url().includes("/recent?") && r.url().includes("direct=true"));
                await page.getByRole("button", { name: /^최근 .* 범위$/ }).and(page.locator('[aria-pressed="false"]')).first().click();
                await read;
                await expect(listed).toHaveCount(0);
                const direct = sessionView(page, worked);
                await script({ marker: `직접-${mark}`, frames: frames.text(["직접 답했어."]) });
                await direct.getByLabel("메시지 입력").fill(`직접-${mark} 하나만 더`);
                await direct.getByRole("button", { name: "보내기", exact: true }).click();
                await expect(direct).toContainText("직접 답했어.");
                await expect(listed).toHaveCount(1);
                await shot("8-최근");
            }
            if (width < 760) {
                // 새 대화는 시작할 프로젝트부터 고른다.
                await page.getByRole("button", { name: "사이드바", exact: true }).click();
                await page.getByTestId("main-chat-entry").filter({ visible: true }).click();
                await page.getByRole("banner").getByRole("button", { name: "새 대화", exact: true }).click();
                await shot("9-새대화");
                await page.getByRole("menuitem", { name: pay.name, exact: true }).click();
                await expect(page.getByTestId("project-view").filter({ visible: true })).toBeVisible();
            }
            expect(profile).toBeTruthy();
        });
    });
}
