import * as stylex from "@stylexjs/stylex";
import { useId } from "react";
import { FieldLabel } from "./Field";
import { DrawnIcon, signs } from "./Icon";

const styles = stylex.create({
    row: { display: "flex", alignItems: "center", gap: "var(--spacing-2)" },
    control: {
        position: "relative", display: "flex", flexShrink: 0, width: 24, height: 24, borderRadius: "var(--radius-inner)",
        "--hover-tint": { default: "0%", ":hover": { default: null, "@media (hover: hover)": "15%" } },
        outline: { default: "none", ":has(:focus-visible)": "2px solid var(--focus)" }, outlineOffset: 1,
    },
    input: { position: "absolute", inset: 0, zIndex: 1, width: "100%", height: "100%", margin: 0, opacity: 0, cursor: "pointer" },
    box: {
        width: "100%", height: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "inherit",
        borderWidth: 1, borderStyle: "solid", borderColor: "color-mix(in srgb, var(--color-border-emphasized), var(--color-tint-hover) var(--hover-tint))",
        backgroundColor: "color-mix(in srgb, var(--color-background-surface), var(--color-tint-hover) calc(var(--hover-tint) / 3))",
        transitionProperty: "background-color, border-color", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-fast)", "@media (prefers-reduced-motion: reduce)": "0s" },
    },
    checked: {
        color: "var(--color-on-accent)", borderColor: "color-mix(in srgb, var(--color-accent), var(--color-tint-hover) var(--hover-tint))",
        backgroundColor: "color-mix(in srgb, var(--color-accent), var(--color-tint-hover) var(--hover-tint))",
    },
});

export function Checkbox({ label, value, onChange }: { label: string; value: boolean; onChange: (checked: boolean) => void }) {
    const id = useId();
    return <div {...stylex.props(styles.row)}>
        <div {...stylex.props(styles.control)}>
            <input id={id} type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} {...stylex.props(styles.input)} />
            <span aria-hidden="true" {...stylex.props(styles.box, value && styles.checked)}>{value && <DrawnIcon glyph={signs.check} size={16} />}</span>
        </div>
        <FieldLabel inputId={id} label={label} />
    </div>;
}
