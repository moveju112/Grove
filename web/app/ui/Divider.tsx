import * as stylex from "@stylexjs/stylex";
import type { Ref } from "react";
import { type ElementProps, elementProps } from "./element";

const styles = stylex.create({
    horizontal: { display: "flex", alignItems: "center", width: "100%" },
    vertical: { display: "inline-flex", flexDirection: "column", alignItems: "center", height: "100%" },
    line: { flexGrow: 1, backgroundColor: "var(--color-border)" },
    horizontalLine: { height: 1 },
    verticalLine: { width: 1 },
});

export type DividerProps = ElementProps & { ref?: Ref<HTMLDivElement>; orientation?: "horizontal" | "vertical" };

export function Divider({ orientation = "horizontal", xstyle, className, style, ...props }: DividerProps) {
    return <div {...props} role="separator" aria-orientation={orientation} {...elementProps("divider", { orientation }, stylex.props(styles[orientation], xstyle), className, style)}>
        <div {...stylex.props(styles.line, orientation === "horizontal" ? styles.horizontalLine : styles.verticalLine)} />
    </div>;
}
