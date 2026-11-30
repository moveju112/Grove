import { expect, test } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { frames } from "./fixture";
import { apiCall, ensureProfile, ensureProjects, login, script, sessionView, state } from "./helpers";

// 서버 PC가 아닌 기기(모바일 브라우저)에서는 텍스트가 아닌 파일 경로를 누르면 내려받는다.
// 서버 PC 판별과 기본 앱 실행은 tests/integration/external_editor.rs가 격리된 실행기로 검사한다.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });

test("모바일에서 답 안의 문서 경로를 누르면 내려받고 텍스트 파일은 미리 본다", async ({ page }, info) => {
    await ensureProjects();
    const profile = await ensureProfile();
    const root = mkdtempSync(join(dirname(state().projA), "file-open-"));
    mkdirSync(join(root, "창업패키지_결과"));
    const doc = join(root, "창업패키지_결과", "창업패키지_sol6.2_결과.hwpx");
    writeFileSync(doc, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x00, 0x01]));
    writeFileSync(join(root, "창업패키지_결과", "요약.md"), "# 요약 본문\n");
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: root });
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "결과 파일 열기" });
    await apiCall("POST", "/recent/touch", { kind: "session", project_id: project.id, resource_id: session.id });
    await script({ frames: frames.text([`결과 파일은 \`${doc}\`야.\n\n요약은 \`${root}/창업패키지_결과/요약.md\`에 있어.`]) });
    const accepted = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, { profile_id: profile, text: "결과 알려줘" });
    await expect.poll(async () => (await apiCall<{ status: string }>("GET", `/turns/${accepted.turn.id}`)).status).toBe("completed");
    await login(page);
    await page.getByRole("button", { name: "사이드바", exact: true }).click();
    await page.getByRole("region", { name: "최근", exact: true }).getByRole("button", { name: /결과 파일 열기/ }).first().click();
    const view = sessionView(page, session.id);
    const answer = view.getByTestId("msg-assistant").last();
    await expect(answer.getByTestId("file-ref")).toHaveCount(2, { timeout: 15_000 });
    await answer.screenshot({ path: info.outputPath("file-open-390.png"), animations: "disabled" });
    const [download] = await Promise.all([page.waitForEvent("download"), answer.getByTestId("file-ref").first().tap()]);
    expect(download.suggestedFilename()).toBe("창업패키지_sol6.2_결과.hwpx");
    expect(readFileSync(await download.path())).toEqual(readFileSync(doc));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await answer.getByTestId("file-ref").last().tap();
    const preview = page.getByRole("dialog", { name: "창업패키지_결과/요약.md 미리보기", exact: true });
    await expect(preview.getByRole("heading", { name: "요약 본문" })).toBeVisible();
});
