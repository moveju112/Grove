import * as stylex from "@stylexjs/stylex";
import { type ReactNode, useId, useState } from "react";
import { elementProps } from "./element";
import { DrawnIcon, signs } from "./Icon";

const styles = stylex.create({
    root: { width: "100%" },
    trigger: {
        boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: 0, borderWidth: 0, borderStyle: "none",
        backgroundColor: { default: "transparent", ":active": "var(--color-overlay-pressed)" }, cursor: "pointer", textAlign: "start",
        fontFamily: "var(--font-family-body)", fontSize: "var(--text-large-size)", fontWeight: "var(--font-weight-semibold)", color: "var(--color-text-primary)",
    },
    label: { flexGrow: 1, textBoxEdge: "cap alphabetic", textBoxTrim: "trim-both" },
    chevron: {
        color: "var(--color-icon-secondary)", transitionProperty: "transform", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)",
        width: "var(--text-large-size)", height: "var(--text-large-size)",
    },
    chevronOpen: { transform: "rotate(180deg)" },
    content: {
        paddingBlockStart: "var(--spacing-1)", fontFamily: "var(--font-family-body)", fontSize: "var(--text-body-size)", fontWeight: "var(--text-body-weight)",
        lineHeight: "var(--text-body-leading)", color: "var(--color-text-primary)",
    },
});

/** 눌러서 펼치는 구역. 처음에는 접혀 있고, 접어도 내용은 유지한다. */
export function Collapsible({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
    const id = useId();
    const [open, setOpen] = useState(false);
    return <div {...elementProps("collapsible", {}, stylex.props(styles.root))}>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} {...stylex.props(styles.trigger)}>
            <span {...stylex.props(styles.label)}>{trigger}</span>
            <DrawnIcon glyph={signs.chevronDown} xstyle={[styles.chevron, open && styles.chevronOpen]} />
        </button>
        <div id={id} hidden={!open} {...stylex.props(styles.content)}>{children}</div>
    </div>;
}
