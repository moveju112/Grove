import { describe, expect, it } from "vitest";
import { accountPanelLead, accountPanelShown, accountPanelsVersion, registerAccountPanel, subscribeAccountPanels } from "./accountPanels";

describe("accountPanels", () => {
    it("같은 계정 칸이 여럿이면 마지막 칸이 닫힐 때까지 떠 있는 것으로 본다", () => {
        let calls = 0;
        const unsubscribe = subscribeAccountPanels(() => { calls += 1; });
        const before = accountPanelsVersion();
        const row = registerAccountPanel("codex_cli", "row");
        const first = registerAccountPanel("codex_cli", "login");
        const second = registerAccountPanel("codex_cli", "login");
        expect(accountPanelShown("codex_cli", "login")).toBe(true);
        expect(accountPanelShown("claude_code", "login")).toBe(false);
        first();
        first();
        expect(accountPanelShown("codex_cli", "login")).toBe(true);
        second();
        expect(accountPanelShown("codex_cli", "login")).toBe(false);
        expect(accountPanelShown("codex_cli", "row")).toBe(true);
        row();
        expect(accountPanelShown("codex_cli", "row")).toBe(false);
        // 등록 3번과 해제 3번만 알린다. 이미 해제한 칸을 다시 해제해도 바뀌지 않는다.
        expect(calls).toBe(6);
        expect(accountPanelsVersion()).toBe(before + 6);
        unsubscribe();
    });

    it("같은 계정의 여러 프로필 행 중 먼저 뜬 행 하나만 대화상자를 맡고, 닫히면 다음 행이 맡는다", () => {
        const a = Symbol("a");
        const b = Symbol("b");
        const releaseA = registerAccountPanel("claude_code", "row", a);
        const releaseB = registerAccountPanel("claude_code", "row", b);
        expect([accountPanelLead("claude_code", "row", a), accountPanelLead("claude_code", "row", b)]).toEqual([true, false]);
        releaseA();
        expect(accountPanelLead("claude_code", "row", b)).toBe(true);
        releaseB();
        expect(accountPanelShown("claude_code", "row")).toBe(false);
    });
});
