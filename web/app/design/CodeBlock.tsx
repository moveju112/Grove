import * as stylex from "@stylexjs/stylex";
import { type HTMLAttributes, type ReactNode, memo, useLayoutEffect, useMemo, useRef } from "react";
import { elementProps } from "../ui/element";
import { type DiffLine, diffLines } from "../ui/highlight/diff";
import { paintRanges, paintsRanges } from "../ui/highlight/paint";
import type { Token } from "../ui/highlight/tokenize";
import { useTokens } from "../ui/highlight/useTokens";
import { useScrollFocus } from "../ui/ScrollableArea";

const styles = stylex.create({
    block: {
        position: "relative", isolation: "isolate", display: "flex", flexDirection: "column", width: "100%", margin: 0, overflow: "hidden",
        backgroundColor: "var(--color-syntax-background)", borderWidth: 1, borderStyle: "solid", borderColor: "var(--color-border)", borderRadius: "var(--radius-element)",
    },
    header: {
        display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--spacing-2) var(--spacing-4)",
        position: "sticky", top: 0, zIndex: 1, backgroundColor: "var(--color-syntax-background)",
    },
    title: {
        flexGrow: 1, minWidth: 0, fontFamily: "var(--font-family-code)", fontSize: "var(--text-supporting-size)", lineHeight: "var(--text-supporting-leading)",
        fontWeight: "var(--font-weight-medium)", color: "var(--color-syntax-comment)",
    },
    controls: { display: "flex", alignItems: "center", flexShrink: 0 },
    viewport: { minHeight: 0, overflow: "auto", outlineOffset: { default: null, ":focus-visible": -2 } },
    content: { display: "flex", minWidth: "fit-content" },
    underHeader: { marginBlockStart: "calc(-1 * var(--spacing-2))" },
    code: {
        display: "block", flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: "max-content", margin: 0, padding: "var(--spacing-3) var(--spacing-4)", tabSize: 2,
        fontFamily: "var(--font-family-code)", fontSize: "var(--text-supporting-size)", color: "var(--color-syntax-variable)",
        whiteSpace: "pre", wordBreak: "normal", overflowWrap: "normal",
    },
    wrapped: { minWidth: "auto", whiteSpace: "pre-wrap", wordBreak: "break-all", overflowWrap: "break-word" },
    line: { lineHeight: "var(--text-code-leading)" },
    // 화면 밖의 긴 코드는 그리지 않는다.
    chunk: (height: string) => ({ contentVisibility: "auto", containIntrinsicBlockSize: height }),
    diff: { display: "grid", gridTemplateColumns: "1ch 1fr", columnGap: "var(--spacing-2)", marginInline: "calc(-1 * var(--spacing-4))", paddingInline: "var(--spacing-4)" },
    text: { minWidth: 0 },
    sign: { userSelect: "none", whiteSpace: "pre" },
});
const kinds = stylex.create({
    context: {},
    added: { backgroundColor: "var(--color-syntax-added)" },
    removed: { backgroundColor: "var(--color-syntax-removed)" },
    header: { backgroundColor: "var(--color-syntax-diff-header)", color: "var(--color-syntax-punctuation)" },
});
const signColors = stylex.create({
    context: {}, header: {},
    added: { color: "var(--color-syntax-added-marker)" },
    removed: { color: "var(--color-syntax-removed-marker)" },
});
const CHUNK = 20;

type Line = { text: string; diff?: DiffLine };
type Props = Omit<HTMLAttributes<HTMLPreElement>, "title" | "children"> & {
    code?: string | null;
    title?: string;
    /** 제목 줄 오른쪽의 조작. 제목이 있을 때만 보인다. */
    endContent?: ReactNode;
    language?: string;
    isDiff?: boolean;
    isWrapped?: boolean;
    maxHeight?: string;
    [data: `data-${string}`]: unknown;
};

/** 로그·diff는 읽기 전용 원문으로, 추가 조작 없이 같은 높이 안에서 표시한다. */
export function CodeBlock({ code, title, endContent, language = "plaintext", isDiff = false, isWrapped = true, maxHeight = "24em", className, style, ...props }: Props) {
    const source = code ?? "";
    const lines = useMemo<Line[]>(() => {
        const all = source.split("\n");
        if (all.length > 1 && all.at(-1) === "") all.pop();
        return isDiff ? diffLines(all).map((diff) => ({ text: diff.text, diff })) : all.map((text) => ({ text }));
    }, [source, isDiff]);
    // diff의 머리글은 코드가 아니므로 빈 줄로 넘겨 앞뒤 코드의 분석을 흐리지 않는다.
    const tokens = useTokens(useMemo(() => lines.map(({ text, diff }) => diff?.kind === "header" ? "" : text).join("\n"), [lines]), language);
    const ranged = paintsRanges && !isDiff;
    const content = useRef<HTMLElement>(null);
    useLayoutEffect(() => ranged && content.current && tokens.length ? paintRanges(content.current, tokens) : undefined, [ranged, tokens, lines]);
    const scroll = useScrollFocus();
    const chunks = [];
    for (let from = 0; from < lines.length; from += CHUNK) chunks.push(<Lines key={from} from={from} lines={lines} tokens={ranged ? undefined : tokens} />);
    return <pre {...elementProps("code-block", { language }, stylex.props(styles.block), className, style)} {...props}>
        {title != null && <div {...elementProps("code-block-header", {}, stylex.props(styles.header))}>
            <span {...stylex.props(styles.title)}>{title}</span>
            {endContent && <div {...stylex.props(styles.controls)}>{endContent}</div>}
        </div>}
        <div role="group" aria-label="코드" {...scroll} {...stylex.props(styles.viewport)} style={{ maxHeight }}>
            <div {...stylex.props(styles.content, title != null && styles.underHeader)}>
                <code ref={content} {...stylex.props(styles.code, isWrapped && styles.wrapped)}>
                    {lines.length < 100 ? chunks : chunks.map((chunk, index) =>
                        <div key={index} {...stylex.props(styles.chunk(`auto ${Math.min(CHUNK, lines.length - index * CHUNK)}lh`))}>{chunk}</div>)}
                </code>
            </div>
        </div>
    </pre>;
}

const Lines = memo(function Lines({ from, lines, tokens }: { from: number; lines: Line[]; tokens?: Token[][] }) {
    return lines.slice(from, from + CHUNK).map(({ text, diff }, offset) => {
        const index = from + offset;
        // 빈 줄도 높이를 갖고 선택되도록 폭 없는 글자를 둔다.
        const shown = tokens?.[index]?.length && diff?.kind !== "header" ? paintParts(text, tokens[index]!) : text || "\u200b";
        if (!diff) return <div key={index} data-line={index + 1} {...stylex.props(styles.line)}>{shown}</div>;
        return <div key={index} data-line={index + 1} data-diff={diff.kind === "context" ? undefined : diff.kind} {...stylex.props(styles.line, styles.diff, kinds[diff.kind])}>
            <span {...stylex.props(styles.sign, signColors[diff.kind])}>{diff.sign || " "}</span>
            <span {...stylex.props(styles.text)}>{shown}</span>
        </div>;
    });
});

function paintParts(text: string, tokens: Token[]): ReactNode[] {
    const parts: ReactNode[] = [];
    let at = 0;
    for (const { type, start, end } of tokens) {
        if (start > at) parts.push(text.slice(at, start));
        parts.push(<span key={start} style={{ color: `var(--color-syntax-${type})` }}>{text.slice(start, end)}</span>);
        at = end;
    }
    parts.push(text.slice(at));
    return parts;
}
