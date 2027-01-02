import * as stylex from "@stylexjs/stylex";
import type { ElementType, ReactNode, Ref } from "react";
import type { ElementProps } from "./element";

const styles = stylex.create({
    hidden: {
        position: "absolute", insetBlockStart: 0, insetInlineStart: 0, width: 1, height: 1, margin: -1, padding: 0,
        overflow: "hidden", clip: "rect(0, 0, 0, 0)", whiteSpace: "nowrap", borderStyle: "none", pointerEvents: "none", userSelect: "none",
    },
});

/** 화면에는 보이지 않고 보조 기술만 읽는 글. 모양은 바꿀 수 없다. */
export function VisuallyHidden({ as: Element = "span", ...props }: Omit<ElementProps, "xstyle" | "className" | "style"> & { as?: ElementType; ref?: Ref<any>; children?: ReactNode }) {
    return <Element {...props} {...stylex.props(styles.hidden)} />;
}
