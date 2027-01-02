import { describe, expect, it } from "vitest";
import { historyStep } from "./screenHistory";
import type { Tab } from "./layout";

const tab = (id: string, resource?: string, project = "p"): Tab => ({ id, kind: resource ? "session" : "project", project_id: project, resource_id: resource, title: "" });
const at = (t: Tab) => ({ target: t, tabId: t.id });

describe("뒤로 가기로 돌아갈 화면", () => {
    it("다른 대화나 프로젝트로 옮길 때만 쌓는다", () => {
        const a = tab("1", "a"), b = tab("2", "b");
        expect(historyStep(null, a, [a])).toBe("replace");
        expect(historyStep(at(a), a, [a])).toBe("none");
        expect(historyStep(at(a), b, [a, b])).toBe("push");
        expect(historyStep(at(a), tab("9", "x", "q"), [tab("9", "x", "q")])).toBe("push");
    });
    it("새 대화의 첫 전송과 보던 탭을 닫은 것은 지금 항목을 고친다", () => {
        const fresh = tab("1"), sent = tab("1", "a"), b = tab("2", "b");
        expect(historyStep(at(fresh), sent, [sent])).toBe("replace");
        expect(historyStep(at(sent), b, [b])).toBe("replace");
    });
});
