import { expect, test } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiCall, state } from "./helpers";

test.skip(process.env.GROVE_E2E_FAKE_CLI !== "1", "전용 CLI fixture로 실행: GROVE_E2E_FAKE_CLI=1");

test("Claude와 Codex를 왕복해도 최신 Grove 이력이 이어지고 연속 턴은 CLI를 재개한다", async () => {
    const root = mkdtempSync(join(state().projA, "cli-history-switch-"));
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: root });
    const claude = await apiCall<{ id: string }>("POST", "/agent-backends/claude_code/connect");
    const codex = await apiCall<{ id: string }>("POST", "/agent-backends/codex_cli/connect");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "CLI history switch" });
    const path = `/sessions/${session.id}`;
    const prompts = ["claude initial", "claude consecutive", "codex first switch", "claude return", "codex return", "codex consecutive"];
    const profiles = [claude, claude, codex, claude, codex, codex];
    for (const [i, text] of prompts.entries()) {
        const { turn } = await apiCall<{ turn: { id: string } }>("POST", `${path}/turns`, {
            text, profile_id: profiles[i]!.id, tools: false,
        });
        await expect.poll(async () => (await apiCall<{ status: string }>("GET", `/turns/${turn.id}`)).status).toBe("completed");
    }

    type Wire = { cwd: string; provider: string; threadId: string; text?: string; input?: { text: string }[] };
    const calls = readFileSync(join(state().cliDir!, "native-turns.jsonl"), "utf8").trim().split("\n")
        .map((line) => JSON.parse(line) as Wire).filter((call) => call.cwd === root);
    expect(calls.map((call) => call.provider)).toEqual(["claude", "claude", "codex", "claude", "codex", "codex"]);
    const texts = calls.map((call) => call.text ?? call.input![0]!.text);
    expect(calls[1]!.threadId).toBe(calls[0]!.threadId);
    expect(texts[1]).toBe(prompts[1]);
    expect(calls[3]!.threadId).not.toBe(calls[0]!.threadId);
    expect(calls[4]!.threadId).not.toBe(calls[2]!.threadId);
    expect(calls[5]!.threadId).toBe(calls[4]!.threadId);
    expect(texts[5]).toBe(prompts[5]);

    for (const i of [2, 3, 4]) {
        const text = texts[i]!;
        const history = text.split("<previous_conversation>\n")[1]!.split("\n</previous_conversation>")[0]!;
        expect(history.split("\n").map((line) => JSON.parse(line))).toEqual(prompts.slice(0, i).flatMap((earlier, index) => [
            { role: "user", text: earlier },
            { role: "assistant", text: `에이전트 답변 ${index === 1 ? 2 : 1}` },
        ]));
        expect(text.endsWith(`</previous_conversation>\n\n${prompts[i]}`)).toBe(true);
    }
});

test("응답 중에 멈춘 Claude 턴은 다음 요청에서 같은 CLI 세션을 이어 쓴다", async () => {
    const root = mkdtempSync(join(state().projA, "cli-interrupted-"));
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: root });
    const claude = await apiCall<{ id: string }>("POST", "/agent-backends/claude_code/connect");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "CLI interrupted" });
    const path = `/sessions/${session.id}`;
    const held = await apiCall<{ turn: { id: string } }>("POST", `${path}/turns`, {
        text: "fixture-claude-hold", profile_id: claude.id, tools: false,
    });
    // 서버가 CLI의 응답 시작을 반영한 뒤에 멈춘다. 그 전에 끊긴 입력은 CLI 기록에 없을 수 있다.
    await expect.poll(async () => (await apiCall<{ evidence: { text?: string } | null }>("GET", `/turns/${held.turn.id}`)).evidence?.text,
        { timeout: 15_000 }).toBe("중단 대기 중");
    await apiCall("POST", `/turns/${held.turn.id}/cancel`);
    await expect.poll(async () => (await apiCall<{ status: string }>("GET", `/turns/${held.turn.id}`)).status).toBe("cancelled");
    const { turn } = await apiCall<{ turn: { id: string } }>("POST", `${path}/turns`, { text: "after stop", profile_id: claude.id, tools: false });
    await expect.poll(async () => (await apiCall<{ status: string }>("GET", `/turns/${turn.id}`)).status).toBe("completed");

    type Wire = { cwd: string; threadId: string; text: string; args: string[] };
    const calls = readFileSync(join(state().cliDir!, "native-turns.jsonl"), "utf8").trim().split("\n")
        .map((line) => JSON.parse(line) as Wire).filter((call) => call.cwd === root);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.threadId).toBe(calls[0]!.threadId);
    expect(calls[1]!.args).toContain("--resume");
    const text = calls[1]!.text;
    expect(text.startsWith("<grove_notice>\n") && text.includes("because the user stopped it")).toBe(true);
    expect(text.endsWith("</grove_notice>\n\nafter stop")).toBe(true);
    expect(text).not.toContain("<previous_conversation>");

    // 이어 쓸 세션을 열지 못하면 같은 요청을 Grove 이력으로 새 세션에서 다시 시작한다.
    const heldAgain = await apiCall<{ turn: { id: string } }>("POST", `${path}/turns`, {
        text: "fixture-claude-hold again", profile_id: claude.id, tools: false,
    });
    await expect.poll(async () => (await apiCall<{ evidence: { text?: string } | null }>("GET", `/turns/${heldAgain.turn.id}`)).evidence?.text,
        { timeout: 15_000 }).toBe("중단 대기 중");
    await apiCall("POST", `/turns/${heldAgain.turn.id}/cancel`);
    await expect.poll(async () => (await apiCall<{ status: string }>("GET", `/turns/${heldAgain.turn.id}`)).status).toBe("cancelled");
    const failing = join(state().cliDir!, "claude-resume-fails");
    writeFileSync(failing, "");
    try {
        const { turn: retried } = await apiCall<{ turn: { id: string } }>("POST", `${path}/turns`, { text: "after failed resume", profile_id: claude.id, tools: false });
        await expect.poll(async () => (await apiCall<{ status: string }>("GET", `/turns/${retried.id}`)).status).toBe("completed");
    } finally {
        rmSync(failing, { force: true });
    }
    const after = readFileSync(join(state().cliDir!, "native-turns.jsonl"), "utf8").trim().split("\n")
        .map((line) => JSON.parse(line) as Wire).filter((call) => call.cwd === root);
    expect(after).toHaveLength(4);
    expect(after[2]!.threadId).toBe(calls[0]!.threadId);
    expect(after[3]!.threadId).not.toBe(calls[0]!.threadId);
    expect(after[3]!.args).not.toContain("--resume");
    expect(after[3]!.text).toContain("<previous_conversation>");
    expect(after[3]!.text).not.toContain("<grove_notice>");
    expect(after[3]!.text.endsWith("after failed resume")).toBe(true);
});

test("중단하고 보낸 메시지는 멈춘 Claude 턴의 CLI 세션을 이어 쓴다", async () => {
    const root = mkdtempSync(join(state().projA, "cli-interrupt-send-"));
    const project = await apiCall<{ id: string }>("POST", "/projects", { root_path: root });
    const claude = await apiCall<{ id: string }>("POST", "/agent-backends/claude_code/connect");
    const session = await apiCall<{ id: string }>("POST", `/projects/${project.id}/sessions`, { title: "CLI interrupt send" });
    const held = await apiCall<{ turn: { id: string } }>("POST", `/sessions/${session.id}/turns`, {
        text: "fixture-claude-hold", profile_id: claude.id, tools: false,
    });
    await expect.poll(async () => (await apiCall<{ evidence: { text?: string } | null }>("GET", `/turns/${held.turn.id}`)).evidence?.text,
        { timeout: 15_000 }).toBe("중단 대기 중");
    await apiCall("POST", `/sessions/${session.id}/followups`, { kind: "interrupt", text: "redirect", profile_id: claude.id, tools: false });
    await expect.poll(async () => (await apiCall<{ id: string; status: string }[]>("GET", `/sessions/${session.id}/turns`))
        .map((turn) => turn.id === held.turn.id ? `held:${turn.status}` : turn.status).sort()).toEqual(["completed", "held:cancelled"]);

    type Wire = { cwd: string; threadId: string; text: string; args: string[] };
    const calls = readFileSync(join(state().cliDir!, "native-turns.jsonl"), "utf8").trim().split("\n")
        .map((line) => JSON.parse(line) as Wire).filter((call) => call.cwd === root);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.threadId).toBe(calls[0]!.threadId);
    expect(calls[1]!.args).toContain("--resume");
    expect(calls[1]!.text.startsWith("<grove_notice>\n") && calls[1]!.text.includes("because the user stopped it")).toBe(true);
    expect(calls[1]!.text.endsWith("</grove_notice>\n\nredirect")).toBe(true);
});
