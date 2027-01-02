import * as stylex from "@stylexjs/stylex";

const coarse = "@media (pointer: coarse)";
const touch = { default: 32, [coarse]: 44 };

// 변경·작업 탭이 함께 쓰는 줄. 상자를 겹치지 않고 아래 선 하나로 나눈다.
export const toolPanelStyles = stylex.create({
    group: { paddingBlock: "var(--spacing-2)", borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: "var(--line)", minWidth: 0 },
    head: {
        flexGrow: 1, flexBasis: 0, width: "auto", height: "auto", minWidth: 0, minHeight: 44, paddingInline: "var(--spacing-1)", paddingBlock: 0,
        backgroundColor: "transparent", fontSize: "var(--font-size)", lineHeight: 1.4, color: "var(--text)",
    },
    text: { flexGrow: 1, flexBasis: 0, minWidth: 0, textAlign: "start" },
    name: { fontSize: "var(--font-size)", fontWeight: 600 },
    undone: { color: "var(--muted)" },
    meta: { fontSize: 12, color: "var(--muted)" },
    action: { flexShrink: 0, height: touch, minHeight: touch, paddingInline: 12, borderRadius: 10 },
    chevron: { display: "flex", flexShrink: 0, color: "var(--muted)" },
    segments: { alignSelf: "flex-start", padding: 2, borderRadius: 10, backgroundColor: "var(--raised)" },
    segment: {
        height: { default: 28, [coarse]: 40 }, minHeight: { default: 28, [coarse]: 40 }, paddingInline: 12, borderRadius: 8, fontSize: 13,
        ':is([aria-pressed="true"])': { fontWeight: 600 },
    },

    file: { width: "100%", height: touch, minHeight: touch, paddingInlineStart: 26, paddingInlineEnd: 8, borderRadius: 8, fontSize: 13, ':is([aria-expanded="true"])': { backgroundColor: "var(--raised)" } },
    fileName: { flexShrink: 1, minWidth: "min(10ch, 40%)", fontSize: 13, fontWeight: 600, color: "inherit" },
    fileDir: { flexGrow: 1, flexShrink: 3, flexBasis: 0, minWidth: 0, fontSize: 12, color: "var(--muted)", textAlign: "start" },
    fileTag: { flexShrink: 0, fontSize: 12, color: "var(--muted)" },
    detail: { marginInlineStart: 26, marginBlock: "2px 6px", minWidth: 0 },
    note: { paddingBlock: 8 },
    detailAction: { height: touch, minHeight: touch, paddingInline: 10, color: "var(--text-2)", fontSize: 13, fontWeight: 600 },

    section: { paddingBlockStart: "var(--spacing-3)", fontSize: 12, fontWeight: 600, color: "var(--muted)" },
    running: { color: "var(--split-line)", fontWeight: 600 },
    waiting: { color: "var(--warn)", fontWeight: 600 },
    success: { color: "var(--ok)", fontWeight: 600 },
    failure: { color: "var(--err)", fontWeight: 600 },
    command: { fontSize: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
    output: { maxHeight: 240, overflow: "auto", overscrollBehavior: "contain" },
});
