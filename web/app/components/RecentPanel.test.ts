import { describe, expect, it } from "vitest";
import type { RecentItem } from "../api/generated";
import { railSessions, recentState } from "./RecentPanel";

const item = (id: string, extra: Partial<RecentItem> = {}): RecentItem => ({
    id, kind: "session", project_id: "p", project_name: "프로젝트", resource_id: `s-${id}`, title: id,
    last_access_at: "2026-01-01T00:00:00Z", pinned: false, hidden: false, view_state: null, revision: 1, status: "active", unread: false,
    completed_turn_id: null, completion_unread: false, last_user_message_at: null, last_activity_at: "2026-01-01T00:00:00Z", ...extra,
});

describe("최근 대화의 상태 표시", () => {
    it("실행 중, 답변 대기, 미확인 완료 순으로 하나만 고르고 나머지는 상태 없이 둔다", () => {
        expect(recentState(item("a", { status: "running", completion_unread: true }))).toBe("running");
        expect(recentState(item("b", { status: "awaiting_input", completion_unread: true }))).toBe("question");
        expect(recentState(item("c", { status: "completed", completion_unread: true }))).toBe("completed");
        expect(recentState(item("d", { status: "failed" }))).toBeUndefined();
        expect(recentState(item("e"))).toBeUndefined();
    });

    it("접은 사이드바는 목록 아래로 밀린 진행 중 대화를 빼지 않고, 고른 대화를 목록 순서대로 둔다", () => {
        const ids = (items: RecentItem[]) => items.map((it) => it.id);
        const idle = ["1", "2", "3", "4", "5", "6", "7"].map((id) => item(id));
        const items = [...idle, item("8", { status: "running" }), item("9", { completion_unread: true }), item("10")];
        expect(ids(railSessions(items))).toEqual(["1", "2", "3", "4", "8", "9"]);
        // 자리가 남으면 최근 순서로 채우고, 상태 있는 대화가 더 많으면 최근 것부터 자리만큼만 둔다.
        expect(ids(railSessions(items.slice(0, 4)))).toEqual(["1", "2", "3", "4"]);
        expect(ids(railSessions(idle))).toEqual(["1", "2", "3", "4", "5", "6"]);
        const busy = ["a", "b", "c", "d", "e", "f", "g"].map((id) => item(id, { status: "running" }));
        expect(ids(railSessions([item("x"), ...busy]))).toEqual(["a", "b", "c", "d", "e", "f"]);
        expect(ids(railSessions(items, 2))).toEqual(["8", "9"]);
    });
});
