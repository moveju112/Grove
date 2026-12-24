import * as stylex from "@stylexjs/stylex";

// 이 폭부터 제목과 버튼을 각 칸의 왼쪽·오른쪽 끝에 세로로 두어 같은 항목을 더 낮은 패널에 담는다. 더 좁으면 목록 폭이 모자라 제목을 위에 둔다.
const wide = "@media (min-width: 1200px)";
const HEIGHT = {
    default: "calc(176px + env(safe-area-inset-bottom, 0px))",
    [wide]: "calc(116px + env(safe-area-inset-bottom, 0px))",
} as const;

export const dockStyles = stylex.create({
    // 본문 높이는 한 번에 바꾸고 패널만 움직인다. 높이를 매 프레임 바꾸면 대화·터미널이 계속 다시 배치된다.
    space: { position: "relative", flexShrink: 0, height: 0 },
    spaceOpen: { height: HEIGHT },
    panel: {
        position: "absolute", insetInline: 0, bottom: 0, zIndex: 30, height: HEIGHT,
        display: "grid",
        // 넓은 배치의 최소 폭은 스크롤 막대가 있어도 프로젝트 세 열이 들어가고 사용 한도 글자가 잘리지 않는 크기다.
        gridTemplateColumns: {
            default: "minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 0.9fr)",
            [wide]: "minmax(528px, 1.17fr) minmax(0, 1fr) minmax(326px, 0.7fr)",
        },
        borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--line)",
        paddingBlockEnd: "env(safe-area-inset-bottom, 0px)",
        transitionProperty: "transform",
        transitionDuration: { default: "240ms", "@media (prefers-reduced-motion: reduce)": "0s" },
        transitionTimingFunction: "var(--motion-ease)",
    },
    // 사용 한도를 표시하지 않으면 조작 버튼만큼만 차지한다.
    withoutUsage: {
        gridTemplateColumns: {
            default: "minmax(0, 1.25fr) minmax(0, 1fr) auto",
            [wide]: "minmax(528px, 1.17fr) minmax(0, 1fr) auto",
        },
    },
    // 여는 동안에는 바로 포커스를 받아야 하므로 visibility는 닫을 때만 전환한다.
    closed: { transform: "translateY(100%)", visibility: "hidden", transitionProperty: "transform, visibility" },
    column: {
        minWidth: 0, minHeight: 0,
        paddingBlockStart: { default: 8, [wide]: 3 },
        paddingBlockEnd: { default: 8, [wide]: 2 },
        paddingInline: { default: 16, [wide]: 8 },
    },
    // 목록이 스스로 좌우 여백을 가진다.
    projects: { paddingInline: { default: 4, [wide]: 0 } },
    divided: { borderInlineStartWidth: 1, borderInlineStartStyle: "solid", borderInlineStartColor: "var(--line)" },
    title: { paddingInlineStart: 8, lineHeight: { default: "18px", [wide]: "22px" } },

    projectSection: { flexDirection: { default: "column", [wide]: "row" } },
    projectHeading: {
        position: "sticky", top: 0, zIndex: 22, flexShrink: 0, backgroundColor: "var(--bg)",
        minHeight: { default: 32, [wide]: 0 },
        width: { default: "auto", [wide]: 64 },
        alignSelf: { default: "stretch", [wide]: "flex-start" },
        // 넓은 배치에서는 제목이 첫 줄을 모두 쓰고 버튼이 다음 줄로 내려간다.
        flexWrap: { default: "nowrap", [wide]: "wrap" },
        justifyContent: { default: "space-between", [wide]: "flex-start" },
    },
    projectTitle: { flexBasis: { default: 0, [wide]: "100%" } },
    projectBody: { minWidth: 0, flexGrow: { default: 0, [wide]: 1 }, flexBasis: { default: "auto", [wide]: 0 } },
    // 간격 토큰은 본문 글자 크기를 따라 커지므로, 세 줄이 꼭 맞는 넓은 배치에서는 고정한다.
    projectGrid: { rowGap: { default: null, [wide]: 4 } },
    // 여러 열 격자에서는 놓을 자리를 프로젝트의 왼쪽·오른쪽 선으로 표시한다.
    projectCell: {
        position: "relative",
        height: { default: 32, [wide]: 34 },
        borderRadius: 8,
        backgroundColor: { default: null, ':has([aria-current="page"])': "var(--sel)" },
        "::after": { content: '""', position: "absolute", pointerEvents: "none", zIndex: 21, top: 2, bottom: 2, width: 2, backgroundColor: "transparent" },
        ':is([data-order-drop="before"])::after': { left: -3, backgroundColor: "var(--accent)" },
        ':is([data-order-drop="after"])::after': { right: -3, backgroundColor: "var(--accent)" },
    },
    // 오른쪽 메뉴 버튼이 이미 빈 자리를 두므로 이름이 그 앞까지 쓴다.
    projectControl: { height: { default: 32, [wide]: 34 }, paddingInlineEnd: 0 },
    projectMenu: { minWidth: { default: 32, [wide]: 28 } },

    recent: { flexDirection: { default: "column", [wide]: "row" }, columnGap: 8, flexGrow: 1, flexBasis: 0, minHeight: 0 },
    recentHeading: {
        flexDirection: { default: "row", [wide]: "column" },
        alignItems: { default: "center", [wide]: "stretch" },
        justifyContent: { default: "space-between", [wide]: "flex-start" },
        flexShrink: 0,
        minHeight: { default: 32, [wide]: 0 },
        width: { default: "auto", [wide]: 60 },
        paddingInlineEnd: { default: 8, [wide]: 0 },
    },
    recentRanges: { flexDirection: { default: "row", [wide]: "column" } },
    recentRange: {
        height: { default: 32, [wide]: 28 },
        minHeight: { default: 32, [wide]: 28 },
        width: { default: "auto", [wide]: "100%" },
        paddingInline: { default: null, [wide]: 8 },
        justifyContent: { default: null, [wide]: "flex-start" },
    },
    recentItems: {
        marginBlockStart: { default: 4, [wide]: 0 },
        flexGrow: 1, flexBasis: 0, minWidth: 0, minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehaviorY: "contain",
    },
    // 넓은 배치의 높이는 이 줄 다섯 개가 정한다.
    recentRow: { minHeight: { default: 24, [wide]: 22 } },
    // 블록으로 두지 않으면 사용자가 키운 본문 글자의 줄 높이가 행을 밀어 올린다.
    recentRowControl: { display: "flex", height: { default: 24, [wide]: 22 }, minHeight: { default: 24, [wide]: 22 } },

    usage: {
        display: "grid",
        gridTemplateColumns: { default: "minmax(0, 1fr) auto", [wide]: "64px minmax(0, 1fr) 32px" },
        gridTemplateRows: { default: "32px minmax(0, 1fr)", [wide]: "minmax(0, 1fr)" },
        columnGap: 4,
    },
    usageTitle: { alignSelf: { default: "center", [wide]: "start" } },
    usageBody: {
        minWidth: 0, minHeight: 0,
        gridColumn: { default: "1 / -1", [wide]: "2" },
        gridRow: { default: "2", [wide]: "1" },
    },
    controls: {
        gridColumn: { default: "2", [wide]: "3" },
        gridRow: "1",
        flexDirection: { default: "row", [wide]: "column" },
        justifyContent: { default: "flex-end", [wide]: "space-between" },
        height: { default: 32, [wide]: "100%" },
    },
    // 다른 열과 같은 글자 크기를 쓰고, 제목이 따로 있으므로 위 테두리를 두지 않는다.
    usageSummary: {
        minHeight: 0, flexGrow: { default: 0, [wide]: 1 },
        justifyContent: { default: "flex-start", [wide]: "space-evenly" },
        paddingBlock: 0, paddingInline: { default: 8, [wide]: 4 },
        borderTopWidth: 0, borderRadius: 8, fontSize: 12, lineHeight: "16px",
    },
    usageAccount: { paddingBlockStart: { default: 4, [wide]: 0 }, paddingBlockEnd: { default: 6, [wide]: 0 } },
    usageReset: { fontSize: 12, lineHeight: "16px", opacity: 1 },
});
