import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { type ElementProps, elementProps } from "./element";

const styles = stylex.create({
    badge: {
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "var(--spacing-1)", boxSizing: "border-box",
        height: "var(--spacing-5)", minHeight: "1lh", minWidth: 0, maxWidth: "100%", paddingBlock: 0, paddingInline: "var(--spacing-2)",
        borderRadius: "var(--radius-full)", fontSize: "var(--text-supporting-size)", lineHeight: "var(--text-supporting-leading)",
        fontWeight: "var(--font-weight-medium)", whiteSpace: "nowrap",
    },
    label: { overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, unicodeBidi: "isolate" },
});
const tones = stylex.create({
    neutral: { backgroundColor: "var(--color-background-gray)", color: "var(--color-text-gray)" },
    warning: { backgroundColor: "var(--color-warning)", color: "var(--color-on-warning)" },
    error: { backgroundColor: "var(--color-error)", color: "var(--color-on-error)" },
});

export type BadgeProps = ElementProps & { ref?: Ref<HTMLSpanElement>; variant?: keyof typeof tones; label: ReactNode };

/** 좁아서 잘릴 수 있는 이름은 가리키면 전체를 보여 준다. */
export function Badge({ variant = "neutral", label, xstyle, className, style, ...props }: BadgeProps) {
    return <span {...elementProps("badge", { variant }, stylex.props(styles.badge, tones[variant], xstyle), className, style)}
        title={typeof label === "string" && label ? label : undefined} {...props}>
        <span {...stylex.props(styles.label)}>{label}</span>
    </span>;
}
