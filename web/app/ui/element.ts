import type { StyleXStyles } from "@stylexjs/stylex";
import type { CSSProperties, HTMLAttributes } from "react";
import { type SpacingStep, paddingBottom, paddingEnd, paddingStart, paddingTop } from "./spacing.stylex";

/** 화면 부품이 함께 받는 속성. native title 대신 HintText를 쓰도록 title은 받지 않는다. */
export type ElementProps = Omit<HTMLAttributes<HTMLElement>, "title" | "color"> & { xstyle?: StyleXStyles };

export type SizeValue = number | string;
export type SizingProps = { width?: SizeValue; height?: SizeValue; maxWidth?: SizeValue; minHeight?: SizeValue };
export type PaddingProps = {
    padding?: SpacingStep;
    paddingInline?: SpacingStep;
    paddingInlineStart?: SpacingStep;
    paddingInlineEnd?: SpacingStep;
    paddingBlock?: SpacingStep;
    paddingBlockStart?: SpacingStep;
    paddingBlockEnd?: SpacingStep;
};

/** 가장 구체적인 값이 이긴다: 한쪽 → 축 → 전체. */
export function paddingStyles({ padding, paddingInline = padding, paddingBlock = padding, ...edge }: PaddingProps) {
    const start = edge.paddingInlineStart ?? paddingInline, end = edge.paddingInlineEnd ?? paddingInline;
    const top = edge.paddingBlockStart ?? paddingBlock, bottom = edge.paddingBlockEnd ?? paddingBlock;
    return [
        start != null && paddingStart[start], end != null && paddingEnd[end],
        top != null && paddingTop[top], bottom != null && paddingBottom[bottom],
    ];
}

/** 정하지 않은 크기는 빼서 xstyle의 크기를 덮지 않는다. */
export function sizingStyle({ width, height, maxWidth, minHeight }: SizingProps): CSSProperties {
    return {
        ...(width != null && { width }), ...(height != null && { height }),
        ...(maxWidth != null && { maxWidth }), ...(minHeight != null && { minHeight }),
    };
}

type Styled = { className?: string; style?: CSSProperties };

/** 테마와 시험이 찾는 이름·상태 속성을 StyleX 결과, 호출부 클래스와 합친다. */
export function elementProps(name: string, state: Record<string, string | number | undefined>, styled: Styled, className?: string, style?: CSSProperties) {
    const data: Record<`data-${string}`, string> = {};
    for (const [key, value] of Object.entries(state)) if (value != null) data[`data-${key}`] = String(value);
    return { ...data, ...styled, className: [`astryx-${name}`, styled.className, className].filter(Boolean).join(" "), style: { ...styled.style, ...style } };
}
