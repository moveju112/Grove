import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { type ElementProps, type SizingProps, elementProps, sizingStyle } from "./element";
import { type SpacingStep, columnGaps, gaps, rowGaps } from "./spacing.stylex";

const styles = stylex.create({
    grid: { display: "grid" },
    // 변수로 넘겨야 호출부의 xstyle과 미디어 조건이 열 구성을 덮을 수 있다.
    columns: (value: string) => ({ gridTemplateColumns: value }),
    span: { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0, height: "100%" },
});
const aligns = stylex.create({
    start: { alignItems: "start" },
    center: { alignItems: "center" },
    end: { alignItems: "end" },
    stretch: { alignItems: "stretch" },
});

export type GridProps = ElementProps & SizingProps & {
    ref?: Ref<HTMLDivElement>;
    /** 열 수, 또는 열의 최소 폭과 최대 개수. */
    columns?: number | { minWidth: number; max?: number; repeat?: "fill" | "fit" };
    gap?: SpacingStep;
    rowGap?: SpacingStep;
    columnGap?: SpacingStep;
    align?: keyof typeof aligns;
    children?: ReactNode;
};

export function gridTracks(columns: GridProps["columns"], gap?: SpacingStep) {
    if (typeof columns === "number") return `repeat(${columns}, 1fr)`;
    if (!columns) return "1fr";
    const { minWidth, max, repeat = "fill" } = columns;
    const space = gap === undefined ? "0px" : `var(--spacing-${String(gap).replace(".", "-")})`;
    const least = max ? `min(100%, max(${minWidth}px, calc((100% - ${max - 1} * ${space}) / ${max})))` : `${minWidth}px`;
    return `repeat(auto-${repeat}, minmax(${least}, 1fr))`;
}

export function Grid({ columns, gap, rowGap, columnGap, align, width, height, maxWidth, minHeight, xstyle, className, style, ...props }: GridProps) {
    const styled = stylex.props(
        styles.grid, styles.columns(gridTracks(columns, columnGap ?? gap)),
        gap != null && gaps[gap], rowGap != null && rowGaps[rowGap], columnGap != null && columnGaps[columnGap], align && aligns[align], xstyle,
    );
    return <div {...elementProps("grid", { columns: typeof columns === "number" ? columns : undefined, gap, align }, styled, className, { ...style, ...sizingStyle({ width, height, maxWidth, minHeight }) })} {...props} />;
}

/** 여러 열을 차지하는 칸. */
export function GridSpan({ columns, xstyle, className, style, ...props }: ElementProps & { columns?: number | "full"; ref?: Ref<HTMLDivElement>; children?: ReactNode }) {
    return <div {...elementProps("grid-span", {}, stylex.props(styles.span, xstyle), className,
        { ...style, ...(columns !== undefined && { gridColumn: columns === "full" ? "1 / -1" : `span ${columns}` }) })} {...props} />;
}
