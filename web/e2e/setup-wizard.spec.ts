import { test, expect, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { registerBrowser, selectChoice, state } from "./helpers";
import { configurePairing } from "./global-setup";

async function signIn(page: Page, url: string, token: string) {
    await registerBrowser(page, url, token);
    await page.goto(url);
    await page.locator("html[data-hydrated=true]").waitFor({ state: "attached" });
}

test("새 데몬의 5단계, 재접속, 추가 브라우저의 로컬 전용 설정", async ({ page, browser }, info) => {
    const data = mkdtempSync(join(tmpdir(), "grove-setup-e2e-"));
    const cliDir = state().cliDir;
    // 계정 단계의 로그인 버튼은 로그인하지 않은 계정에만 보인다.
    const cliAuth = (value: "in" | "out") => { if (cliDir) for (const name of ["claude-auth", "codex-auth"]) writeFileSync(join(cliDir, name), value); };
    cliAuth("out");
    configurePairing(process.env.GROVE_BIN!, data);
    // 시작 출력을 놓치지 않도록 기다리는 준비는 서버를 띄우기 전에 끝낸다.
    const other = await browser.newContext();
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const child = spawn(process.env.GROVE_BIN!, ["serve", "--json", "--listen", "127.0.0.1:0", "--data-dir", data], {
        env: { ...process.env, GROVE_WEB_DIR: join(state().work, "web"), GROVE_LOG: "off",
            ...(cliDir ? { PATH: `${cliDir}:${process.env.PATH}`, CLI_FIXTURE_DIR: cliDir } : {}) },
        stdio: ["ignore", "pipe", "inherit"],
    });
    const exited = once(child, "exit");
    const read = createInterface({ input: child.stdout });
    try {
        const [line] = await once(read, "line", { signal: AbortSignal.timeout(15_000) });
        const url = (JSON.parse(line) as { url: string }).url;
        const owner = readFileSync(join(data, "owner-token"), "utf8").trim();
        await page.setViewportSize({ width: 390, height: 844 });
        await signIn(page, url, owner);
        const wizard = page.getByTestId("setup-wizard");
        const heading = (name: string) => wizard.getByRole("heading", { name, exact: true });
        const choice = (name: string) => wizard.getByRole("combobox", { name, exact: true });
        const next = wizard.getByRole("button", { name: "다음", exact: true });
        const workspace = page.getByTestId("conn");
        await expect(heading("테마")).toBeVisible();
        await expect(workspace).toHaveCount(0);
        await expect(wizard).toContainText("로컬 설정 · 1/4");
        for (const [theme, cardColor] of [["light-gray", "rgb(217, 217, 217)"], ["charcoal", "rgb(53, 60, 71)"]] as const) {
            await selectChoice(choice("테마"), theme);
            await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
            await expect(wizard).toHaveCSS("background-color", cardColor);
            await page.screenshot({ path: info.outputPath(`setup-${theme}-390.png`) });
        }
        await selectChoice(choice("테마"), "soft");
        await expect(page.locator("html")).toHaveAttribute("data-theme", "soft");
        await page.screenshot({ path: info.outputPath("setup-theme-390.png") });
        await next.click();
        await expect(heading("Enter로 보내기")).toBeVisible();
        const enter = choice("Enter로 보내기");
        await expect(enter).toHaveAttribute("data-selected-value", "false");
        await selectChoice(enter, "true");
        await wizard.getByRole("button", { name: "뒤로", exact: true }).click();
        await expect(choice("테마")).toHaveAttribute("data-selected-value", "soft");
        await next.click();
        await expect(enter).toHaveAttribute("data-selected-value", "true");
        await next.click();
        await expect(heading("계정 로그인")).toBeVisible();
        await page.reload();
        await expect(heading("계정 로그인")).toBeVisible();
        await expect(workspace).toHaveCount(0);
        if (cliDir) {
            for (const name of ["Claude Code", "Codex"]) {
                await expect(wizard.getByRole("region", { name: `${name} 계정`, exact: true })
                    .getByRole("button", { name: "로그인", exact: true })).toBeEnabled();
            }
        }
        await page.screenshot({ path: info.outputPath("setup-accounts-390.png") });
        await next.click(); // 계정 로그인은 선택 사항이다.
        const style = choice("출력 스타일");
        await expect(style).toHaveAttribute("data-selected-value", "default");
        await selectChoice(style, "simple");
        await expect(wizard.getByRole("heading", { name: "서버 PC 제어" })).toHaveCount(0);
        await expect(workspace).toHaveCount(0);
        await wizard.getByRole("button", { name: "설정 완료", exact: true }).click();
        await expect(workspace).toHaveText("연결됨");
        await page.reload();
        await expect(workspace).toHaveText("연결됨");
        await expect(page.locator("html")).toHaveAttribute("data-theme", "soft");
        // 완료를 확인한 기기는 새로고침에서 응답을 기다리지 않는다. 데몬 데이터가 새로 만들어졌으면 응답을 받고 설정 화면으로 바꾼다.
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        await page.route("**/api/v1/daemon-setup", async (route) => {
            await held;
            await route.fulfill({ json: { required: true, preferences: { output_style: "default", output_style_revision: 0, output_style_options: ["default", "simple"] } } });
        });
        await page.reload();
        await expect(workspace).toHaveText("연결됨");
        await expect(wizard).toHaveCount(0);
        release();
        await expect(wizard).toBeVisible();
        await expect(workspace).toHaveCount(0);
        // 기록도 지워져 다음에는 다시 응답을 기다린다.
        await page.unroute("**/api/v1/daemon-setup");
        await page.reload();
        await expect(workspace).toHaveText("연결됨");
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem("grove.device.prefs")!).enterToSend)).toBe(true);

        const second = await other.newPage();
        await signIn(second, url, owner);
        const local = second.getByTestId("setup-wizard");
        await expect(local).toContainText("로컬 설정 · 1/2");
        await local.getByRole("button", { name: "다음", exact: true }).click();
        await local.getByRole("button", { name: "설정 완료", exact: true }).click();
        await expect(second.getByTestId("conn")).toHaveText("연결됨");
        // 터치 키보드에는 Enter 설정이 쓰이지 않으므로 휴대폰은 테마만 정한다.
        const third = await phone.newPage();
        await signIn(third, url, owner);
        const touch = third.getByTestId("setup-wizard");
        await expect(touch).toContainText("로컬 설정 · 1/1");
        await touch.getByRole("button", { name: "설정 완료", exact: true }).click();
        await expect(third.getByTestId("conn")).toHaveText("연결됨");
        await third.reload();
        await expect(third.getByTestId("conn")).toHaveText("연결됨");
        await expect(touch).toHaveCount(0);
        const response = await fetch(`${url}api/v1/settings/effective`, { headers: { authorization: `Bearer ${owner}` } });
        const { items } = await response.json() as { items: { key: string; effective: unknown }[] };
        expect(items.find(({ key }) => key === "output.style")?.effective).toBe("simple");
        expect(items.some(({ key }) => key === "computer.enabled")).toBe(false);
    } finally {
        await other.close();
        await phone.close();
        child.kill();
        await exited;
        read.close();
        rmSync(data, { recursive: true, force: true });
        cliAuth("in");
    }
});
