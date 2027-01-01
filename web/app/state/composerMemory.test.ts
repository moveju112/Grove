import { describe, expect, it } from "vitest";
import { ComposerMemory, hasUnsentInput, trackComposerMemory } from "./composerMemory";

describe("열린 탭의 입력 메모리", () => {
    it("재배치 후 같은 탭의 입력과 첨부를 같은 상태로 구독한다", () => {
        const memory = new ComposerMemory();
        const text = memory.cell("session:a", "tab-a", "text", () => "");
        text.set("합친 뒤에도 남을 입력");
        const files = memory.cell("session:a", "tab-a", "files", () => [] as string[]);
        files.set(["attachment-a"]);
        memory.retain(new Set(["tab-a", "tab-b"]));
        const remounted = memory.cell("session:a", "tab-a", "text", () => "");
        expect(remounted).toBe(text);
        expect(remounted.read()).toBe("합친 뒤에도 남을 입력");
        expect(memory.cell("session:a", "tab-a", "files", () => []).read()).toEqual(["attachment-a"]);
        let notifications = 0;
        const unsubscribe = remounted.subscribe(() => { notifications++; });
        text.set((value) => value + " 계속");
        expect(remounted.read()).toBe("합친 뒤에도 남을 입력 계속");
        expect(notifications).toBe(1);
        unsubscribe();
        text.set("");
        expect(notifications).toBe(1);
    });

    it("같은 세션의 다른 탭·다른 자원·다른 배치와 입력을 섞지 않는다", () => {
        const memory = new ComposerMemory();
        memory.cell("session:a", "tab-a", "text", () => "").set("A");
        expect(memory.cell("session:a", "tab-b", "text", () => "").read()).toBe("");
        expect(memory.cell("project:a", "tab-a", "text", () => "").read()).toBe("");
        expect(new ComposerMemory().cell("session:a", "tab-a", "text", () => "").read()).toBe("");
    });

    it("닫힌 탭은 버리고 늦게 완료된 작업도 입력을 되살리지 않는다", () => {
        const memory = new ComposerMemory();
        const closed = memory.cell("session:a", "tab-a", "text", () => "");
        closed.set("닫힌 입력");
        memory.retain(new Set());
        const reopened = memory.cell("session:a", "tab-a", "text", () => "");
        closed.set("늦은 응답");
        expect(reopened.read()).toBe("");
        reopened.set("새 입력");
        expect(reopened.read()).toBe("새 입력");
    });

    it("글·첨부·끝나지 않은 전송이 없는 탭만 빈 입력으로 본다", () => {
        const memory = new ComposerMemory();
        const text = memory.cell("project:a", "tab-a", "text", () => "");
        const files = memory.cell("project:a", "tab-a", "attachments", () => [] as string[]);
        const busy = memory.cell("project:a", "tab-a", "busy", () => false);
        memory.cell("project:a", "tab-b", "text", () => "다른 탭의 글");
        expect(memory.pristine("tab-a")).toBe(true);
        expect(memory.pristine("tab-b")).toBe(false);
        expect(memory.pristine("열지 않은 탭")).toBe(true);
        text.set(" \n");
        expect(memory.pristine("tab-a")).toBe(true);
        text.set("쓰던 글");
        expect(memory.pristine("tab-a")).toBe(false);
        text.set("");
        files.set(["attachment-a"]);
        expect(memory.pristine("tab-a")).toBe(false);
        files.set([]);
        // 보내는 동안 입력창은 비지만 만들어질 대화가 이 탭을 이어받는다.
        busy.set(true);
        expect(memory.pristine("tab-a")).toBe(false);
    });

    it("화면이 쓰는 입력에 미전송 글이나 첨부가 있을 때만 다시 로드로 잃을 입력으로 본다", () => {
        const memory = new ComposerMemory();
        const text = memory.cell("session:a", "tab-a", "text", () => "");
        const files = memory.cell("session:a", "tab-b", "attachments", () => [] as string[]);
        memory.cell("session:a", "tab-a", "message", () => "안내 문구");
        const release = trackComposerMemory(memory);
        expect(hasUnsentInput()).toBe(false);
        text.set("  \n");
        expect(hasUnsentInput()).toBe(false);
        text.set("쓰던 글");
        expect(hasUnsentInput()).toBe(true);
        text.set("");
        files.set(["attachment-a"]);
        expect(hasUnsentInput()).toBe(true);
        release();
        expect(hasUnsentInput()).toBe(false);
    });
});
