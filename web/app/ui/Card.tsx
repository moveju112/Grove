import * as stylex from "@stylexjs/stylex";
import type { CSSProperties, ReactNode, Ref } from "react";
import { type ElementProps, type SizingProps, elementProps, sizingStyle } from "./element";
import type { SpacingStep } from "./spacing.stylex";

const styles = stylex.create({
    card: { borderRadius: "var(--radius-container)", minWidth: 0, overflow: "clip", padding: "var(--card-padding)" },
    // 테두리 두께만큼 안쪽 여백을 줄여 테두리 없는 카드와 내용 위치를 맞춘다.
    bordered: { borderWidth: 1, borderStyle: "solid", borderColor: "var(--color-border)", padding: "calc(var(--card-padding) - 1px)" },
    raised: { boxShadow: "var(--shadow-low)" },
});
const variants = stylex.create({
    default: { backgroundColor: "var(--color-background-card)" },
    transparent: { backgroundColor: "transparent" },
    muted: { backgroundColor: "var(--color-background-muted)" },
    orange: { backgroundColor: "var(--warn-weak)", color: "var(--text)" },
    yellow: { backgroundColor: "var(--warn-weak)", color: "var(--text)" },
    red: { backgroundColor: "var(--err-weak)", color: "var(--text)" },
});

export type CardVariant = keyof typeof variants;
export type CardProps = ElementProps & SizingProps & {
    ref?: Ref<HTMLDivElement>; variant?: CardVariant; padding?: SpacingStep; elevation?: "none" | "low"; children?: ReactNode;
};

export function Card({ variant = "default", padding = 3, elevation = "none", width, height, maxWidth, minHeight, xstyle, className, style, ...props }: CardProps) {
    const inset = `var(--spacing-${String(padding).replace(".", "-")})`;
    // 카드 끝까지 펼치는 표가 안쪽 여백을 되돌릴 수 있도록 값을 알린다.
    const vars = {
        "--card-padding": inset,
        "--container-padding-inline-start": inset, "--container-padding-inline-end": inset,
        "--container-padding-block-start": inset, "--container-padding-block-end": inset,
    } as CSSProperties;
    const styled = stylex.props(styles.card, variants[variant], variant === "default" && styles.bordered, elevation === "low" && styles.raised, xstyle);
    return <div {...elementProps("card", { variant, elevation }, styled, className, { ...vars, ...sizingStyle({ width, height, maxWidth, minHeight }), ...style })} {...props} />;
}
