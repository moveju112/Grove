import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { UpdateSettingsPanel } from "./UpdateSettings";
import type { ServerUpdateStatus } from "../../api/updateSettings";
import { busyText, currentCheck, needsCheck, updateResultUnknown } from "./updateState";

describe("서버 업데이트 설정 표시", () => {
    it.each([
        ["enabled", "항상 켜짐"], ["external", "지원하지 않아요"], ["not_enabled", "수동 업데이트"],
    ] as const)("%s 설치 상태를 표시하고 끌 수 없다", (application, label) => {
        const html = renderToStaticMarkup(createElement(UpdateSettingsPanel, { application }));
        expect(html).toContain(label);
        expect(html).not.toMatch(/OFF|combobox|button/);
    });
    it("응답 유실·timeout·서버 오류는 같은 키로 확인하고 권한·revision 거부는 새로 편집할 수 있다", () => {
        for (const error of [
            new TypeError("network"), new ApiError(0, "network_error", "lost"),
            new ApiError(0, "request_timeout", "timeout"), new ApiError(503, "busy", "busy"),
            new ApiError(409, "result_unknown", "unknown"),
            new ApiError(409, "other", "unknown", true, { result_unknown: true }),
        ]) expect(updateResultUnknown(error)).toBe(true);
        for (const error of [
            new ApiError(403, "forbidden", "owner only"),
            new ApiError(409, "revision_conflict", "conflict"),
        ]) expect(updateResultUnknown(error)).toBe(false);
    });
});

describe("저장된 데몬 확인 결과", () => {
    const now = Date.parse("2027-01-02T07:00:00Z");
    const status = (version: string, release: { current: string; available: string } | null, checked = "2027-01-02T06:55:00Z") => ({
        server: { version }, settings: { revision: 1 },
        last_check: { status: release ? "available" : "failed", settings_revision: 1, checked_at: checked, ...(release && { release }) },
    }) as unknown as ServerUpdateStatus;
    const found = { current: "0.1.69", available: "0.1.70" };
    it("확인한 뒤 데몬 버전이 바뀌면 옛 결과를 보이지 않고 다시 확인한다", () => {
        const stale = status("0.1.76", found);
        expect(currentCheck(stale, stale.last_check)).toBeNull();
        expect(needsCheck(stale, now)).toBe(true);
    });
    it("같은 버전의 최근 결과는 다시 쓰고 오래되면 다시 확인한다", () => {
        const fresh = status("0.1.69", found);
        expect(currentCheck(fresh, fresh.last_check)).toBe(fresh.last_check);
        expect(needsCheck(fresh, now)).toBe(false);
        expect(needsCheck(status("0.1.69", found, "2027-01-02T06:00:00Z"), now)).toBe(true);
        expect(needsCheck(status("0.1.69", null), now)).toBe(false);
    });
    it("업데이트를 미루게 하는 일만 묶어 알린다", () => {
        expect(busyText({ active_turns: 1, awaiting_approval: 1, running_tasks: 0, running_terminals: 2 })).toBe("대화 2개 · 터미널 2개");
        expect(busyText({ active_turns: 0 })).toBe("");
    });
});
