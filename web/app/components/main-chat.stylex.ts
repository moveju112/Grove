import * as stylex from "@stylexjs/stylex";

const coarse = "@media (pointer: coarse)", low = "@media (max-height: 520px)";

export const mainStyles = stylex.create({
    // 맡긴 일 하나가 카드 하나다. 질문·승인을 기다리는 카드만 주의 바탕으로 구분한다.
    card: {
        position: "relative", boxSizing: "border-box", width: "100%", overflow: "clip", borderRadius: 16, backgroundColor: "var(--raised)",
        paddingBlock: "var(--spacing-1-5) var(--spacing-3)", paddingInline: 14,
        outline: { default: null, "@media (forced-colors: active)": "1px solid CanvasText" }, outlineOffset: -1,
    },
    asking: { backgroundColor: "var(--warn-weak)" },
    // 지금 옆에서 보고 있는 일.
    shown: { boxShadow: "inset 0 0 0 1.5px var(--muted)" },
    head: {
        width: "100%", height: "auto", minHeight: { default: 32, [coarse]: 44 }, flexGrow: 1, flexBasis: 0, padding: 0, gap: "var(--spacing-2)",
        backgroundColor: "transparent", fontSize: "var(--font-size)", lineHeight: 1.4, color: "var(--text)",
    },
    project: { flexShrink: 0, maxWidth: "60%" },
    title: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, textAlign: "start" },
    state: { flexShrink: 0, fontSize: 12 },
    running: { color: "var(--split-line)", fontWeight: 600 },
    waiting: { color: "var(--warn)", fontWeight: 600 },
    failed: { color: "var(--err)", fontWeight: 600 },
    stop: { width: { default: 32, [coarse]: 44 }, height: { default: 32, [coarse]: 44 } },
    // 글자 버튼의 안쪽 여백만큼 당겨 본문 왼쪽 선에 맞춘다.
    actions: { marginInlineStart: -10, marginBlockEnd: -4 },
    action: { height: { default: 32, [coarse]: 44 }, minHeight: { default: 32, [coarse]: 44 }, paddingInline: 10, color: "var(--text-2)", fontSize: 13, fontWeight: 600 },
    handed: { color: "var(--text-2)" },
    handedIcon: { flexShrink: 0, marginBlockStart: 2 },
    reply: { boxSizing: "border-box", minWidth: 0, paddingInline: 16, paddingBlockStart: "var(--spacing-2)", color: "var(--text-2)" },

    // 가로로 눕힌 휴대폰처럼 낮은 창에서는 새 대화와 한 줄에 두고 남은 일의 줄을 숨겨 프로젝트 목록의 높이를 지킨다.
    top: { flexDirection: { default: "column", [low]: "row" } },
    entry: { flexShrink: 1, minWidth: 0, boxSizing: "border-box", width: "100%", borderRadius: 14, backgroundColor: { default: "color-mix(in srgb, var(--ink-row) 45%, transparent)", ':has([aria-current="page"])': "var(--ink-row)" } },
    entryMain: { height: 42, minHeight: 42, paddingInline: 12, gap: 10, fontSize: 15, fontWeight: 700, borderRadius: 14, backgroundColor: { default: "transparent", ":hover": "transparent" } },
    entryJobs: { paddingBlockEnd: 6, display: { default: "flex", [low]: "none" } },
    entryJob: { height: { default: 28, [coarse]: 40 }, minHeight: { default: 28, [coarse]: 40 }, paddingInline: 14, fontSize: 12, color: "var(--text-2)", borderRadius: 8 },

    heading: { minWidth: 0, minHeight: 32, paddingInline: 12 },

    host: { position: "relative", flexGrow: 1, minWidth: 0, minHeight: 0 },
    chat: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0 },
    panel: {
        boxSizing: "border-box", minWidth: 0, minHeight: 0, backgroundColor: "var(--panel)", outline: "none", flexGrow: 0, flexShrink: 0, flexBasis: "clamp(400px, 42%, 600px)",
    },
    // 나란히 놓기에 좁으면 대화 자리를 덮는다. 닫으면 읽던 자리와 쓰던 글이 그대로 있다.
    cover: { position: "absolute", inset: 0, zIndex: 4 },
    panelHead: { flexShrink: 0, minHeight: 46, paddingInlineStart: 16, paddingInlineEnd: 8 },
});
