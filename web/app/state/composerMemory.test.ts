import { describe, expect, it, vi } from "vitest";
import { composerDrafts, initialDraft } from "./composerDrafts";
import { ComposerMemory, losesInputOnReload, trackComposerMemory } from "./composerMemory";
import type { PendingSend } from "./sendRecovery";

const attachment = (id: string) => ({ id, project_id: "p", name: id, mime: "image/png", size: 3, stored: true });
function memoryStore(): Storage {
    const items = new Map<string, string>();
    return { get length() { return items.size; }, key: (i) => [...items.keys()][i] ?? null, getItem: (k) => items.get(k) ?? null,
        setItem: (k, v) => { items.set(k, v); }, removeItem: (k) => { items.delete(k); }, clear: () => items.clear() };
}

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

    it("쓰던 글과 올린 첨부를 기기에 남기고 비우면 지운다", () => {
        vi.useFakeTimers();
        const store = memoryStore();
        const open = () => new ComposerMemory(() => composerDrafts(store));
        const memory = open();
        const text = memory.cell("session:a", "tab-a", "text", () => "");
        const files = memory.cell<unknown[]>("session:a", "tab-a", "attachments", () => []);
        text.set("쓰던");
        text.set("쓰던 글");
        expect(store.length).toBe(0);
        vi.advanceTimersByTime(300);
        files.set([{ key: "1", attachment: attachment("a") }, { key: "2", file: { name: "b.png", size: 7 } }]);
        memory.flush();
        expect(open().draft("session:a", "tab-a")).toEqual({ text: "쓰던 글", attachments: [attachment("a")], missing: [{ index: 1, name: "b.png", size: 7 }] });
        expect(open().pristine("tab-a")).toBe(false);
        memory.move("session:a", "session:b", "tab-a");
        expect(open().draft("session:a", "tab-a")).toBeNull();
        expect(open().draft("session:b", "tab-a")?.text).toBe("쓰던 글");
        files.set([]);
        text.set("");
        expect(store.length).toBe(0);
        vi.useRealTimers();
    });

    it("닫은 탭의 사본만 지우고, 로그아웃 뒤에는 쓰지 않는다", () => {
        const store = memoryStore();
        let loggedIn = true;
        const memory = new ComposerMemory(() => loggedIn ? composerDrafts(store) : null);
        for (const tab of ["a", "b"]) memory.cell(`session:${tab}`, `tab-${tab}`, "text", () => "").set(tab);
        memory.flush();
        composerDrafts(store).save("session:c", "다른 화면 폭의 탭", { text: "c", attachments: [] });
        memory.retain(new Set(["tab-a", "tab-b"]));
        memory.retain(new Set(["tab-a"]));
        expect([...Array(store.length)].map((_, i) => store.key(i))).toEqual(["grove.composing.session:a#tab-a", "grove.composing.session:c#다른 화면 폭의 탭"]);
        loggedIn = false;
        memory.cell("session:a", "tab-a", "text", () => "").set("다음 사용자에게 남으면 안 되는 글");
        expect(memory.flush()).toBe(false);
        expect(store.getItem("grove.composing.session:a#tab-a")).toContain('"text":"a"');
    });

    it("저장할 수 없는 입력이 있을 때만 다시 로드로 잃는다고 본다", () => {
        const memory = new ComposerMemory(() => composerDrafts(memoryStore()));
        const release = trackComposerMemory(memory);
        memory.cell("session:a", "tab-a", "text", () => "").set("쓰던 글");
        expect(losesInputOnReload()).toBe(false);
        const files = memory.cell<unknown[]>("session:a", "tab-b", "attachments", () => []);
        files.set([{ key: "1", file: { name: "b.png", size: 7 } }]);
        expect(losesInputOnReload()).toBe(true);
        files.set([{ key: "1", file: { name: "b.png", size: 7 }, attachment: attachment("a") }]);
        expect(losesInputOnReload()).toBe(false);
        release();
        const full = new ComposerMemory(() => composerDrafts({ ...memoryStore(), setItem: () => { throw new Error("quota"); } } as Storage));
        const releaseFull = trackComposerMemory(full);
        full.cell("session:a", "tab-a", "text", () => "").set("저장 못 하는 글");
        expect(losesInputOnReload()).toBe(true);
        releaseFull();
    });
});

describe("입력 사본 복원", () => {
    it("하루가 지난 첨부는 다시 고르게 하고 30일이 지난 사본은 정리한다", () => {
        const store = memoryStore();
        let now = 0;
        const drafts = composerDrafts(store, () => now);
        drafts.save("session:a", "t", { text: "글", attachments: [attachment("a")] });
        now = 24 * 3600_000;
        expect(drafts.load("session:a", "t")).toEqual({ text: "글", attachments: [], missing: [{ index: 0, name: "a", size: 3 }] });
        now = 31 * 24 * 3600_000;
        expect(drafts.load("session:a", "t")).toBeNull();
        drafts.sweep();
        expect(store.length).toBe(0);
    });

    it("올리다 끊긴 전송의 원문을 그 뒤에 쓰던 글이 덮지 않는다", () => {
        const pending = { raw: "보낸 글", attachments: [], missing: [{ index: 0, name: "a", size: 3 }] } as unknown as PendingSend;
        expect(initialDraft(pending, null).text).toBe("보낸 글");
        expect(initialDraft(pending, { text: "다음 글", attachments: [] })).toMatchObject({ text: "보낸 글\n다음 글", missing: pending.missing });
        expect(initialDraft({ ...pending, missing: undefined }, { text: "다음 글", attachments: [] }).text).toBe("다음 글");
    });
});
