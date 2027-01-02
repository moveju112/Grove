import * as stylex from "@stylexjs/stylex";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { useId, useRef } from "react";
import { type SizeValue, elementProps } from "./element";
import { FieldLabel, type FieldLabelProps } from "./Field";
import { VisuallyHidden } from "./VisuallyHidden";

const styles = stylex.create({
    row: { display: "flex", alignItems: "center", gap: "var(--spacing-2)" },
    labelHidden: { gap: 0 },
    spread: { justifyContent: "space-between", width: "100%" },
    width: (width: SizeValue) => ({ width }),
    label: { display: "flex", flexDirection: "column", justifyContent: "center", minHeight: 20 },
    control: {
        position: "relative", display: "flex", flexShrink: 0, width: 32, height: 20, borderRadius: "var(--radius-full)", isolation: "isolate",
        "--hover-tint": { default: "0%", ":hover": { default: null, "@media (hover: hover)": "15%" } },
        outline: { default: "none", ":has(:focus-visible)": "2px solid var(--focus)" }, outlineOffset: 1,
    },
    input: { position: "absolute", inset: 0, zIndex: 1, width: "100%", height: "100%", margin: 0, opacity: 0, cursor: { default: "pointer", ":is(:disabled,[aria-disabled=\"true\"])": "default" } },
    track: {
        width: "100%", height: "100%", padding: 2, boxSizing: "border-box", display: "flex", alignItems: "center", borderRadius: "inherit",
        backgroundColor: "color-mix(in srgb, var(--color-border-emphasized), var(--color-tint-hover) calc(var(--hover-tint) / 3))",
        borderWidth: { default: 0, "@media (forced-colors: active)": 1 }, borderStyle: "solid",
        transitionProperty: "background-color", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-fast)", "@media (prefers-reduced-motion: reduce)": "0s" },
    },
    trackOn: { backgroundColor: "color-mix(in srgb, var(--color-accent), var(--color-tint-hover) var(--hover-tint))" },
    disabled: { opacity: 0.5 },
    thumb: {
        width: 14, height: 14, borderRadius: "inherit", backgroundColor: { default: "var(--color-background-surface)", "@media (forced-colors: active)": "CanvasText" },
        transitionProperty: "transform, width, height", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-fast)", "@media (prefers-reduced-motion: reduce)": "0s" },
    },
    thumbOn: { width: 16, height: 16, transform: "translateX(12px)" },
});

export type SwitchProps = FieldLabelProps & {
    value: boolean;
    onChange: (on: boolean) => void;
    width?: SizeValue;
    /** 이름을 앞에, 스위치를 줄 끝에 둔다. */
    isSpread?: boolean;
    disabledMessage?: string;
};

export function Switch({ value, onChange, width, isSpread = false, disabledMessage, ...label }: SwitchProps) {
    const id = useId();
    const anchor = useRef<HTMLDivElement>(null);
    const reason = label.isDisabled ? disabledMessage : undefined;
    const name = <div {...stylex.props(styles.label)}><FieldLabel inputId={id} {...label} /></div>;
    return <div {...stylex.props(styles.row, label.isLabelHidden && styles.labelHidden, isSpread && styles.spread, width != null && styles.width(width))}>
        {isSpread && name}
        <div ref={anchor} {...stylex.props(styles.control)}>
            <input id={id} type="checkbox" role="switch" checked={value} aria-describedby={reason && `${id}-reason`}
                // 막힌 이유가 있으면 키보드로도 읽을 수 있게 초점은 받는다.
                disabled={label.isDisabled && !reason} aria-disabled={label.isDisabled || undefined} onChange={(event) => { if (!label.isDisabled) onChange(event.target.checked); }} {...stylex.props(styles.input)} />
            <div aria-hidden="true" {...elementProps("switch", {}, stylex.props(styles.track, value && styles.trackOn, label.isDisabled && styles.disabled))}>
                <div {...elementProps("switch-thumb", {}, stylex.props(styles.thumb, value && styles.thumbOn))} />
            </div>
        </div>
        {!isSpread && name}
        {reason && <><VisuallyHidden id={`${id}-reason`}>{reason}</VisuallyHidden><Tooltip anchorRef={anchor} content={reason} hasHoverIndication={false} focusTrigger="always" /></>}
    </div>;
}
