import * as stylex from "@stylexjs/stylex";

export const compactionStyles = stylex.create({
    fold: { paddingBottom: 12 },
    bar: {
        minHeight: 36, height: "auto", paddingBlock: 6, paddingInline: 12, fontSize: 13, color: "var(--text-2)",
        borderWidth: 1, borderStyle: "solid", borderColor: "var(--line-strong)", borderRadius: 8,
    },
    // 좁은 화면에서는 토큰 수만 다음 줄로 내리고 펼치기 조작은 같은 줄에 남긴다.
    text: { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 8, flexGrow: 1, minWidth: 0, textAlign: "start", whiteSpace: "normal" },
    toggle: { display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0, whiteSpace: "nowrap" },
    chevron: { display: "inline-flex" },
    opened: { transform: "rotate(180deg)" },
});
