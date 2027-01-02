import * as stylex from "@stylexjs/stylex";

// Astryx가 남아 있는 동안 같은 선언을 쓰면 클래스 이름이 겹쳐 Astryx 부품의 여백 순서가 바뀐다.
// 그래서 변수마다 쓰이지 않는 대체값을 붙여 다른 클래스로 만든다(docs/ai-rules/PITFALLS.md).
export type SpacingStep = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;

export const gaps = stylex.create({
    0: { columnGap: "var(--spacing-0, 0px)", rowGap: "var(--spacing-0, 0px)" },
    0.5: { columnGap: "var(--spacing-0-5, 0px)", rowGap: "var(--spacing-0-5, 0px)" },
    1: { columnGap: "var(--spacing-1, 0px)", rowGap: "var(--spacing-1, 0px)" },
    1.5: { columnGap: "var(--spacing-1-5, 0px)", rowGap: "var(--spacing-1-5, 0px)" },
    2: { columnGap: "var(--spacing-2, 0px)", rowGap: "var(--spacing-2, 0px)" },
    3: { columnGap: "var(--spacing-3, 0px)", rowGap: "var(--spacing-3, 0px)" },
    4: { columnGap: "var(--spacing-4, 0px)", rowGap: "var(--spacing-4, 0px)" },
    5: { columnGap: "var(--spacing-5, 0px)", rowGap: "var(--spacing-5, 0px)" },
    6: { columnGap: "var(--spacing-6, 0px)", rowGap: "var(--spacing-6, 0px)" },
    8: { columnGap: "var(--spacing-8, 0px)", rowGap: "var(--spacing-8, 0px)" },
    10: { columnGap: "var(--spacing-10, 0px)", rowGap: "var(--spacing-10, 0px)" },
});

export const rowGaps = stylex.create({
    0: { rowGap: "var(--spacing-0, 0px)" },
    0.5: { rowGap: "var(--spacing-0-5, 0px)" },
    1: { rowGap: "var(--spacing-1, 0px)" },
    1.5: { rowGap: "var(--spacing-1-5, 0px)" },
    2: { rowGap: "var(--spacing-2, 0px)" },
    3: { rowGap: "var(--spacing-3, 0px)" },
    4: { rowGap: "var(--spacing-4, 0px)" },
    5: { rowGap: "var(--spacing-5, 0px)" },
    6: { rowGap: "var(--spacing-6, 0px)" },
    8: { rowGap: "var(--spacing-8, 0px)" },
    10: { rowGap: "var(--spacing-10, 0px)" },
});

export const columnGaps = stylex.create({
    0: { columnGap: "var(--spacing-0, 0px)" },
    0.5: { columnGap: "var(--spacing-0-5, 0px)" },
    1: { columnGap: "var(--spacing-1, 0px)" },
    1.5: { columnGap: "var(--spacing-1-5, 0px)" },
    2: { columnGap: "var(--spacing-2, 0px)" },
    3: { columnGap: "var(--spacing-3, 0px)" },
    4: { columnGap: "var(--spacing-4, 0px)" },
    5: { columnGap: "var(--spacing-5, 0px)" },
    6: { columnGap: "var(--spacing-6, 0px)" },
    8: { columnGap: "var(--spacing-8, 0px)" },
    10: { columnGap: "var(--spacing-10, 0px)" },
});

export const paddingStart = stylex.create({
    0: { paddingInlineStart: "var(--spacing-0, 0px)" },
    0.5: { paddingInlineStart: "var(--spacing-0-5, 0px)" },
    1: { paddingInlineStart: "var(--spacing-1, 0px)" },
    1.5: { paddingInlineStart: "var(--spacing-1-5, 0px)" },
    2: { paddingInlineStart: "var(--spacing-2, 0px)" },
    3: { paddingInlineStart: "var(--spacing-3, 0px)" },
    4: { paddingInlineStart: "var(--spacing-4, 0px)" },
    5: { paddingInlineStart: "var(--spacing-5, 0px)" },
    6: { paddingInlineStart: "var(--spacing-6, 0px)" },
    8: { paddingInlineStart: "var(--spacing-8, 0px)" },
    10: { paddingInlineStart: "var(--spacing-10, 0px)" },
});

export const paddingEnd = stylex.create({
    0: { paddingInlineEnd: "var(--spacing-0, 0px)" },
    0.5: { paddingInlineEnd: "var(--spacing-0-5, 0px)" },
    1: { paddingInlineEnd: "var(--spacing-1, 0px)" },
    1.5: { paddingInlineEnd: "var(--spacing-1-5, 0px)" },
    2: { paddingInlineEnd: "var(--spacing-2, 0px)" },
    3: { paddingInlineEnd: "var(--spacing-3, 0px)" },
    4: { paddingInlineEnd: "var(--spacing-4, 0px)" },
    5: { paddingInlineEnd: "var(--spacing-5, 0px)" },
    6: { paddingInlineEnd: "var(--spacing-6, 0px)" },
    8: { paddingInlineEnd: "var(--spacing-8, 0px)" },
    10: { paddingInlineEnd: "var(--spacing-10, 0px)" },
});

export const paddingTop = stylex.create({
    0: { paddingBlockStart: "var(--spacing-0, 0px)" },
    0.5: { paddingBlockStart: "var(--spacing-0-5, 0px)" },
    1: { paddingBlockStart: "var(--spacing-1, 0px)" },
    1.5: { paddingBlockStart: "var(--spacing-1-5, 0px)" },
    2: { paddingBlockStart: "var(--spacing-2, 0px)" },
    3: { paddingBlockStart: "var(--spacing-3, 0px)" },
    4: { paddingBlockStart: "var(--spacing-4, 0px)" },
    5: { paddingBlockStart: "var(--spacing-5, 0px)" },
    6: { paddingBlockStart: "var(--spacing-6, 0px)" },
    8: { paddingBlockStart: "var(--spacing-8, 0px)" },
    10: { paddingBlockStart: "var(--spacing-10, 0px)" },
});

export const paddingBottom = stylex.create({
    0: { paddingBlockEnd: "var(--spacing-0, 0px)" },
    0.5: { paddingBlockEnd: "var(--spacing-0-5, 0px)" },
    1: { paddingBlockEnd: "var(--spacing-1, 0px)" },
    1.5: { paddingBlockEnd: "var(--spacing-1-5, 0px)" },
    2: { paddingBlockEnd: "var(--spacing-2, 0px)" },
    3: { paddingBlockEnd: "var(--spacing-3, 0px)" },
    4: { paddingBlockEnd: "var(--spacing-4, 0px)" },
    5: { paddingBlockEnd: "var(--spacing-5, 0px)" },
    6: { paddingBlockEnd: "var(--spacing-6, 0px)" },
    8: { paddingBlockEnd: "var(--spacing-8, 0px)" },
    10: { paddingBlockEnd: "var(--spacing-10, 0px)" },
});
