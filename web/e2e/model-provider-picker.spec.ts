import { expect, test } from "@playwright/test";
import { apiCall, closeModelSettings, composerOption, composerSetting, ensureProfile, ensureProjects, login, sessionView, state } from "./helpers";

for (const mobile of [false, true]) {
    test.describe(mobile ? "390px" : "desktop", () => {
        test.use({ viewport: { width: mobile ? 390 : 1280, height: 844 }, isMobile: mobile, hasTouch: mobile });

        test("공급자는 목록만 열고 실제 모델을 골라야 선택이 바뀐다", async ({ page }, info) => {
            const { a } = await ensureProjects();
            const initial = await ensureProfile();
            const codex = await apiCall<{ id: string }>("POST", "/model-profiles", {
                name: "Codex", protocol: "codex_cli", base_url: "", model: "default",
            });
            const claude = await apiCall<{ id: string }>("POST", "/model-profiles", {
                name: "Claude", protocol: "claude_code", base_url: "", model: "default",
            });
            const literal = await apiCall<{ id: string }>("POST", "/model-profiles", {
                name: "Literal API model", protocol: "openai", base_url: `http://127.0.0.1:${state().fixturePort}/v1`, model: "default",
            });
            const session = await apiCall<{ id: string }>("POST", `/projects/${a.id}/sessions`, { title: `provider-picker-${mobile}` });
            await apiCall("POST", "/recent/touch", { kind: "session", project_id: a.id, resource_id: session.id });
            await page.addInitScript(() => localStorage.setItem("grove.device.prefs", JSON.stringify({ design: "current", theme: "dark" })));
            try {
                await login(page);
                if (mobile) await page.getByRole("button", { name: "사이드바", exact: true }).click();
                await page.getByRole("region", { name: "최근", exact: true })
                    .getByRole("button", { name: `provider-picker-${mobile}` }).click();
                const view = sessionView(page, session.id);
                await composerOption(view, "모델 프로필", initial);
                await view.getByLabel("메시지 입력").fill("모델 목록을 둘러봐도 남는 초안");
                const picker = await composerSetting(view, "모델 프로필");
                const summary = view.getByTestId("model-summary");
                await expect(summary).toHaveText("fixture-model");
                await picker.click();
                const codexCategory = page.getByRole("menuitem", { name: "Codex", exact: true });
                const claudeCategory = page.getByRole("menuitem", { name: "Claude", exact: true });
                const menus = page.getByRole("menu");
                const claudeModels = menus.and(page.getByTestId(`model-profile-models-${claude.id}`));
                const codexModels = menus.and(page.getByTestId(`model-profile-models-${codex.id}`));
                await expect(codexCategory).not.toHaveAttribute("aria-checked");
                // 공급자 이름 앞에 Claude·Codex 기호를 붙여 구분한다.
                await expect(claudeCategory.locator('[data-provider-mark="claude_code"]')).toBeVisible();
                await expect(codexCategory.locator('[data-provider-mark="codex_cli"]')).toBeVisible();
                await claudeCategory.click();
                await expect(claudeModels).toBeVisible();
                if (mobile) await claudeModels.getByRole("menuitem", { name: /Back|뒤로/ }).click();
                await codexCategory.click();
                await expect(codexModels).toBeVisible();
                await expect(claudeModels).toBeHidden();
                if (!mobile) {
                    await claudeCategory.press("ArrowRight");
                    await expect(claudeModels).toBeVisible();
                    await expect(codexModels).toBeHidden();
                    await codexCategory.press("ArrowRight");
                    await expect(claudeModels).toBeHidden();
                }
                await expect(codexModels.getByRole("menuitemradio", { name: "Fixture Light", exact: true })).toBeVisible();
                // 기본은 계열별 최신 버전만 보이고, 목록 끝 스위치로 이전 버전까지 펼친다.
                const allModels = codexModels.getByRole("menuitemcheckbox", { name: /^전체 모델 보기/ });
                await expect(codexModels.getByRole("menuitemradio")).toHaveText(["GPT-6.1", "Fixture Codex", "Fixture Light"]);
                await expect(allModels).toHaveAttribute("aria-checked", "false");
                await expect(allModels).toContainText("+2");
                await allModels.click();
                await expect(allModels).toHaveAttribute("aria-checked", "true");
                await expect(codexModels.getByRole("menuitemradio")).toHaveText([
                    "GPT-6.1", "GPT-5.10", "GPT-5.6", "Fixture Codex", "Fixture Light",
                ]);
                await allModels.click();
                await expect(allModels).toHaveAttribute("aria-checked", "false");
                await expect(codexModels.getByRole("menuitemradio")).toHaveText(["GPT-6.1", "Fixture Codex", "Fixture Light"]);
                await expect(codexModels).not.toContainText("기본 모델");
                await expect(picker).toHaveAttribute("data-selected-value", initial);
                await expect(summary).toHaveText("fixture-model");
                await page.screenshot({ path: info.outputPath(`model-provider-${mobile ? "390" : "desktop"}.png`) });
                await codexModels.getByRole("menuitemradio", { name: "Fixture Light", exact: true }).click();
                const chosenCodex = JSON.stringify([codex.id, "fixture-light"]);
                await expect(picker).toHaveAttribute("data-selected-value", chosenCodex);
                await expect(summary).toHaveText("Fixture Light");
                await expect(view.getByRole("button", { name: "모델 설정" }).locator('[data-provider-mark="codex_cli"]').first()).toBeVisible();

                await picker.click();
                await claudeCategory.click();
                await expect(claudeModels.getByRole("menuitemradio", { name: "Fixture Claude", exact: true })).toBeVisible();
                await expect(claudeModels.getByRole("menuitemradio")).toHaveText(["Opus 5.5", "Fixture Claude"]);
                await expect(claudeModels.getByRole("menuitemcheckbox")).toHaveCount(0);
                await expect(claudeModels).not.toContainText("기본 모델");
                await expect(picker).toHaveAttribute("data-selected-value", chosenCodex);
                await expect(summary).toHaveText("Fixture Light");
                await claudeModels.getByRole("menuitemradio", { name: "Fixture Claude", exact: true }).click();
                const chosenClaude = JSON.stringify([claude.id, "fixture-claude"]);
                await expect(picker).toHaveAttribute("data-selected-value", chosenClaude);
                await expect(summary).toHaveText("Fixture Claude");
                await closeModelSettings(view);
                await expect(view.getByLabel("메시지 입력")).toHaveValue("모델 목록을 둘러봐도 남는 초안");
                await page.reload();
                const restored = sessionView(page, session.id);
                await expect(restored.getByTestId("model-summary")).toHaveText("Fixture Claude");
                await expect(await composerSetting(restored, "모델 프로필")).toHaveAttribute("data-selected-value", chosenClaude);
                await (await composerSetting(restored, "모델 프로필")).click();
                await page.getByRole("menuitem", { name: "Literal API model", exact: true }).click();
                const literalModels = menus.and(page.getByTestId(`model-profile-models-${literal.id}`));
                await expect(literalModels.getByRole("menuitemradio", { name: "default", exact: true })).toBeVisible();
                const profiles = await apiCall<{ id: string; model: string }[]>("GET", "/model-profiles");
                expect(profiles.find((p) => p.id === codex.id)!.model).toBe("default");
                expect(profiles.find((p) => p.id === claude.id)!.model).toBe("default");
            } finally {
                await apiCall("DELETE", `/model-profiles/${codex.id}`);
                await apiCall("DELETE", `/model-profiles/${claude.id}`);
                await apiCall("DELETE", `/model-profiles/${literal.id}`);
            }
        });
    });
}
