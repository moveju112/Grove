import { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EchoPredictor } from "./prediction";

/// 실제 xterm buffer로 검사한다. 입력은 바로 보내고 서버 출력은 시험이 정한 순서로 도착한다.
function open(scrollback = 100) {
    const term = new Terminal({ cols: 40, rows: 5, scrollback });
    const echo = new EchoPredictor(term, () => {});
    const receive = (data: string, delay = 200) => {
        vi.advanceTimersByTime(delay);
        return new Promise<void>((resolve) => { term.write(data, () => { echo.parsed(); resolve(); }); vi.advanceTimersByTime(0); });
    };
    const type = (text: string) => { for (const char of text) echo.sent(char); };
    const shown = () => echo.view()?.cells.map((cell) => cell.text).join("") ?? null;
    return { term, echo, receive, type, shown };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("입력 글자 미리 표시", () => {
    it("첫 에코를 확인한 뒤 남은 글자를 바로 보이고 도착한 만큼 거둔다", async () => {
        const { echo, receive, type, shown } = open();
        await receive("$ ");
        type("git");
        expect(shown()).toBeNull();
        await receive("g");
        expect(shown()).toBe("it");
        expect(echo.view()).toMatchObject({ row: 0, from: 3, cursor: 5, shift: 2 });
        type(" s");
        expect(shown()).toBe("it s");
        await receive("it");
        expect(shown()).toBe(" s");
        await receive(" s");
        expect(shown()).toBeNull();
    });

    it("프롬프트와 첫 글자가 한 번에 와도 다음 글자부터 이어 간다", async () => {
        const { receive, type, shown } = open();
        await receive("$ x");
        type("\r");
        type("cd a");
        await receive("\r\n$ c");
        await receive("d");
        expect(shown()).toBe(" a");
    });

    it("한글은 두 칸으로 놓고 Backspace도 두 칸을 지운다", async () => {
        const { echo, receive, type, shown } = open();
        await receive("$ ");
        type("가나다");
        await receive("가");
        expect(shown()).toBe("나다");
        expect(echo.view()).toMatchObject({ from: 4, cursor: 8 });
        await receive("나다");
        type("\x7f");
        expect(echo.view()).toMatchObject({ from: 6, cursor: 6, to: 9 });
        await receive("\b\b\x1b[K");
        expect(echo.view()).toBeNull();
        type("라");
        expect(shown()).toBe("라");
    });

    it("프롬프트는 지우지 않는다", async () => {
        const { echo, receive, type } = open();
        await receive("$ ");
        type("a");
        await receive("a");
        type("\x7f");
        expect(echo.view()).toMatchObject({ from: 2, cursor: 2 });
        type("\x7f");
        expect(echo.view()).toBeNull();
    });

    it("에코가 꺼진 비밀번호는 보이지 않는다", async () => {
        const { receive, type, shown } = open();
        await receive("$ ");
        type("sudo ls");
        await receive("sudo ls");
        type("\r");
        // 프롬프트보다 먼저 친 글자와 그 뒤의 글자 모두 에코가 없다.
        type("s3");
        await receive("\r\nPassword: ");
        for (const char of "cret s*p") { type(char); expect(shown()).toBeNull(); }
        vi.advanceTimersByTime(5000);
        type("s");
        expect(shown()).toBeNull();
    });

    it("가림 문자로 답하는 비밀번호는 입력에 같은 문자가 있어도 보이지 않는다", async () => {
        const { receive, type, shown } = open();
        await receive("Password: ");
        type("*a*b");
        for (let i = 0; i < 4; i++) { await receive("*"); expect(shown()).toBeNull(); }
    });

    it("이전 줄의 늦은 에코로 다음 줄을 확인하지 않는다", async () => {
        const { receive, type, shown } = open();
        await receive("$ ");
        type("ls");
        await receive("l");
        type("\r");
        type("s3cret");
        await receive("s");
        expect(shown()).toBeNull();
    });

    it("scrollback이 가득 차 줄 번호가 그대로여도 새 줄에서 다시 확인한다", async () => {
        const { receive, type, shown } = open(0);
        await receive("\r\n".repeat(10) + "$ ");
        type("\r");
        await receive("\r\n$ ");
        type("ab");
        expect(shown()).toBeNull();
        await receive("a");
        expect(shown()).toBe("b");
    });

    it("예상과 다른 출력이 오면 남은 예측을 버린다", async () => {
        const { receive, type, shown } = open();
        await receive("$ ");
        type("abc");
        await receive("a");
        expect(shown()).toBe("bc");
        await receive("XY");
        expect(shown()).toBeNull();
    });

    it("에코가 끊기면 예측을 거둔다", async () => {
        const { receive, type, shown } = open();
        await receive("$ ");
        type("ab");
        await receive("a");
        type("c");
        expect(shown()).toBe("bc");
        vi.advanceTimersByTime(3000);
        expect(shown()).toBeNull();
    });

    it("빠르던 연결이 느려져도 첫 에코를 기다려 다시 예측한다", async () => {
        const { receive, type, shown } = open();
        await receive("$ ");
        type("ls");
        await receive("l", 5);
        await receive("s", 5);
        type("\r");
        await receive("\r\n$ ", 5);
        type("cd");
        await receive("cd", 1200);
        type("ab");
        expect(shown()).toBe("ab");
        // 보이는 예측은 측정한 왕복 시간에 맞춰 거둔다.
        vi.advanceTimersByTime(3000);
        expect(shown()).toBeNull();
    });

    it("방향키·붙여넣기·줄 중간·줄 끝·전체 화면에서는 예측하지 않는다", async () => {
        const { echo, receive, type, shown } = open();
        await receive("$ ");
        type("ab");
        await receive("a");
        echo.sent("\x1b[D");
        expect(shown()).toBeNull();
        await receive("b\b");
        type("xy");
        await receive("xb\b");
        expect(shown()).toBeNull();
        echo.sent("\x1b[200~paste\x1b[201~");
        expect(shown()).toBeNull();
        await receive("\r\n" + " ".repeat(36));
        type("abcdef");
        await receive("a");
        expect(shown()).toBeNull();
        await receive("\x1b[?1049h\x1b[H");
        type("ij");
        await receive("i");
        expect(shown()).toBeNull();
    });

    it("왕복이 빠른 연결에서는 그리지 않는다", async () => {
        const { receive, type, shown } = open();
        await receive("$ ");
        type("abc");
        await receive("a", 5);
        expect(shown()).toBeNull();
    });
});
