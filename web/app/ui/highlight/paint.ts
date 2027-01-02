import { type Token, TOKEN_TYPES } from "./tokenize";

/** 글자를 쪼개지 않고 칠할 수 있는지. Safari는 가상 강조가 스크롤 중 사라져 요소로 칠한다. */
export const paintsRanges = typeof CSS !== "undefined" && "highlights" in CSS && !(/AppleWebKit/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent));

/** 줄마다 글자 마디가 하나인 코드에 강조 범위를 건다. 색은 global.css의 `::highlight(syntax-…)`가 정한다. */
export function paintRanges(code: HTMLElement, lines: Token[][]): () => void {
    const added: [Highlight, Range][] = [];
    const nodes = code.querySelectorAll("[data-line]");
    lines.forEach((tokens, index) => {
        const text = nodes[index]?.firstChild;
        if (!(text instanceof Text)) return;
        for (const { type, start, end } of tokens) {
            if (start >= text.length) break;
            const range = new Range();
            range.setStart(text, start);
            range.setEnd(text, Math.min(end, text.length));
            const highlight = highlightOf(type);
            highlight.add(range);
            added.push([highlight, range]);
        }
    });
    return () => { for (const [highlight, range] of added) highlight.delete(range); };
}

function highlightOf(type: typeof TOKEN_TYPES[number]): Highlight {
    const name = `syntax-${type}`, known = CSS.highlights.get(name);
    if (known) return known;
    const highlight = new Highlight();
    CSS.highlights.set(name, highlight);
    return highlight;
}
