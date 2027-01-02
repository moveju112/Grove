import * as stylex from "@stylexjs/stylex";

export const CHAT_COLUMN_WIDTH = "48em";

const quoteIn = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });

// Stack/Grid의 크기·간격 속성으로 표현할 수 없는 스크롤 소유권과 고정 위치만 둔다.
export const chatLayout = stylex.create({
    view: { flexGrow: 1, minHeight: "100%", containerType: "inline-size" },
    headerTitle: { flexGrow: 1, minWidth: 0, overflow: "hidden" },
    workbench: { flexGrow: 1, minHeight: 0, minWidth: 0 },
    main: { flexGrow: 1, minHeight: 0, minWidth: 0 },
    // Grid 항목의 auto 최소 폭이 모델명 전체 폭으로 고정되면 전송 버튼이 화면 밖으로 밀린다.
    bar: { minWidth: 0 },
    centered: { alignSelf: "center" },
    turnError: {
        alignSelf: "center",
        width: "100%",
        maxWidth: CHAT_COLUMN_WIDTH,
        minWidth: 0,
        boxSizing: "border-box",
        overflowWrap: "anywhere",
        backgroundColor: "var(--raised)",
        borderColor: "var(--line-strong)",
    },
    // 종료 구분선: 양쪽 선은 남는 폭을 나눠 갖고, 긴 오류 문구는 가운데 글자 영역 안에서 줄바꿈한다.
    endRule: { flexGrow: 1, flexBasis: 16, minWidth: 16, borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--line)" },
    endIcon: { flexShrink: 0, display: "flex" },
    endText: { flexShrink: 1, minWidth: 0, textAlign: "center", overflowWrap: "anywhere" },
    turnErrorMeta: { flexShrink: 0, whiteSpace: "nowrap" },
    turnErrorRetry: { flexShrink: 0, marginInlineStart: "auto" },
    historyTitle: { maxWidth: "100%", minWidth: 0 },
    historyText: { whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "start" },
    historyPreview: { borderInlineStart: "2px solid var(--line-strong)" },
    sessionPreview: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
    messages: { flexGrow: 1, alignSelf: "center" },
    surface: {
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        isolation: "isolate",
        flexShrink: 0,
        marginTop: "auto",
        marginInline: "calc(-1 * var(--pane-inset))",
        width: "calc(100% + 2 * var(--pane-inset))",
        maxWidth: "none",
        paddingTop: "var(--spacing-1)",
        paddingInline: "var(--pane-inset)",
        paddingBottom: "calc(var(--pane-inset) + env(safe-area-inset-bottom, 0px))",
        backgroundColor: "var(--panel)",
    },
    composer: {
        position: "relative",
        overflow: "visible",
        alignSelf: "center",
        marginInline: "auto",
        borderRadius: 18,
        borderColor: "var(--line-strong)",
    },
    turnStatus: { paddingInlineStart: "calc(2 * var(--spacing-2))", borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: "var(--line)", minWidth: 0 },
    turnStatusSummary: { flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" },
    turnStatusAction: { flexShrink: 0 },
    turnStatusIndicator: { flexShrink: 0, color: "var(--brand)" },
    commands: {
        margin: 0,
        listStyle: "none",
        position: "absolute",
        bottom: "calc(100% + 1px)",
        left: 0,
        right: 0,
        zIndex: 5,
        maxHeight: "min(20em, 45dvh)",
        overflowY: "auto",
        backgroundColor: "var(--panel)",
        borderRadius: "var(--radius-element)",
        boxShadow: "var(--shadow-float)",
    },
    // 아이콘 버튼의 안쪽 여백만큼 당겨 아이콘을 말풍선 오른쪽 끝·답변 왼쪽 선에 맞춘다.
    actions: { alignSelf: "flex-end", minHeight: 28, marginInlineEnd: { default: null, ":has(button)": -8 } },
    answerActions: { marginInlineStart: -8 },
    focusHit: { outline: "2px solid var(--focus)", outlineOffset: 2 },
    // 선택한 글 가까이에 뜨는 인용 버튼. 화면 좌표는 선택 영역에서 계산해 넘긴다.
    quoteFloat: (top: number, left: number) => ({
        position: "fixed", top, left, zIndex: 20, transform: "translateX(-50%)",
        borderRadius: "var(--radius-element)", backgroundColor: "var(--panel)", boxShadow: "var(--shadow-float)",
        animationName: { default: "none", "@media (prefers-reduced-motion: no-preference)": quoteIn },
        animationDuration: "var(--duration-fast)",
    }),
    quoteButton: { minHeight: { default: 28, "@media (pointer: coarse)": 44 }, minWidth: { default: 0, "@media (pointer: coarse)": 44 } },
    // 높이 0인 sticky 자리 위로 버튼을 띄운다. 버튼이 나타나고 사라져도 대화 높이가 바뀌지 않아야
    // 위치 보정이 다시 버튼 상태를 바꾸는 순환이 생기지 않는다.
    below: { position: "sticky", bottom: "9em", alignSelf: "center", zIndex: 3, height: 0, display: "flex", alignItems: "flex-end", overflow: "visible" },
});
