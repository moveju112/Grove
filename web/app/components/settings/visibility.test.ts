import { describe, expect, it } from "vitest";
import type { SettingItem } from "../ScopedSettings";
import { delegationMode } from "./delegation";
import { settingShown } from "./visibility";

const item = (key: string, effective: unknown, server?: unknown): SettingItem => ({ key, default: null, effective, source: "default",
    layers: server === undefined ? {} : { server: { scope_id: "-", value: server, revision: 1 } } });

describe("기본값에서 숨기는 설정", () => {
    it("전체 권한·허용 역할은 제한을 걸어 둔 곳에서만 보인다", () => {
        expect(settingShown("tools.full_access", [item("tools.full_access", true)])).toBe(false);
        expect(settingShown("tools.full_access", [item("tools.full_access", false)])).toBe(true);
        expect(settingShown("tools.full_access", [item("tools.full_access", true, false)])).toBe(true);
        expect(settingShown("agents.allowed_roles", [item("agents.allowed_roles", "*")])).toBe(false);
        expect(settingShown("agents.allowed_roles", [item("agents.allowed_roles", "")])).toBe(true);
    });
    it("승인 없이 실행할 도구는 ask 모드이거나 위임 승인이 남아 있을 때만 보인다", () => {
        const shown = (mode: string, allow: string) => settingShown("tools.allow", [item("tools.mode", mode), item("tools.allow", allow)]);
        expect(shown("bypass", "")).toBe(false);
        expect(shown("bypass", "web_fetch")).toBe(false);
        expect(shown("bypass", "web_fetch, agent")).toBe(true);
        expect(shown("ask", "")).toBe(true);
    });
    it("읽기 전에는 조건부 항목만 숨기고 나머지는 그대로 둔다", () => {
        expect(settingShown("tools.allow", undefined)).toBe(false);
        expect(settingShown("agents.delegation", undefined)).toBe(false);
        expect(settingShown("tools.deny", undefined)).toBe(true);
    });
});

describe("에이전트 위임", () => {
    it("두 저장값을 끔·물어보고·자동으로 읽는다", () => {
        expect(delegationMode("solo", "ask")).toBe("off");
        expect(delegationMode("solo", "auto")).toBe("off");
        expect(delegationMode("delegated", "off")).toBe("off");
        expect(delegationMode("delegated", "ask")).toBe("ask");
        expect(delegationMode("delegated", "auto")).toBe("auto");
        expect(delegationMode("future", "ask")).toBe("off");
    });
});
