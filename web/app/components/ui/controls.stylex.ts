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
    // 넓은 화면의 도구 탭은 한 줄이고 닫기는 오른쪽 끝에 둔다(탭 좌우 여백은 global.css).
    toolClose: { marginInlineStart: "auto", flexShrink: 0 },
    // 좁은 화면의 도구 탭: 탭 줄이 남은 폭을 모두 쓰고, 칸마다 44px 터치 영역을 둔다.
    toolTabRows: { flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 0 },
    toolTabCell: { width: "100%", minHeight: 44 },
    toolCloseRows: { alignSelf: "flex-start", marginTop: 6, flexShrink: 0 },
});
