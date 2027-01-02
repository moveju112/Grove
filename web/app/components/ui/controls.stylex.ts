import * as stylex from "@stylexjs/stylex";

// Badge 자체에는 다른 컨트롤의 모서리에 고정하는 배치 속성이 없다.
export const controlStyles = stylex.create({
    toolTrigger: { position: "relative", flexShrink: 0 },
    toolActivity: {
        position: "absolute",
        top: 0,
        right: 0,
        minWidth: 14,
        lineHeight: "14px",
        fontSize: 11,
        borderRadius: "var(--radius-element)",
        backgroundColor: "var(--panel)",
    },
    toolBody: { flexGrow: 1, minHeight: 0, minWidth: 0, height: "100%" },
    toolHolder: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0, minWidth: 0 },
    // 탭은 한 줄이며 넘치면 가로로 넘긴다. 선택 밑줄은 머리줄 아래 선에 붙인다.
    toolHead: {
        flexShrink: 0, minHeight: 46, paddingInlineStart: "calc(14px - var(--spacing-3))", paddingInlineEnd: 8,
        borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: "var(--line)",
    },
    toolHeadTouch: { minHeight: 52 },
    toolTabs: { flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 0 },
    toolTabTouch: { minHeight: 44, fontSize: 15 },
    toolCount: { color: "var(--split-line)", fontSize: 12 },
    toolScroll: {
        flexGrow: 1, minHeight: 0, overflowX: "hidden", overscrollBehavior: "contain", outline: "none",
        paddingInline: 14, paddingBlockStart: "var(--spacing-3)", paddingBlockEnd: "calc(var(--spacing-4) + env(safe-area-inset-bottom, 0px))",
    },
});
