export type DiffLine = { kind: "added" | "removed" | "header" | "context"; sign: string; text: string };

/** diff의 각 줄을 표시와 본문으로 나눈다. 본문은 문법 강조에 그대로 넘긴다. */
export function diffLines(lines: string[]): DiffLine[] {
    return lines.map((line, index) => {
        // 삭제한 줄이 `-- `로 시작할 수 있어 파일 머리글은 세 줄의 모양으로 확인한다.
        const opensFile = (at: number) => !!lines[at]?.startsWith("--- ") && !!lines[at + 1]?.startsWith("+++ ") && !!lines[at + 2]?.startsWith("@@");
        if (line.startsWith("@@") || opensFile(index) || opensFile(index - 1)) return { kind: "header", sign: "", text: line };
        if (line.startsWith("+")) return { kind: "added", sign: "+", text: line.slice(1) };
        if (line.startsWith("-")) return { kind: "removed", sign: "-", text: line.slice(1) };
        return line.startsWith(" ") ? { kind: "context", sign: " ", text: line.slice(1) } : { kind: "context", sign: "", text: line };
    });
}
