import * as stylex from "@stylexjs/stylex";

export const attachmentStyles = stylex.create({
    row: { minWidth: 0, width: "100%" },
    info: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
    name: { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    actions: { flexShrink: 0 },
    strip: { minWidth: 0, maxWidth: "100%", overflowX: "auto", overflowY: "hidden", paddingBlock: 4, flexWrap: "nowrap", overscrollBehaviorX: "contain" },
    tile: { position: "relative", width: 80, flexShrink: 0 },
    inlineTile: { display: "inline-flex", verticalAlign: "middle", maxWidth: "100%" },
    thumbnail: {
        width: 80,
        height: 80,
        minWidth: 80,
        minHeight: 80,
        paddingBlock: 0,
        paddingInline: 0,
        borderWidth: 0,
        boxShadow: "none",
        position: "relative",
        // 흰 배경의 캡처도 대화 바탕과 구분되도록 옅은 테두리를 사진 위에 겹쳐 80px 크기를 유지한다.
        "::after": {
            content: "''", position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none",
            borderWidth: 1, borderStyle: "solid", borderColor: "var(--line-strong)",
        },
        flexShrink: 0,
        overflow: "hidden",
        borderRadius: 8,
        backgroundColor: "var(--panel)",
        color: "var(--muted)",
    },
    counter: { marginInlineEnd: "auto", fontVariantNumeric: "tabular-nums" },
    viewer: { flexGrow: 1, minHeight: 0 },
    // 창 모드도 사진 영역이 남은 높이를 채우도록 높이를 고정한다.
    previewWindow: { height: "min(720px, calc(100dvh - 24px))" },
    // 확대·이동은 imageZoom이 처리하므로 브라우저의 스크롤·핀치 확대를 이 영역에서 끈다.
    stage: { position: "relative", flexGrow: 1, flexBasis: 0, minWidth: 0, minHeight: 64, overflow: "hidden", touchAction: "none", userSelect: "none", outlineStyle: "none" },
    zoomImage: { display: "block", minWidth: 0, minHeight: 0, maxWidth: "100%", maxHeight: "100%", objectFit: "contain", cursor: "zoom-in" },
    arrow: {
        position: "absolute", zIndex: 1, top: "50%", transform: "translateY(-50%)", height: 44, minHeight: 44,
        borderRadius: "50%", color: "white", backgroundColor: { default: "rgba(20, 23, 27, .78)", ":hover": "rgba(20, 23, 27, .92)" },
    },
    left: { left: 8 },
    right: { right: 8 },
    filmstrip: { alignSelf: "center", paddingInline: 4, boxSizing: "border-box" },
    galleryThumb: {
        height: 44, minHeight: 44, minWidth: 56, paddingInline: 0, paddingBlock: 0,
        overflow: "hidden", flexShrink: 0, borderRadius: 6, borderWidth: 0, backgroundColor: "var(--panel)",
    },
    current: { outlineStyle: "solid", outlineWidth: 2, outlineColor: "var(--text)", outlineOffset: 2 },
    thumbImage: { display: "block", width: 56, height: 44, objectFit: "cover" },
    removeImage: { position: "absolute", top: 0, right: 0, zIndex: 1, borderRadius: "50%", backgroundColor: "var(--raised)" },
    image: { display: "block", width: 80, height: 80, objectFit: "cover" },
    player: { display: "block", maxWidth: "100%", maxHeight: "60vh" },
    fileIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", flexShrink: 0, color: "var(--muted)" },
});
