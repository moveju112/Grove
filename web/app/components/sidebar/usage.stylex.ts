import * as stylex from "@stylexjs/stylex";

export const usageStyles = stylex.create({
    summary: {
        flexShrink: 0,
        fontSize: 10.5,
        lineHeight: "13px",
        // 두 계정의 라벨·막대·초기화 시각을 첫 조회부터 같은 높이에 둔다.
        minHeight: 88,
        justifyContent: "space-evenly",
        paddingBlock: 3,
        borderTopWidth: 1,
        borderTopStyle: "solid",
        borderTopColor: "var(--line)",
    },
    // 하단 패널은 세로 여유가 있어 다른 열과 같은 글자 크기를 쓰고, 제목 줄이 있으므로 위 테두리를 두지 않는다.
    dock: { minHeight: 0, justifyContent: "flex-start", paddingBlock: 0, borderTopWidth: 0, borderRadius: 8, fontSize: 12, lineHeight: "16px" },
    dockAccount: { paddingBlockStart: 4, paddingBlockEnd: 6 },
    dockReset: { fontSize: 12, lineHeight: "16px", opacity: 1 },
    opens: { cursor: "pointer", backgroundColor: { default: null, ":hover": "var(--hover)" } },
    // 계정 사이의 옅은 구분선.
    divided: {
        paddingTop: 2,
        borderTopWidth: 1,
        borderTopStyle: "solid",
        borderTopColor: "color-mix(in srgb, var(--line) 55%, transparent)",
    },
    limits: { minWidth: 0, width: "100%" },
    label: { minWidth: 0, whiteSpace: "nowrap" },
    value: { flexShrink: 0, whiteSpace: "nowrap" },
    track: { position: "relative" },
    // 주간 막대 아래 모델 전용 한도 막대. 두께는 global.css에서 정한다.
    model: { marginBlockStart: 1 },
    // 한도 기간 중 지난 시간. 사용률 바가 이 눈금보다 앞서면 빨리 쓰는 중이다.
    pace: (elapsed: number) => ({
        position: "absolute",
        top: -1.5,
        bottom: -1.5,
        width: 1.5,
        borderRadius: 1,
        backgroundColor: "#d97757",
        insetInlineStart: `${elapsed}%`,
        transform: "translateX(-50%)",
        pointerEvents: "none",
    }),
    reset: { fontSize: 10.5, lineHeight: "13px", whiteSpace: "nowrap", opacity: 0.8 },
    authAction: { minHeight: 32, fontSize: "inherit", lineHeight: "inherit", whiteSpace: "nowrap" },
});
