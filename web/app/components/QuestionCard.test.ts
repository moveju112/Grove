import { describe, expect, it } from "vitest";
import type { Message, ToolCallRow } from "../api/generated";
import { answeredQuestions } from "./QuestionCard";

const row = (id: string, role: Message["role"], created_at: string, content: unknown = {}) => ({ id, role, created_at, content, turn_id: "t", session_id: "s", seq: 1 }) as Message;
const call = (id: string, decided_at: string, status = "succeeded") => ({ id, name: "ask_user", status, turn_id: "t", created_at: "1", decided_at }) as ToolCallRow;
const ids = (m: Map<string, ToolCallRow[]>) => [...m].map(([key, calls]) => [key, calls.map((c) => c.id)]);
const answers = (...rows: [Message, string, boolean?][]) => new Map(rows.map(([m, at, live]) => [m.id, { latest: { ...m, created_at: at }, live: !!live }]));

describe("답한 질문의 자리", () => {
    const user = row("u", "user", "1");
    it("답한 뒤에 나온 응답 앞에 오래된 순서로 둔다", () => {
        const first = row("a", "assistant", "2"), last = row("b", "assistant", "6");
        // 목록은 최신순으로 온다.
        expect(ids(answeredQuestions([call("q3", "5"), call("q2", "5"), call("x", "5", "cancelled")], [user, first, last], answers([first, "3"], [last, "6"])))).toEqual([["b", ["q2", "q3"]]]);
    });
    it("실행 중인 응답에 합쳐지면 그 앞, 아직 응답이 없으면 대화 끝에 둔다", () => {
        const live = row("a", "assistant", "2");
        expect(ids(answeredQuestions([call("q", "5")], [user, live], answers([live, "2", true]), "t"))).toEqual([["a", ["q"]]]);
        expect(ids(answeredQuestions([call("q", "5")], [user, live], answers([live, "2"]), "t"))).toEqual([["t", ["q"]]]);
    });
    it("답한 뒤 취소하면 종료 줄 앞에 두고, 불러오지 않은 턴은 건너뛴다", () => {
        const end = row("e", "note", "7", { type: "turn_ended" });
        expect(ids(answeredQuestions([call("q", "5")], [user, end], new Map()))).toEqual([["e", ["q"]]]);
        expect(answeredQuestions([call("q", "5")], [user], new Map()).size).toBe(0);
    });
});
