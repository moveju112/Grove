import * as stylex from "@stylexjs/stylex";

const HEIGHT = "calc(176px + env(safe-area-inset-bottom, 0px))";

export const dockStyles = stylex.create({
    // 본문 높이는 한 번에 바꾸고 패널만 움직인다. 높이를 매 프레임 바꾸면 대화·터미널이 계속 다시 배치된다.
    space: { position: "relative", flexShrink: 0, height: 0 },
    spaceOpen: { height: HEIGHT },
    panel: {
        position: "absolute", insetInline: 0, bottom: 0, zIndex: 30, height: HEIGHT,
        display: "grid", gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 0.9fr)",
        borderTopWidth: 1, borderTopStyle: "solid", borderTopColor: "var(--line)",
        paddingBlockEnd: "env(safe-area-inset-bottom, 0px)",
        transitionProperty: "transform",
        transitionDuration: { default: "240ms", "@media (prefers-reduced-motion: reduce)": "0s" },
        transitionTimingFunction: "var(--motion-ease)",
    },
    // 사용 한도를 표시하지 않으면 조작 버튼만큼만 차지한다.
    withoutUsage: { gridTemplateColumns: "minmax(0, 1.25fr) minmax(0, 1fr) auto" },
    // 여는 동안에는 바로 포커스를 받아야 하므로 visibility는 닫을 때만 전환한다.
    closed: { transform: "translateY(100%)", visibility: "hidden", transitionProperty: "transform, visibility" },
    column: { minWidth: 0, minHeight: 0, paddingBlock: 8 },
    divided: { borderInlineStartWidth: 1, borderInlineStartStyle: "solid", borderInlineStartColor: "var(--line)" },
});
