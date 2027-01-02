import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { type ElementProps, type PaddingProps, type SizingProps, elementProps, paddingStyles, sizingStyle } from "./element";

const styles = stylex.create({
    block: { display: "flex" },
    inline: { display: "inline-flex" },
    center: { alignItems: "center", justifyContent: "center" },
});

export type CenterProps = ElementProps & PaddingProps & SizingProps & { ref?: Ref<HTMLDivElement>; isInline?: boolean; children?: ReactNode };

export function Center({
    isInline = false, padding, paddingInline, paddingInlineStart, paddingInlineEnd, paddingBlock, paddingBlockStart, paddingBlockEnd,
    width, height, maxWidth, minHeight, xstyle, className, style, ...props
}: CenterProps) {
    const styled = stylex.props(isInline ? styles.inline : styles.block, styles.center,
        ...paddingStyles({ padding, paddingInline, paddingInlineStart, paddingInlineEnd, paddingBlock, paddingBlockStart, paddingBlockEnd }), xstyle);
    return <div {...elementProps("center", {}, styled, className, { ...sizingStyle({ width, height, maxWidth, minHeight }), ...style })} {...props} />;
}
