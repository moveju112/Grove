import * as stylex from "@stylexjs/stylex";

// 접은 사이드바(48px)의 배치. 위에서부터 접기 버튼·프로젝트·최근 대화 고리·사용량·설정이며, 창이 낮으면 프로젝트 목록만 스크롤한다.
export const railStyles = stylex.create({
    frame: { paddingBlockEnd: 8 },
    projects: {
        flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0, width: "100%",
        rowGap: 2, paddingBlockStart: 4,
        overflowY: "auto", overflowX: "hidden", overscrollBehaviorY: "contain", scrollbarWidth: "none",
    },
    control: { flexShrink: 0, borderRadius: 8 },
    project: { backgroundColor: { default: null, ':is([aria-current="page"])': "var(--sel)" } },
    // 창이 아주 낮으면 조작 버튼보다 고리를 먼저 가린다.
    recent: { flexShrink: 1, minHeight: 0, overflow: "hidden", paddingBlockStart: 4 },
    // 버튼의 아이콘 칸(16px)보다 커도 줄어들지 않게 한다.
    donut: { position: "relative", flexShrink: 0, width: 24, height: 24 },
    ring: { position: "absolute", inset: 0, width: 24, height: 24, overflow: "visible" },
    // 상태가 없는 대화는 가는 회색, 상태가 있는 대화는 굵은 색 고리다. 색은 최근 목록의 상태 색과 같은 뜻으로 쓴다.
    ringIdle: { color: "var(--muted)" },
    ringRunning: { color: "var(--split-line)" },
    ringQuestion: { color: "var(--warn)" },
    ringCompleted: { color: "var(--ok)" },
    ringStrong: { strokeWidth: 2 },
    // 대화 고리와 사용량 숫자는 다른 묶음이다.
    separator: { flexShrink: 0, width: 24, height: 1, marginBlockStart: 8, marginBlockEnd: 6, backgroundColor: "var(--line)" },
    // 여러 줄 숫자가 들어가므로 높이를 내용에 맡긴다.
    usage: {
        flexShrink: 0, width: 40, minWidth: 40, height: "auto", minHeight: 32,
        paddingBlock: 6, paddingInline: 0, marginBlockEnd: 2, borderRadius: 8, justifyContent: "center",
    },
    usageAccounts: { width: "100%", rowGap: 10 },
    usageAccount: { rowGap: 3 },
    usageValues: { rowGap: 1 },
    usageValue: { fontSize: 12, lineHeight: "16px", fontWeight: 500, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
});
