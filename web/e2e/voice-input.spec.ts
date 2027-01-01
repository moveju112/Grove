import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { dirname, join } from "node:path";
import { apiCall, composerOption, ensureProfile, login, openSettings, selectChoice, sessionView, state } from "./helpers";

// 녹음·변환·전송까지 실제 브라우저 경로를 쓴다. 마이크 소리와 인식 실행 파일만 대역이다(global-setup).
test.use({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
});

type Effective = { items: { key: string; layers: { server?: { revision: number } } }[] };

async function setVoice(value: boolean | null) {
    const item = (await apiCall<Effective>("GET", "/settings/effective")).items.find((entry) => entry.key === "voice.enabled")!;
    await apiCall("PUT", "/settings/server/-/voice.enabled", { expected_revision: item.layers.server?.revision ?? 0, value });
}

// Chrome의 가짜 마이크는 신호음 사이가 무음이라 짧은 녹음이 무음으로 걸러질 수 있다. 크기가 일정한 소리를 쓴다.
async function fakeMicrophone(page: Page, volume: number) {
    await page.addInitScript((level) => {
        navigator.mediaDevices.getUserMedia = async () => {
            const audio = new AudioContext();
            await audio.resume();
            const tone = audio.createOscillator();
            const gain = audio.createGain();
            gain.gain.value = level;
            const out = audio.createMediaStreamDestination();
            tone.connect(gain).connect(out);
            tone.start();
            return out.stream;
        };
    }, volume);
}

async function openConversation(page: Page) {
    const root = mkdtempSync(join(dirname(state().projA), "voice-"));
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: root });
    await ensureProfile();
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "음성 입력" });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
    await login(page);
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByTestId("mobile-drawer-left").getByRole("button", { name: /음성 입력/ }).first().click();
    // 서랍이 닫히는 동안에는 뒤쪽 화면이 입력을 받지 않는다.
    await expect(page.getByTestId("mobile-drawer-left")).toHaveJSProperty("open", false);
    const view = sessionView(page, session.id);
    await expect(view.getByTestId("composer")).toBeVisible();
    return { view, session };
}

test.afterEach(async () => { await setVoice(null); });

test("기본으로 버튼이 없고, 설정에서 켜면 말한 내용을 보내지 않고 입력창에 붙인다", async ({ page }, info) => {
    await fakeMicrophone(page, 0.5);
    const { view, session } = await openConversation(page);
    const input = view.getByLabel("메시지 입력", { exact: true });
    const mic = view.getByRole("button", { name: "음성 입력", exact: true });
    await expect(mic).toHaveCount(0);

    await openSettings(page, "daemon");
    const settings = page.getByTestId("settings");
    await settings.getByLabel("설정 검색", { exact: true }).fill("음성 입력");
    const choice = settings.getByTestId("setting-voice.enabled").getByRole("combobox", { name: "음성 입력", exact: true });
    await expect(choice).toHaveAttribute("data-selected-value", "false");
    await selectChoice(choice, "true");
    await expect(settings.getByTestId("setting-voice.enabled")).toContainText("저장됨");
    await page.screenshot({ path: info.outputPath("voice-setting-390.png") });
    await page.getByRole("button", { name: "설정 닫기", exact: true }).click();

    await input.fill("쓰던 글");
    await mic.click();
    const stop = view.getByRole("button", { name: "말하기 끝내기", exact: true });
    await expect(stop).toHaveAttribute("aria-pressed", "true");
    // 입력창 도구 줄은 녹음 중에도 화면 폭 안에 한 줄로 남는다.
    const bar = view.getByTestId("composer-bar");
    const buttons = bar.getByRole("button").filter({ visible: true });
    const boxes = await buttons.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, middle: (top + bottom) / 2 })));
    const names = await buttons.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
    expect(names.slice(-3, -1), "음성 입력, 컨텍스트, 보내기 순서").toEqual(["말하기 끝내기", "context 사용량"]);
    const area = (await bar.boundingBox())!;
    for (const [i, box] of boxes.entries()) {
        expect(box.right).toBeLessThanOrEqual(area.x + area.width + 1);
        expect(Math.abs(box.middle - boxes[0]!.middle)).toBeLessThanOrEqual(2);
        if (i) expect(box.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right - 1);
    }
    await page.screenshot({ path: info.outputPath("voice-recording-390.png") });
    await page.waitForTimeout(400);
    await stop.click();
    await expect(input).toHaveValue("쓰던 글 방금 고친 내용 커밋해줘.");
    await expect(mic).toBeEnabled();
    await page.screenshot({ path: info.outputPath("voice-result-390.png") });
    const messages = await apiCall<{ items: unknown[] }>("GET", `/sessions/${session.id}/messages`);
    expect(messages.items).toHaveLength(0);

    await setVoice(false);
    await expect(mic).toHaveCount(0);
});

test("마이크를 열 수 없으면 이유를 알리고 입력은 그대로 둔다", async ({ page }) => {
    await setVoice(true);
    await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    const { view } = await openConversation(page);
    const input = view.getByLabel("메시지 입력", { exact: true });
    await input.fill("쓰던 글");
    await view.getByRole("button", { name: "음성 입력", exact: true }).click();
    await expect(view.getByText(/마이크 권한이 꺼져 있어요/)).toBeVisible();
    await expect(input).toHaveValue("쓰던 글");
});

test("말소리가 없으면 지어낸 글을 넣지 않고 다시 말하라고 알린다", async ({ page }) => {
    await setVoice(true);
    await fakeMicrophone(page, 0);
    const { view } = await openConversation(page);
    const input = view.getByLabel("메시지 입력", { exact: true });
    await input.fill("쓰던 글");
    await view.getByRole("button", { name: "음성 입력", exact: true }).click();
    const stop = view.getByRole("button", { name: "말하기 끝내기", exact: true });
    await expect(stop).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(400);
    await stop.click();
    await expect(view.getByText("들린 말이 없어요. 다시 말해 주세요.")).toBeVisible();
    await expect(input).toHaveValue("쓰던 글");
});

test("좁은 화면에서 모델 이름이 길어도 음성 버튼이 다른 조작을 가리거나 밀어내지 않는다", async ({ page }, info) => {
    const profile = await apiCall<{ id: string }>("POST", "/model-profiles", {
        name: "음성 폭 확인", protocol: "openai", base_url: `http://127.0.0.1:${state().fixturePort}/v1`, model: "gpt-6.1-sol-very-long-model-name-for-a-small-mobile-screen",
    });
    try {
        const { view } = await openConversation(page);
        await view.getByLabel("메시지 입력", { exact: true }).fill("쓰던 글");
        await composerOption(view, "모델 프로필", profile.id);
        const mic = view.getByRole("button", { name: "음성 입력", exact: true });
        for (const voice of [false, true]) {
            await setVoice(voice);
            await expect(mic).toHaveCount(voice ? 1 : 0);
            for (const width of [360, 390]) {
                await page.setViewportSize({ width, height: 844 });
                await expect.poll(() => view.getByTestId("composer-bar").evaluate((node) => {
                    const composer = node.closest<HTMLElement>('[data-testid="composer"]')!;
                    const buttons = [...node.querySelectorAll<HTMLButtonElement>("button")].filter((button) => button.getBoundingClientRect().width > 0);
                    return {
                        reachable: buttons.every((button) => {
                            const box = button.getBoundingClientRect();
                            return box.left >= 0 && box.right <= innerWidth
                                && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("button") === button;
                        }),
                        // 버튼의 투명한 터치 확장은 카드 안에서 허용한다(composer-layout.mobile과 같은 기준).
                        noOverflow: composer.scrollWidth <= composer.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth,
                    };
                })).toEqual({ reachable: true, noOverflow: true });
                await page.screenshot({ path: info.outputPath(`voice-long-model-${voice}-${width}.png`) });
            }
        }
    } finally {
        await apiCall("DELETE", `/model-profiles/${profile.id}`);
    }
});
