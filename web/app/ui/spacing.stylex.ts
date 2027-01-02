import * as stylex from "@stylexjs/stylex";

export type SpacingStep = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;

export const gaps = stylex.create({
    0: { columnGap: "var(--spacing-0)", rowGap: "var(--spacing-0)" },
    0.5: { columnGap: "var(--spacing-0-5)", rowGap: "var(--spacing-0-5)" },
    1: { columnGap: "var(--spacing-1)", rowGap: "var(--spacing-1)" },
    1.5: { columnGap: "var(--spacing-1-5)", rowGap: "var(--spacing-1-5)" },
    2: { columnGap: "var(--spacing-2)", rowGap: "var(--spacing-2)" },
    3: { columnGap: "var(--spacing-3)", rowGap: "var(--spacing-3)" },
    4: { columnGap: "var(--spacing-4)", rowGap: "var(--spacing-4)" },
    5: { columnGap: "var(--spacing-5)", rowGap: "var(--spacing-5)" },
    6: { columnGap: "var(--spacing-6)", rowGap: "var(--spacing-6)" },
    8: { columnGap: "var(--spacing-8)", rowGap: "var(--spacing-8)" },
    10: { columnGap: "var(--spacing-10)", rowGap: "var(--spacing-10)" },
});

export const rowGaps = stylex.create({
    0: { rowGap: "var(--spacing-0)" },
    0.5: { rowGap: "var(--spacing-0-5)" },
    1: { rowGap: "var(--spacing-1)" },
    1.5: { rowGap: "var(--spacing-1-5)" },
    2: { rowGap: "var(--spacing-2)" },
    3: { rowGap: "var(--spacing-3)" },
    4: { rowGap: "var(--spacing-4)" },
    5: { rowGap: "var(--spacing-5)" },
    6: { rowGap: "var(--spacing-6)" },
    8: { rowGap: "var(--spacing-8)" },
    10: { rowGap: "var(--spacing-10)" },
});

export const columnGaps = stylex.create({
    0: { columnGap: "var(--spacing-0)" },
    0.5: { columnGap: "var(--spacing-0-5)" },
    1: { columnGap: "var(--spacing-1)" },
    1.5: { columnGap: "var(--spacing-1-5)" },
    2: { columnGap: "var(--spacing-2)" },
    3: { columnGap: "var(--spacing-3)" },
    4: { columnGap: "var(--spacing-4)" },
    5: { columnGap: "var(--spacing-5)" },
    6: { columnGap: "var(--spacing-6)" },
    8: { columnGap: "var(--spacing-8)" },
    10: { columnGap: "var(--spacing-10)" },
});

export const paddingStart = stylex.create({
    0: { paddingInlineStart: "var(--spacing-0)" },
    0.5: { paddingInlineStart: "var(--spacing-0-5)" },
    1: { paddingInlineStart: "var(--spacing-1)" },
    1.5: { paddingInlineStart: "var(--spacing-1-5)" },
    2: { paddingInlineStart: "var(--spacing-2)" },
    3: { paddingInlineStart: "var(--spacing-3)" },
    4: { paddingInlineStart: "var(--spacing-4)" },
    5: { paddingInlineStart: "var(--spacing-5)" },
    6: { paddingInlineStart: "var(--spacing-6)" },
    8: { paddingInlineStart: "var(--spacing-8)" },
    10: { paddingInlineStart: "var(--spacing-10)" },
});

export const paddingEnd = stylex.create({
    0: { paddingInlineEnd: "var(--spacing-0)" },
    0.5: { paddingInlineEnd: "var(--spacing-0-5)" },
    1: { paddingInlineEnd: "var(--spacing-1)" },
    1.5: { paddingInlineEnd: "var(--spacing-1-5)" },
    2: { paddingInlineEnd: "var(--spacing-2)" },
    3: { paddingInlineEnd: "var(--spacing-3)" },
    4: { paddingInlineEnd: "var(--spacing-4)" },
    5: { paddingInlineEnd: "var(--spacing-5)" },
    6: { paddingInlineEnd: "var(--spacing-6)" },
    8: { paddingInlineEnd: "var(--spacing-8)" },
    10: { paddingInlineEnd: "var(--spacing-10)" },
});

export const paddingTop = stylex.create({
    0: { paddingBlockStart: "var(--spacing-0)" },
    0.5: { paddingBlockStart: "var(--spacing-0-5)" },
    1: { paddingBlockStart: "var(--spacing-1)" },
    1.5: { paddingBlockStart: "var(--spacing-1-5)" },
    2: { paddingBlockStart: "var(--spacing-2)" },
    3: { paddingBlockStart: "var(--spacing-3)" },
    4: { paddingBlockStart: "var(--spacing-4)" },
    5: { paddingBlockStart: "var(--spacing-5)" },
    6: { paddingBlockStart: "var(--spacing-6)" },
    8: { paddingBlockStart: "var(--spacing-8)" },
    10: { paddingBlockStart: "var(--spacing-10)" },
});

export const paddingBottom = stylex.create({
    0: { paddingBlockEnd: "var(--spacing-0)" },
    0.5: { paddingBlockEnd: "var(--spacing-0-5)" },
    1: { paddingBlockEnd: "var(--spacing-1)" },
    1.5: { paddingBlockEnd: "var(--spacing-1-5)" },
    2: { paddingBlockEnd: "var(--spacing-2)" },
    3: { paddingBlockEnd: "var(--spacing-3)" },
    4: { paddingBlockEnd: "var(--spacing-4)" },
    5: { paddingBlockEnd: "var(--spacing-5)" },
    6: { paddingBlockEnd: "var(--spacing-6)" },
    8: { paddingBlockEnd: "var(--spacing-8)" },
    10: { paddingBlockEnd: "var(--spacing-10)" },
});
