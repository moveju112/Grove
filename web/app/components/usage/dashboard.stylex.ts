import * as stylex from "@stylexjs/stylex";

// 사용량 표 치수. 14px 루트 rem 기준이며 사용자 글자 크기와 함께 확대된다.
// 앱의 테마 색과 글꼴을 공유하고 좁은 화면에서는 가로 여백만 줄인다.
const narrow = "@media (max-width: 760px)";
const dialogGutter = "max(var(--spacing-1), env(safe-area-inset-left), env(safe-area-inset-right))";
export const dashboardStyles = stylex.create({
    dialog: {
        maxWidth: { default: null, [narrow]: `calc(100dvw - 2 * ${dialogGutter})` },
        "--dialog-padding-inline": { default: null, [narrow]: "var(--spacing-1)" },
    },
    page: { minWidth: 0, outline: "none" },
    // 닫기 버튼의 확장된 터치 영역이 좁은 모달의 경계를 넘지 않게 한다.
    header: { paddingInlineEnd: { default: null, [narrow]: "var(--spacing-2)" } },
    content: {
        width: "100%", minWidth: 0,
        paddingBlock: "calc(16rem / 14)",
        paddingInline: { default: "calc(16rem / 14)", [narrow]: "var(--spacing-1)" },
        // 표의 가장자리 확장은 실제 컨테이너 안쪽 여백에 맞춰야 스크롤 영역에서 잘리지 않는다.
        "--container-padding-inline-start": { default: null, [narrow]: "0px" },
        "--container-padding-inline-end": { default: null, [narrow]: "0px" },
        gap: "calc(12rem / 14)", containerType: "inline-size", containerName: "usage",
    },
    flow: { gap: "calc(12rem / 14)", minWidth: 0 },
    card: { backgroundColor: "var(--panel)", borderWidth: 1, borderStyle: "solid", borderColor: "var(--line)", borderRadius: "calc(12rem / 14)", paddingBlock: "calc(14rem / 14)", paddingInline: { default: "calc(14rem / 14)", [narrow]: "var(--spacing-1)" }, gap: "calc(10rem / 14)", minWidth: 0 },
    sectionTitle: { fontSize: "calc(16rem / 14)", fontWeight: 600, lineHeight: 1.4, marginBlockStart: "calc(4rem / 14)" },
    cardTitle: { fontSize: "calc(15rem / 14)", fontWeight: 600, lineHeight: 1.4 },
    text: { fontSize: "calc(14rem / 14)", lineHeight: 1.4 },
    baseline: { alignItems: "baseline" },
    quotaWindow: { gap: "calc(5rem / 14)" },
    // 모델 전용 한도(예: Fable 주간) 줄은 공용 한도보다 낮게 붙인다.
    quotaModel: { gap: "calc(2rem / 14)", marginBlockStart: "calc(-4rem / 14)" },
    quotaModelText: { fontSize: "calc(11rem / 14)", lineHeight: 1.3 },
    quotaModelHint: { fontSize: "calc(10rem / 14)", lineHeight: 1.3 },
    chartCaption: { paddingBlockEnd: "calc(10rem / 14)" },
    labelGroup: (size: number) => ({ flexGrow: size, flexBasis: 0 }),
    small: { fontSize: "calc(12rem / 14)", lineHeight: 1.4 },
    hint: { fontSize: "calc(11rem / 14)", lineHeight: 1.4 },
    desktop: { display: { default: "flex", "@container usage (max-width: 760px)": "none" }, minWidth: 0 },
    mobile: { display: { default: "none", "@container usage (max-width: 760px)": "flex" }, minWidth: 0 },
    table: (width: number) => ({ width: "100%", minWidth: `${width / 14}rem`, tableLayout: "fixed", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }),
    cell: (width: number, first: boolean) => ({
        maxWidth: "none", borderBottomWidth: 0, borderTopWidth: 0,
        width: first ? "auto" : `${width / 14}rem`, minWidth: first ? `${width / 14}rem` : 0,
        paddingBlock: "calc(7rem / 14)", fontSize: "calc(12rem / 14)", fontWeight: first ? 600 : 400,
        lineHeight: 1.4, textAlign: first ? "start" : "end", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--text)",
    }),
    // 표의 양끝 글은 같은 카드의 제목과 같은 선에 둔다.
    cellEdge: {
        paddingInlineStart: { default: "calc(6rem / 14)", ":first-child": { default: "calc(14rem / 14)", [narrow]: 0 } },
        paddingInlineEnd: { default: "calc(6rem / 14)", ":last-child": { default: "calc(14rem / 14)", [narrow]: 0 } },
    },
    headerCell: { paddingBlockStart: 0, paddingBlockEnd: "calc(6rem / 14)", fontSize: "calc(11rem / 14)", fontWeight: 600, color: "var(--muted)", borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: "var(--line)" },
    tableRow: { borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--raised)" },
    left: { textAlign: "start" },
    modelButton: { fontSize: "calc(12rem / 14)", fontWeight: 600, minHeight: 0, lineHeight: 1.4, maxWidth: "100%" },
    details: { backgroundColor: "var(--raised)", borderRadius: "calc(6rem / 14)", padding: "calc(10rem / 14)", gap: "calc(4rem / 14)" },
    periods: { padding: "calc(3rem / 14)", gap: "calc(2rem / 14)", borderRadius: "calc(9rem / 14)", backgroundColor: "var(--raised)", minWidth: 0 },
    period: { paddingBlock: "calc(5rem / 14)", paddingInline: "var(--spacing-3)", borderRadius: "calc(6rem / 14)", minHeight: 0, height: "auto", fontSize: "calc(13rem / 14)", fontWeight: 400, lineHeight: 1.4, color: "var(--muted)" },
    periodSelected: { backgroundColor: "var(--panel)", color: "var(--text)", fontWeight: 600 },
    refresh: { paddingBlock: "calc(6rem / 14)", paddingInline: "var(--spacing-3)", borderRadius: "calc(8rem / 14)", minHeight: 0, height: "auto", fontSize: "calc(13rem / 14)", lineHeight: 1.4, borderWidth: 1, borderStyle: "solid", borderColor: "var(--line)", backgroundColor: "transparent" },
    date: { minWidth: 0, flex: "1 1 calc(150rem / 14)" },
    chartRow: { gap: "calc(8rem / 14)", minWidth: 0 },
    axis: { width: "calc(44rem / 14)", height: "calc(140rem / 14)", flexShrink: 0, fontSize: "calc(10rem / 14)", color: "var(--muted)" },
    plot: { flex: 1, minWidth: 0, gap: "calc(6rem / 14)" },
    chart: { display: "block", width: "100%", height: "calc(140rem / 14)", overflow: "visible", touchAction: "pan-y" },
    bucket: { fill: "transparent", cursor: "pointer", outline: "none", ':is(:focus-visible)': { stroke: "var(--text)", strokeWidth: 1 } },
    axisLabels: { flex: 1, minWidth: 0, fontSize: "calc(10rem / 14)", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: "var(--muted)" },
    composition: { borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--line)", paddingBlockStart: "calc(10rem / 14)", gap: "calc(8rem / 14)" },
    compositionBar: { height: "calc(8rem / 14)", width: "100%", borderRadius: "calc(4rem / 14)", overflow: "hidden", backgroundColor: "var(--raised)" },
    legend: { gap: "calc(14rem / 14)" },
    legendValue: { fontSize: "calc(13rem / 14)", fontWeight: 600, fontVariantNumeric: "tabular-nums" },
    selected: { color: "var(--muted)", fontSize: "calc(11rem / 14)", lineHeight: 1.4 },
    quotaCards: { gap: "calc(10rem / 14)" },
    quotaCard: { flex: "1 1 calc(280rem / 14)", minWidth: "min(calc(240rem / 14), 100%)" },
    status: { borderRadius: "999rem", padding: "calc(3rem / 14) calc(8rem / 14)", backgroundColor: "var(--raised)", gap: "calc(6rem / 14)", fontSize: "calc(11rem / 14)", color: "var(--muted)" },
    connected: { color: "var(--ok)" },
    statusDot: { width: 7, height: 7, flexShrink: 0, color: "inherit", backgroundColor: "currentColor" },
    quotaValue: (tone: string) => ({ color: tone }),
    quotaFooter: { borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--line)", paddingBlockStart: "calc(8rem / 14)" },
});
