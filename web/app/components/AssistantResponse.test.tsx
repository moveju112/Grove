import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantResponse, type ResponseContent } from "./AssistantResponse";

const render = (text: string, live = true) =>
    renderToStaticMarkup(<AssistantResponse content={{ text }} live={live} />);

describe("스트리밍 답변 Markdown", () => {
    it("시각이 기록돼도 진행 중에는 제목과 설명만 표시한다", () => {
        const html = renderToStaticMarkup(<AssistantResponse live content={{
            response_parts: ["첫 설명", "두 번째 설명", "기록 없는 설명", "답변"],
            response_part_times: ["2026-01-12T01:23:45Z", "2026-01-12T01:24:56Z", null, "2026-01-12T01:25:57Z"],
        }} />);
        expect(html).toMatch(/>진행 설명<\/span>/);
        expect(html).not.toContain("<time");
        expect(html).toContain("기록 없는 설명");
    });

    it("진행 시각 기록이 없으면 제목만 표시한다", () => {
        const html = renderToStaticMarkup(<AssistantResponse live content={{ response_parts: ["설명", "답변"] }} />);
        expect(html).toContain("진행 설명");
        expect(html).not.toContain("· 최근");
        expect(html).not.toContain("<time");
    });

    it("진행 설명을 가려도 답변은 스트리밍한다", () => {
        const html = renderToStaticMarkup(<AssistantResponse live showProgress={false}
            content={{ response_parts: ["파일을 확인할게.", "확인했어."] }} />);
        expect(html).toContain("확인했어.");
        expect(html).not.toContain("진행 설명");
        expect(html).not.toContain("파일을 확인할게.");
    });

    it("상세 설정에서만 활동을 보여주고 종료한 작업의 미확인 상태를 구분한다", () => {
        const activity = { kind: "command", name: "shell", action: "read", status: "in_progress", paths: ["src/lib.rs"] };
        const content = { cli_activity: [activity], cli_activity_omitted: 1 };
        const renderActivity = (showCliActivity: boolean, live: boolean) => renderToStaticMarkup(
            <AssistantResponse content={content} showCliActivity={showCliActivity} live={live} progressOpen />,
        );
        expect(renderActivity(false, true)).not.toContain("CLI 작업");
        expect(renderActivity(true, true)).toContain("진행 중");
        const completed = renderActivity(true, false);
        expect(completed).toContain("파일 읽기");
        expect(completed).toContain("src/lib.rs");
        expect(completed).toContain("결과 미확인");
        expect(completed).toContain("이전 작업 1건");
    });

    it("상세 모드의 새 기록이 기존 진행 표시 옵션을 바꾸지 않는다", () => {
        const legacy: ResponseContent = { response_parts: ["먼저 읽을게.", "파일을 바꿀게.", "끝났어."] };
        const content: ResponseContent = {
            ...legacy,
            cli_activity: [
                { kind: "tool", name: "Read", status: "completed", paths: ["src/lib.rs"] },
                { kind: "tool", name: "Edit", status: "completed", paths: ["src/lib.rs"], edits: [{
                    path: "src/lib.rs", added: 1, removed: 0, truncated: false,
                    lines: [{ number: 12, text: "+const EDIT_PREVIEW: bool = true;" }],
                }] },
            ],
            cli_work: [
                { kind: "response_part", index: 0, phase: "commentary" },
                { kind: "tool", index: 0 },
                { kind: "thinking", done: true },
                { kind: "text", text: "파일을 바꿀게.", phase: "commentary" },
                { kind: "tool", index: 1 },
                { kind: "response_part", index: 2, phase: "final_answer" },
            ],
            cli_file_changes: [{ id: "fixture-change", path: "src/lib.rs", op: "modified" }],
        };
        const view = (value: ResponseContent, showProgress: boolean, progressOpen: boolean, live: boolean) =>
            renderToStaticMarkup(<AssistantResponse content={value} showProgress={showProgress} progressOpen={progressOpen} live={live} />);
        for (const [showProgress, progressOpen] of [[true, true], [true, false], [false, false]] as const) {
            for (const live of [false, true]) {
                expect(view(content, showProgress, progressOpen, live)).toBe(view(legacy, showProgress, progressOpen, live));
            }
        }
        const detailed = renderToStaticMarkup(<AssistantResponse content={content} showCliActivity progressOpen />);
        expect(detailed.indexOf("먼저 읽을게.")).toBeLessThan(detailed.indexOf("파일 읽기"));
        expect(detailed.indexOf("파일 읽기")).toBeLessThan(detailed.indexOf("생각함"));
        expect(detailed.indexOf("생각함")).toBeLessThan(detailed.indexOf("파일을 바꿀게."));
        expect(detailed).toContain("턴 종료 시 파일 변경");
        expect(detailed).toContain("const EDIT_PREVIEW");
        expect(detailed).toContain("끝났어.");
    });

    it("완료 전에도 제목·굵게·표·닫히지 않은 코드 블록을 렌더링한다", () => {
        const html = render("# 제목\n\n**강조**\n\n| 항목 | 값 |\n|---|---|\n| 상태 | 수신 중 |\n\n```ts\nconst value = 1;");
        expect(html).toContain("응답 중");
        expect(html).toMatch(/<h3\b[^>]*>제목<\/h3>/);
        expect(html).toContain("<strong>강조</strong>");
        expect(html).toContain("<table");
        expect(html).toContain("수신 중");
        expect(html.replace(/<[^>]+>/g, "")).toContain("const value = 1;");
        expect(html).toContain("복사");
    });

    it("누적 답변의 문법이 완성되면 서식을 반영하고 이후 내용도 유지한다", () => {
        const partial = render("앞부분 **강");
        expect(partial).toContain("앞부분 **강");
        expect(partial).not.toContain("<strong>");

        const formatted = render("앞부분 **강조**");
        expect(formatted).toContain("<strong>강조</strong>");

        const extended = render("앞부분 **강조** 뒷부분");
        expect(extended).toContain("<strong>강조</strong> 뒷부분");
        expect(extended).toContain("응답 중");
    });

    it("스트리밍과 완료 답변에 같은 서식과 HTML 안전 처리를 적용한다", () => {
        const text = "**답변** <script>alert(1)</script> [위험](javascript:alert(1))";
        const live = render(text);
        const completed = render(text, false);
        expect(live.replace("partial-answer", "msg-answer").replace("응답 중", "답변")).toBe(completed);
        expect(live).toContain("<strong>답변</strong>");
        expect(live).toContain("&lt;script&gt;");
        expect(live).not.toContain("<script");
        expect(live).not.toContain('href="javascript:');
    });
});
