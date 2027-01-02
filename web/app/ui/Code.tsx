import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { type ElementProps, elementProps } from "./element";
import { textColors } from "./text.stylex";

const styles = stylex.create({
    code: {
        fontFamily: "var(--font-family-code, monospace)", fontSize: "var(--text-code-size, 1em)", lineHeight: "inherit",
        backgroundColor: "var(--color-background-muted, transparent)", paddingInline: "var(--spacing-1, 4px)", paddingBlock: "var(--spacing-0, 0px)",
        borderRadius: "var(--radius-inner, 4px)", overflowWrap: "break-word", wordBreak: "break-word",
    },
    inherit: { fontSize: "inherit", lineHeight: "inherit" },
});

export type CodeProps = ElementProps & { ref?: Ref<HTMLElement>; color?: "primary" | "secondary" | "inherit"; size?: "inherit"; children?: ReactNode };

export function Code({ color = "primary", size, xstyle, className, style, ...props }: CodeProps) {
    return <code {...elementProps("code", { color, size }, stylex.props(styles.code, textColors[color], size && styles.inherit, xstyle), className, style)} {...props} />;
}
