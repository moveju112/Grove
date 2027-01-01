import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";
import { appendQuote, quoteBlock } from "./quote";

describe("선택한 글 인용", () => {
    it("여러 문단을 한 인용 블록으로 만든다", () => {
        expect(quoteBlock("  첫 줄\r\n\r\n둘째 줄  ")).toBe("> 첫 줄\n>\n> 둘째 줄");
        const blocks = parseMarkdown(quoteBlock("첫 줄\n\n둘째 줄"));
        expect(blocks).toHaveLength(1);
        expect(blocks[0]!.t).toBe("quote");
    });

    it("쓰던 글 뒤에 붙이고 이어 쓸 빈 줄을 둔다", () => {
        expect(appendQuote("", "답변 일부")).toBe("> 답변 일부\n\n");
        expect(appendQuote("먼저 쓴 글\n", "답변 일부")).toBe("먼저 쓴 글\n\n> 답변 일부\n\n");
    });

    it("빈 선택은 초안을 바꾸지 않는다", () => {
        expect(appendQuote("초안", "  \n ")).toBe("초안");
    });
});
