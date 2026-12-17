import { describe, expect, it } from "vitest";
import { liveDetail, splitResponse } from "./AssistantResponse";

describe("진행 설명의 응답 경계", () => {
    it("여러 문단을 한 설명으로 유지하고 최종 답변은 번호에서 제외한다", () => {
        const parts = ["첫 설명\n\n같은 설명의 두 번째 문단", "두 번째 설명", "세 번째 설명", "네 번째 설명", "최종 답변"];
        expect(splitResponse({ text: parts.join("\n\n"), response_parts: parts })).toEqual({
            progress: parts.slice(0, 4), answer: "최종 답변",
        });
    });
    it("도구 호출 중인 개별 설명도 합치지 않는다", () => {
        expect(splitResponse({ text: "첫 설명\n\n두 번째 설명", response_parts: ["첫 설명", "두 번째 설명"], tool_calls: [{}] })).toEqual({
            progress: ["첫 설명", "두 번째 설명"], answer: "",
        });
    });
    it("작업을 기다리는 동안의 설명도 모두 유지한다", () => {
        expect(splitResponse({ text: "첫 설명\n\n두 번째 설명", response_parts: ["첫 설명", "두 번째 설명"], pending_work: {} })).toEqual({
            progress: ["첫 설명", "두 번째 설명"], answer: "",
        });
    });
    it("빈 응답은 번호를 만들지 않고 같은 문구의 별도 응답은 합치지 않는다", () => {
        expect(splitResponse({ response_parts: ["반복 확인", "", " \n", "반복 확인", "답변"] })).toEqual({
            progress: ["반복 확인", "반복 확인"], answer: "답변",
        });
    });
    it("경계가 없는 예전 설명은 문단을 임의로 나누지 않는다", () => {
        const text = "첫 문단\n\n두 번째 문단";
        expect(splitResponse({ text, tool_calls: [{}] })).toEqual({ progress: [text], answer: "" });
    });
    it("설명이 없는 일반 답변은 그대로 유지한다", () => {
        expect(splitResponse({ text: "일반 답변" })).toEqual({ progress: [], answer: "일반 답변" });
        expect(splitResponse({ response_parts: ["단일 답변"] })).toEqual({ progress: [], answer: "단일 답변" });
        expect(splitResponse({})).toEqual({ progress: [], answer: "" });
    });
});

describe("실행 중 상태", () => {
    const bash = { kind: "tool", name: "Bash", status: "running" };
    const content = {
        text: "이전 진행 설명",
        cli_activity: [bash],
        cli_work: [{ kind: "tool" as const, index: 0 }],
    };
    it("이전 문구보다 최신 도구·생각·응답을 우선한다", () => {
        expect(liveDetail(content, 0)).toBe("명령 실행 중…");
        expect(liveDetail({ ...content, cli_work: [{ kind: "thinking", done: false }] }, 0)).toBe("생각 중…");
        expect(liveDetail({ ...content, cli_work: [{ kind: "text", text: "답변" }] }, 0)).toBe("응답 중…");
        expect(liveDetail({ reasoning_chars: 1 }, 0)).toBe("생각 중…");
        expect(liveDetail({}, 0)).toBe("작업 중…");
        expect(liveDetail({ ...content, cli_activity: [{ ...bash, status: "completed" }] }, 0)).toBe("작업 중…");
    });
    it("뒤에서 시작한 명령이 끝나도 남은 작업과 경과 시간을 표시한다", () => {
        const progress = { at: new Date(0).toISOString(), command: null };
        const running = { kind: "single" as const, index: 0, started_at: progress.at };
        const parallel = { ...content, cli_activity: [{ ...bash, program: "cargo" }, bash], cli_work: [{ kind: "tool" as const, index: 1 }] };
        expect(liveDetail({ ...parallel, live_progress: { ...progress, running: { kind: "multiple", count: 2, commands: 2 } } }, 0)).toBe("명령 2개 실행 중");
        const remaining = { ...parallel, cli_activity: [{ ...bash, program: "cargo" }, { ...bash, status: "completed" }] };
        expect(liveDetail({ ...remaining, live_progress: { ...progress, running } }, 224)).toBe("cargo 실행 중 · 3분 44초");
    });
    it("CLI가 알려 주지 않은 도구 실행도 경과 시간으로 표시한다", () => {
        const at = new Date(0).toISOString();
        const done = { ...content, cli_activity: [{ ...bash, status: "failed" }] };
        const waiting = { ...done, live_progress: { at, command: { kind: "retry" as const, attempts: 2 }, running: { kind: "unreported" as const, started_at: at } } };
        expect(liveDetail(waiting, 0)).toBe("도구 실행 중…");
        expect(liveDetail(waiting, 262)).toBe("도구 실행 중 · 4분 22초");
    });
    it("서버가 확인한 시도만 세고 1분부터 마지막 활동을 표시한다", () => {
        const at = new Date(0).toISOString();
        const probe = { ...content, live_progress: { at, running: { kind: "single" as const, index: 0, started_at: at }, command: { kind: "ssh_port" as const, attempts: 31 } } };
        expect(liveDetail(probe, 1)).toBe("SSH 포트 재확인 중 · 31회 · 1초");
        expect(liveDetail({ ...probe, live_progress: { ...probe.live_progress, command: { kind: "retry", attempts: 2 } } }, 2)).toBe("명령 재시도 중 · 2회 · 2초");
        const failed = { ...probe, live_progress: { ...probe.live_progress, running: null }, cli_activity: [{ ...bash, status: "failed" }] };
        expect(liveDetail(failed, 60)).toBe("마지막 활동 1분 전");
        expect(liveDetail(failed, 0)).toBe("SSH 포트 확인 실패 · 31회");
    });
});
