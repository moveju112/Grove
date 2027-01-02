import * as stylex from "@stylexjs/stylex";

// 변수의 대체값은 Astryx 클래스와 겹치지 않게 하려는 것이다(spacing.stylex.ts 참고).
export const textColors = stylex.create({
    primary: { color: "var(--color-text-primary, currentColor)" },
    secondary: { color: "var(--color-text-secondary, currentColor)" },
    disabled: { color: "var(--color-text-disabled, currentColor)" },
    accent: { color: "var(--color-text-accent, currentColor)" },
    inherit: { color: "inherit" },
    brand: { color: "var(--brand)" },
    error: { color: "var(--err)" },
    warning: { color: "var(--warn)" },
});

export const textTypes = stylex.create({
    "body": { fontSize: "var(--text-body-size, 1em)", lineHeight: "var(--text-body-leading, inherit)", fontWeight: "var(--text-body-weight, 400)" },
    "large": { fontSize: "var(--text-large-size, 1em)", lineHeight: "var(--text-large-leading, inherit)", fontWeight: "var(--text-large-weight, 400)" },
    "label": { fontSize: "var(--text-label-size, 1em)", lineHeight: "var(--text-label-leading, inherit)", fontWeight: "var(--text-label-weight, 400)" },
    "supporting": { fontSize: "var(--text-supporting-size, 1em)", lineHeight: "var(--text-supporting-leading, inherit)", fontWeight: "var(--text-supporting-weight, 400)" },
    "code": { fontSize: "var(--text-code-size, 1em)", lineHeight: "var(--text-code-leading, inherit)", fontWeight: "var(--text-code-weight, 400)", fontFamily: "var(--font-family-code, monospace)" },
    "display-1": { fontSize: "var(--text-display-1-size, 1em)", lineHeight: "var(--text-display-1-leading, inherit)", fontWeight: "var(--text-display-1-weight, 400)" },
    "display-2": { fontSize: "var(--text-display-2-size, 1em)", lineHeight: "var(--text-display-2-leading, inherit)", fontWeight: "var(--text-display-2-weight, 400)" },
    "display-3": { fontSize: "var(--text-display-3-size, 1em)", lineHeight: "var(--text-display-3-leading, inherit)", fontWeight: "var(--text-display-3-weight, 400)" },
    inherit: { fontSize: "inherit", lineHeight: "inherit", fontWeight: "inherit" },
});

export const headingLevels = stylex.create({
    1: { fontSize: "var(--text-heading-1-size, 1em)", lineHeight: "var(--text-heading-1-leading, inherit)", fontWeight: "var(--text-heading-1-weight, 600)" },
    2: { fontSize: "var(--text-heading-2-size, 1em)", lineHeight: "var(--text-heading-2-leading, inherit)", fontWeight: "var(--text-heading-2-weight, 600)" },
    3: { fontSize: "var(--text-heading-3-size, 1em)", lineHeight: "var(--text-heading-3-leading, inherit)", fontWeight: "var(--text-heading-3-weight, 600)" },
    4: { fontSize: "var(--text-heading-4-size, 1em)", lineHeight: "var(--text-heading-4-leading, inherit)", fontWeight: "var(--text-heading-4-weight, 600)" },
    5: { fontSize: "var(--text-heading-5-size, 1em)", lineHeight: "var(--text-heading-5-leading, inherit)", fontWeight: "var(--text-heading-5-weight, 600)" },
    6: { fontSize: "var(--text-heading-6-size, 1em)", lineHeight: "var(--text-heading-6-leading, inherit)", fontWeight: "var(--text-heading-6-weight, 600)" },
});

// 영역 제목. 단계와 무관하게 크기가 같다.
export const headingTypes = stylex.create({
    panel: { margin: 0, fontSize: "14px", lineHeight: "20px", fontWeight: 500 },
    navigation: { margin: 0, fontSize: "12px", lineHeight: "18px", fontWeight: 500 },
});

export const textSizes = stylex.create({
    xsm: { fontSize: "var(--font-size-xs, 1em)" },
    sm: { fontSize: "var(--font-size-sm, 1em)" },
    base: { fontSize: "var(--font-size-base, 1em)" },
    lg: { fontSize: "var(--font-size-lg, 1em)" },
    xl: { fontSize: "var(--font-size-xl, 1em)" },
});

export const textWeights = stylex.create({
    normal: { fontWeight: "var(--font-weight-normal, 400)" },
    medium: { fontWeight: "var(--font-weight-medium, 500)" },
    semibold: { fontWeight: "var(--font-weight-semibold, 600)" },
    bold: { fontWeight: "var(--font-weight-bold, 700)" },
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
