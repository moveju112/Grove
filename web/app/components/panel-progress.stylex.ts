import * as stylex from "@stylexjs/stylex";

export const progressStyles = stylex.create({
    grow: { flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" },
    heading: { fontSize: 22, lineHeight: 1.35, fontWeight: 640, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" },
    count: { fontSize: 14, fontWeight: 450, color: "var(--text-2)" },
    card: {
        padding: "clamp(12px, 4vw, 20px)", backgroundColor: "var(--raised)", borderWidth: 1, borderStyle: "solid", borderColor: "var(--line-strong)",
        borderRadius: 16, minWidth: 0, overflowWrap: "anywhere",
    },
    divider: { borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--line-strong)", paddingTop: 16 },
    separate: { borderInlineStartWidth: 1, borderInlineStartStyle: "solid", borderInlineStartColor: "var(--line-strong)", paddingInlineStart: "clamp(8px, 3vw, 18px)" },
    value: { fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums" },
    command: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 14, lineHeight: 1.5 },
    running: { color: "color-mix(in srgb, var(--split-line) 64%, var(--text))" },
    metric: { flex: "1 1 0", minWidth: 0 },
    success: { color: "color-mix(in srgb, var(--ok) 65%, var(--text))" },
    failure: { color: "color-mix(in srgb, var(--err) 75%, var(--text))" },
    branch: { display: "grid", gridTemplateColumns: "24px minmax(0, 1fr)", paddingTop: 12, position: "relative" },
    stem: {
        position: "absolute", left: 8, top: 0, bottom: 0, width: 2, backgroundColor: "var(--line-strong)",
        "::after": { content: '""', position: "absolute", top: 40, width: 16, height: 2, backgroundColor: "inherit" },
    },
    stemEnd: { bottom: "auto", height: 42 },
    branchCard: { gridColumn: "2", minWidth: 0 },
    gauge: { width: "min(36%, 124px)", color: "var(--ok)" },
    summary: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.65 },
    action: { minHeight: 44, fontSize: 15 },
    title: { fontSize: 17, fontWeight: 600, lineHeight: 1.4 },
    row: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, minHeight: 36, wordBreak: "keep-all" },
    detailValue: { display: "flex", alignItems: "center", gap: 4, textAlign: "end", color: "var(--text)", fontSize: 15, overflowWrap: "anywhere", minWidth: 0 },
    end: { textAlign: "end", minWidth: 0, overflowWrap: "anywhere" },
    disclosure: { cursor: "pointer", color: "var(--text-2)", fontSize: 14, overflowWrap: "anywhere" },
    dot: {
        display: "grid", placeItems: "center", position: "relative", width: 18, height: 18, borderRadius: "50%",
        backgroundColor: "var(--panel)", borderWidth: 2, borderStyle: "solid", borderColor: "var(--muted)", flexShrink: 0,
    },
});
