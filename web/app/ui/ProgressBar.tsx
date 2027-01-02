import * as stylex from "@stylexjs/stylex";
import { type Ref, useId } from "react";
import { type ElementProps, elementProps } from "./element";
import { VisuallyHidden } from "./VisuallyHidden";

const slide = stylex.keyframes({ from: { transform: "translateX(-100%)" }, to: { transform: "translateX(250%)" } });
const pulse = stylex.keyframes({ from: { opacity: 1 }, to: { opacity: 0.4 } });
const styles = stylex.create({
    bar: { display: "flex", flexDirection: "column", gap: "var(--spacing-1)", width: "100%", minWidth: 48 },
    label: { fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)", fontWeight: "var(--font-weight-medium)", color: "var(--color-text-primary)" },
    track: { width: "100%", height: 8, overflow: "hidden", borderRadius: "var(--radius-full)", backgroundColor: "var(--color-border-emphasized)" },
    fill: {
        width: "100%", height: "100%", borderRadius: "var(--radius-full)", forcedColorAdjust: "none",
        transitionProperty: "transform", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-medium)", "@media (prefers-reduced-motion: reduce)": "0s" },
    },
    // 끝을 모르는 진행. 모션 줄이기에서는 움직이지 않고 밝기만 바꾼다.
    endless: {
        height: "100%", borderRadius: "var(--radius-full)", width: { default: "40%", "@media (prefers-reduced-motion: reduce)": "100%" },
        animationName: { default: slide, "@media (prefers-reduced-motion: reduce)": pulse }, animationDuration: "1.5s",
        animationTimingFunction: "ease-in-out", animationIterationCount: "infinite",
        animationDirection: { default: null, "@media (prefers-reduced-motion: reduce)": "alternate" },
    },
});
const tones = stylex.create({
    accent: { backgroundColor: "var(--color-accent)" },
    neutral: { backgroundColor: "var(--color-text-disabled)" },
    warning: { backgroundColor: "var(--color-warning)" },
    error: { backgroundColor: "var(--color-error)" },
});

export type ProgressBarProps = ElementProps & {
    ref?: Ref<HTMLDivElement>; label: string; isLabelHidden?: boolean; value?: number; max?: number; variant?: keyof typeof tones; isIndeterminate?: boolean;
};

export function ProgressBar({ label, isLabelHidden = false, value = 0, max = 100, variant = "accent", isIndeterminate = false, xstyle, className, style, ...props }: ProgressBarProps) {
    const id = useId();
    const limit = Number.isFinite(max) ? max : 0;
    const now = Math.min(Math.max(0, Number.isFinite(value) ? value : 0), limit);
    const percent = limit > 0 ? (now / limit) * 100 : 0;
    const amount = isIndeterminate ? undefined : { "aria-valuenow": now, "aria-valuemin": 0, "aria-valuemax": limit, "aria-valuetext": `${Math.round(percent)}%` };
    return <div {...elementProps("progress-bar", { variant }, stylex.props(styles.bar, xstyle), className, style)} {...props}>
        {isLabelHidden ? <VisuallyHidden id={id}>{label}</VisuallyHidden> : <span id={id} {...stylex.props(styles.label)}>{label}</span>}
        <div role="progressbar" aria-labelledby={id} {...amount} {...elementProps("progress-bar-track", {}, stylex.props(styles.track))}>
            <div {...elementProps("progress-bar-fill", { variant }, stylex.props(isIndeterminate ? styles.endless : styles.fill, tones[variant]), undefined,
                isIndeterminate ? undefined : { transform: `translateX(${percent - 100}%)` })} />
        </div>
    </div>;
}
