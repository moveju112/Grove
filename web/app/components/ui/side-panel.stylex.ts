import * as stylex from "@stylexjs/stylex";

export const sidePanelStyles = stylex.create({
    host: { position: "relative", flexGrow: 1, minWidth: 0, minHeight: 0 },
    main: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0 },
    // 패널이 놓이는 자리는 배치에 끼어들지 않는다.
    slot: { display: "contents" },
    panel: {
        boxSizing: "border-box", minWidth: 0, minHeight: 0, backgroundColor: "var(--panel)", outline: "none", flexGrow: 0, flexShrink: 0, flexBasis: "clamp(400px, 42%, 600px)",
    },
    // 나란히 놓기에 좁으면 본문 자리를 덮는다. 닫으면 읽던 자리와 쓰던 글이 그대로 있다.
    cover: { position: "absolute", inset: 0, zIndex: 4 },
    head: { flexShrink: 0, minHeight: 46, paddingInlineStart: "var(--spacing-3)", paddingInlineEnd: 8 },
});
