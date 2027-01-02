import * as stylex from "@stylexjs/stylex";

// 낮은 창에서는 묶음 사이 여백을 줄여 프로젝트가 적어도 하나는 온전히 보이게 한다.
const low = "@media (max-height: 520px)";

// 접은 사이드바(48px)의 배치. 위에서부터 접기 버튼·프로젝트·최근 대화 고리·사용량·설정이며, 창이 낮으면 프로젝트 목록만 스크롤한다.
export const railStyles = stylex.create({
    frame: { paddingBlockEnd: { default: 8, [low]: 4 } },
    projects: {
        flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 32, width: "100%",
        rowGap: 2, paddingBlockStart: { default: 4, [low]: 0 },
        overflowY: "auto", overflowX: "hidden", overscrollBehaviorY: "contain", scrollbarWidth: "none",
    },
    control: { flexShrink: 0, borderRadius: 8 },
    project: { backgroundColor: { default: null, ':is([aria-current="page"])': "var(--sel)" } },
    // 창이 아주 낮으면 조작 버튼보다 고리를 먼저 가린다.
    recent: { flexShrink: 1, minHeight: 0, overflow: "hidden", paddingBlockStart: 4 },
    // 버튼의 아이콘 칸(16px)보다 커도 줄어들지 않게 한다.
    donut: { position: "relative", flexShrink: 0, width: 24, height: 24 },
    ring: { position: "absolute", inset: 0, width: 24, height: 24, overflow: "visible" },
    // 상태가 있는 대화에만 두르는 고리다. 이미 확인한 대화는 아이콘만 둔다. 색은 최근 목록의 상태 색과 같은 뜻으로 쓴다.
    ringRunning: { color: "var(--split-line)" },
    ringQuestion: { color: "var(--warn)" },
    ringCompleted: { color: "var(--ok)" },
    ringStrong: { strokeWidth: 2 },
    // 대화 고리와 사용량 숫자는 다른 묶음이다.
    separator: { flexShrink: 0, width: 24, height: 1, marginBlockStart: { default: 8, [low]: 3 }, marginBlockEnd: { default: 6, [low]: 3 }, backgroundColor: "var(--line)" },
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
