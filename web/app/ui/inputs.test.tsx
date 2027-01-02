import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FileInput, TextArea, TextInput } from "../design/Fields";
import { diffLines } from "./highlight/diff";
import { tokenizeLines } from "./highlight/tokenize";
import { Switch } from "./Switch";
import { Tab, TabList } from "./Tabs";

describe("입력 부품의 native 계약", () => {
    it("이름·필수·길이·비활성화를 실제 입력 요소에 전달한다", () => {
        const input = html(<TextInput label="이름" value="" isRequired isDisabled maxLength={10} type="number" min={1} />).match(/<input[^>]*>/)![0];
        for (const part of ['type="number"', 'aria-label="이름"', 'required=""', 'disabled=""', 'maxLength="10"', 'min="1"']) expect(input).toContain(part);
        expect(html(<TextArea label="본문" value="글" isReadOnly />)).toMatch(/<label for="([^"]+)".*<textarea[^>]*id="\1"[^>]*readOnly=""/);
        expect(html(<FileInput label="사진" isDisabled onChange={vi.fn()} />).match(/disabled=""/g)).toHaveLength(2);
    });
    it("막힌 이유가 있는 스위치는 초점을 받아 이유를 읽어 준다", () => {
        const input = (reason?: string) => html(<Switch label="기능" value isDisabled disabledMessage={reason} onChange={vi.fn()} />).match(/<input[^>]*>/)![0];
        expect(input()).toContain('disabled=""');
        expect(input("연결이 필요해요.")).not.toContain(' disabled=""');
        expect(input("연결이 필요해요.")).toMatch(/aria-describedby="[^"]+"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*aria-describedby="[^"]+"/);
    });
    it("선택한 탭만 탭 순서에 두고 패널과 잇는다", () => {
        const tabs = html(<TabList aria-label="보기" value="b" onChange={vi.fn()}><Tab value="a" label="본문" panelId="p" /><Tab value="b" label="변경점" panelId="p" /></TabList>).match(/<button[^>]*role="tab"[^>]*>/g)!;
        expect(tabs[0]).toMatch(/aria-selected="false"[^>]*tabindex="-1"/i);
        expect(tabs[1]).toMatch(/aria-selected="true" aria-controls="p" tabindex="0"/i);
    });
});

describe("코드 표시", () => {
    it("파일 머리글과 `-- `로 시작하는 삭제 줄을 구분한다", () => {
        const kinds = diffLines(["--- a", "+++ b", "@@ -1 +1 @@", "--- old", "+new", " same"]).map(({ kind }) => kind);
        expect(kinds).toEqual(["header", "header", "header", "removed", "added", "context"]);
    });
    it("줄마다 자리를 매기고 모르는 언어는 칠하지 않는다", () => {
        expect([...tokenizeLines("// 메모\nconst a = 1", "ts")]).toEqual([
            [{ type: "comment", start: 0, end: 5 }],
            [{ type: "keyword", start: 0, end: 5 }, { type: "operator", start: 8, end: 9 }, { type: "number", start: 10, end: 11 }],
        ]);
        expect([...tokenizeLines("text", "없는언어")]).toEqual([]);
    });
});
