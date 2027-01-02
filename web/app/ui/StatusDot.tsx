import * as stylex from "@stylexjs/stylex";
import type { Ref } from "react";
import { type ElementProps, elementProps } from "./element";

const styles = stylex.create({ dot: { display: "inline-flex", flexShrink: 0, width: 8, height: 8, borderRadius: "50%" } });
const tones = stylex.create({
    success: { backgroundColor: "var(--color-icon-success)" },
    warning: { backgroundColor: "var(--color-icon-warning)" },
    error: { backgroundColor: "var(--color-icon-error)" },
    accent: { backgroundColor: "var(--color-accent)" },
    neutral: { backgroundColor: "var(--color-icon-secondary)" },
});

export type StatusDotProps = ElementProps & { ref?: Ref<HTMLSpanElement>; variant: keyof typeof tones; label: string };

export function StatusDot({ variant, label, xstyle, className, style, ...props }: StatusDotProps) {
    return <span role="img" aria-label={label} {...elementProps("status-dot", { variant }, stylex.props(styles.dot, tones[variant], xstyle), className, style)} {...props} />;
}
