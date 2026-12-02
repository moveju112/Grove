import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
const scope = "https://grove.test/grove/";
const payload = { scope, server: "a".repeat(64), tag: "turn:t", projectId: "p", sessionId: "s", vibrate: true };
function worker() {
    const handlers = new Map<string, (event: unknown) => void>();
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const client = { url: `${scope}app`, postMessage: vi.fn(), focus: vi.fn().mockResolvedValue(undefined) };
    const matchAll = vi.fn().mockResolvedValue([client]);
    runInNewContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), {
        URL, Map, Set, Response,
        self: { registration: { scope, showNotification }, clients: { matchAll, openWindow }, addEventListener: (kind: string, handler: (event: unknown) => void) => handlers.set(kind, handler) },
    });
    const dispatch = async (kind: string, event: Record<string, unknown>) => {
        let pending = Promise.resolve();
        handlers.get(kind)!({ ...event, waitUntil: (p: Promise<void>) => { pending = p; } });
        await pending;
    };
    return { showNotification, openWindow, client, matchAll, dispatch };
}
describe("앱 종료 후 Push worker", () => {
    it("완료 알림은 최종 답변과 진동을 표시하고 다른 scope와 잘못된 식별자는 거부한다", async () => {
        const w = worker();
        await w.dispatch("push", { data: { json: () => ({ ...payload, body: "최종 답변" }) } });
        expect(w.showNotification).toHaveBeenCalledWith("작업 완료", expect.objectContaining({ body: "최종 답변", tag: `${payload.server}:turn:t`, vibrate: [180, 80, 180],
            data: { projectId: "p", sessionId: "s", server: payload.server } }));
        await w.dispatch("push", { data: { json: () => ({ ...payload, scope: "https://other.test/" }) } });
        await w.dispatch("push", { data: { json: () => ({ ...payload, sessionId: "../other" }) } });
        expect(w.showNotification).toHaveBeenCalledTimes(1);
        await w.dispatch("push", { data: { json: () => payload } });
        expect(w.showNotification).toHaveBeenLastCalledWith("작업 완료", expect.objectContaining({ body: "대화의 요청 처리가 끝났습니다." }));
    });
    it("알림을 누르면 열린 앱에 대상을 보내거나 닫힌 앱을 scope 안의 주소로 연다", async () => {
        const w = worker();
        const close = vi.fn();
        await w.dispatch("notificationclick", { notification: { data: payload, close } });
        expect(close).toHaveBeenCalledOnce();
        expect(w.client.postMessage).toHaveBeenCalledWith({ type: "open-session", projectId: "p", sessionId: "s", server: payload.server });
        expect(w.client.focus).toHaveBeenCalledOnce();
        w.matchAll.mockResolvedValue([]);
        await w.dispatch("notificationclick", { notification: { data: payload, close } });
        const url = new URL(w.openWindow.mock.calls[0]![0]);
        expect(url.origin + url.pathname).toBe(scope);
        expect(url.searchParams.get("notify_session")).toBe("s");
        expect(url.searchParams.get("notify_server")).toBe(payload.server);
    });
    it("계정 로그인 알림은 계정 이름과 본문을 표시하고 누르면 그 계정의 로그인 창을 연다", async () => {
        const w = worker();
        const account = { scope, server: payload.server, tag: "notification:n", account: "claude_code", expiring: true, body: "2일 안에 로그인이 만료돼요.", vibrate: false };
        await w.dispatch("push", { data: { json: () => account } });
        expect(w.showNotification).toHaveBeenCalledWith("Claude Code 로그인 만료 예정", expect.objectContaining({
            body: "2일 안에 로그인이 만료돼요.", tag: `${payload.server}:notification:n`, data: { account: "claude_code", server: payload.server } }));
        await w.dispatch("push", { data: { json: () => ({ ...account, account: "codex_cli", expiring: false, body: "" }) } });
        expect(w.showNotification).toHaveBeenLastCalledWith("Codex 로그인 필요", expect.objectContaining({ body: "Grove에서 다시 로그인하세요." }));
        // 모르는 계정은 대화 알림 검사로 넘어가 거부된다.
        await w.dispatch("push", { data: { json: () => ({ ...account, account: "../other" }) } });
        expect(w.showNotification).toHaveBeenCalledTimes(2);
        const close = vi.fn();
        await w.dispatch("notificationclick", { notification: { data: { account: "claude_code", server: payload.server }, close } });
        expect(w.client.postMessage).toHaveBeenCalledWith({ type: "open-agent-auth", protocol: "claude_code", server: payload.server });
        w.matchAll.mockResolvedValue([]);
        await w.dispatch("notificationclick", { notification: { data: { account: "codex_cli", server: payload.server }, close } });
        const url = new URL(w.openWindow.mock.calls[0]![0]);
        expect([url.searchParams.get("notify_auth"), url.searchParams.get("notify_server"), url.searchParams.has("notify_session")])
            .toEqual(["codex_cli", payload.server, false]);
    });
    it("폐기된 실제 Push 시험 payload는 표시하거나 앱을 열지 않는다", async () => {
        const w = worker();
        const data = { scope, server: payload.server, test: true, testId: "test-id", tag: "test:test-id", vibrate: true };
        await w.dispatch("push", { data: { json: () => data } });
        expect(w.showNotification).not.toHaveBeenCalled();
        await w.dispatch("notificationclick", { notification: { data, close: vi.fn() } });
        expect(w.client.focus).not.toHaveBeenCalled();
        expect(w.openWindow).not.toHaveBeenCalled();
    });
});
