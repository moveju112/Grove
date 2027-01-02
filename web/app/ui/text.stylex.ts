import * as stylex from "@stylexjs/stylex";

export const textColors = stylex.create({
    primary: { color: "var(--color-text-primary)" },
    secondary: { color: "var(--color-text-secondary)" },
    disabled: { color: "var(--color-text-disabled)" },
    accent: { color: "var(--color-text-accent)" },
    inherit: { color: "inherit" },
    brand: { color: "var(--brand)" },
    error: { color: "var(--err)" },
    warning: { color: "var(--warn)" },
});

export const textTypes = stylex.create({
    "body": { fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)", fontWeight: "var(--text-body-weight)" },
    "large": { fontSize: "var(--text-large-size)", lineHeight: "var(--text-large-leading)", fontWeight: "var(--text-large-weight)" },
    "label": { fontSize: "var(--text-label-size)", lineHeight: "var(--text-label-leading)", fontWeight: "var(--text-label-weight)" },
    "supporting": { fontSize: "var(--text-supporting-size)", lineHeight: "var(--text-supporting-leading)", fontWeight: "var(--text-supporting-weight)" },
    "code": { fontSize: "var(--text-code-size)", lineHeight: "var(--text-code-leading)", fontWeight: "var(--text-code-weight)", fontFamily: "var(--font-family-code)" },
    "display-1": { fontSize: "var(--text-display-1-size)", lineHeight: "var(--text-display-1-leading)", fontWeight: "var(--text-display-1-weight)" },
    "display-2": { fontSize: "var(--text-display-2-size)", lineHeight: "var(--text-display-2-leading)", fontWeight: "var(--text-display-2-weight)" },
    "display-3": { fontSize: "var(--text-display-3-size)", lineHeight: "var(--text-display-3-leading)", fontWeight: "var(--text-display-3-weight)" },
    inherit: { fontSize: "inherit", lineHeight: "inherit", fontWeight: "inherit" },
});

export const headingLevels = stylex.create({
    1: { fontSize: "var(--text-heading-1-size)", lineHeight: "var(--text-heading-1-leading)", fontWeight: "var(--text-heading-1-weight)" },
    2: { fontSize: "var(--text-heading-2-size)", lineHeight: "var(--text-heading-2-leading)", fontWeight: "var(--text-heading-2-weight)" },
    3: { fontSize: "var(--text-heading-3-size)", lineHeight: "var(--text-heading-3-leading)", fontWeight: "var(--text-heading-3-weight)" },
    4: { fontSize: "var(--text-heading-4-size)", lineHeight: "var(--text-heading-4-leading)", fontWeight: "var(--text-heading-4-weight)" },
    5: { fontSize: "var(--text-heading-5-size)", lineHeight: "var(--text-heading-5-leading)", fontWeight: "var(--text-heading-5-weight)" },
    6: { fontSize: "var(--text-heading-6-size)", lineHeight: "var(--text-heading-6-leading)", fontWeight: "var(--text-heading-6-weight)" },
});

// 영역 제목. 단계와 무관하게 크기가 같다.
export const headingTypes = stylex.create({
    panel: { margin: 0, fontSize: "14px", lineHeight: "20px", fontWeight: 500 },
    navigation: { margin: 0, fontSize: "12px", lineHeight: "18px", fontWeight: 500 },
});

export const textSizes = stylex.create({
    xsm: { fontSize: "var(--font-size-xs)" },
    sm: { fontSize: "var(--font-size-sm)" },
    base: { fontSize: "var(--font-size-base)" },
    lg: { fontSize: "var(--font-size-lg)" },
    xl: { fontSize: "var(--font-size-xl)" },
});

export const textWeights = stylex.create({
    normal: { fontWeight: "var(--font-weight-normal)" },
    medium: { fontWeight: "var(--font-weight-medium)" },
    semibold: { fontWeight: "var(--font-weight-semibold)" },
    bold: { fontWeight: "var(--font-weight-bold)" },
});

// 긴 주소·ID도 줄을 바꿔 가로 스크롤을 만들지 않는다. 배너처럼 감싼 쪽이 더 강한 줄바꿈을 정할 수 있다.
export const textDisplays = stylex.create({
    inline: { display: "inline", overflowWrap: "var(--_astryx-text-overflow-wrap, break-word)" },
    block: { display: "block", overflowWrap: "var(--_astryx-text-overflow-wrap, break-word)" },
});

export const textClamps = stylex.create({
    one: { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    many: { display: "-webkit-box", overflow: "hidden", WebkitBoxOrient: "vertical" },
});

export const textBreaks = stylex.create({
    "break-word": { wordBreak: "normal", overflowWrap: "break-word" },
    "break-all": { wordBreak: "break-all" },
});

export const textWraps = stylex.create({
    wrap: { textWrap: "wrap" },
    nowrap: { textWrap: "nowrap" },
    balance: { textWrap: "balance" },
    pretty: { textWrap: "pretty" },
});

export const textExtras = stylex.create({
    tabular: { fontVariantNumeric: "tabular-nums" },
    start: { textAlign: "start" },
    center: { textAlign: "center" },
    end: { textAlign: "end" },
    tooltip: { maxWidth: "300px", wordBreak: "break-word" },
});
