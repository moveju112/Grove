import * as stylex from "@stylexjs/stylex";
import { type Ref, useCallback, useState } from "react";
import { type ElementProps, type SizingProps, elementProps, sizingStyle } from "./element";
import { watchOverflow } from "./overflow";

const styles = stylex.create({
    viewport: {
        boxSizing: "border-box", maxWidth: "100%", maxHeight: "100%",
        scrollbarColor: { default: "var(--color-neutral) transparent", "@media (pointer: coarse)": "auto", "@media (forced-colors: active)": "auto" },
    },
    content: { boxSizing: "border-box", minWidth: "100%", minHeight: "100%" },
    wide: { width: "max-content" },
});
const axes = stylex.create({
    block: { overflowX: "hidden", overflowY: "auto" },
    inline: { overflowX: "auto", overflowY: "hidden" },
});

/** 넘칠 때만 키보드 초점을 받는 스크롤 영역. 넘치지 않으면 훑어 갈 곳을 늘리지 않는다. */
export function useScrollFocus(ref?: Ref<HTMLDivElement>) {
    const [overflows, setOverflows] = useState(false);
    const attach = useCallback((node: HTMLDivElement | null) => {
        if (!node) return;
        if (typeof ref === "function") ref(node); else if (ref) ref.current = node;
        const stop = watchOverflow(node, setOverflows);
        return () => { stop(); if (typeof ref === "function") ref(null); else if (ref) ref.current = null; };
    }, [ref]);
    return { ref: attach, tabIndex: overflows ? 0 : undefined, "data-scrollable": overflows || undefined };
}

export type ScrollableAreaProps = ElementProps & Pick<SizingProps, "height" | "maxWidth"> & { ref?: Ref<HTMLDivElement>; axis?: keyof typeof axes; label: string };

export function ScrollableArea({ ref, axis = "block", label, height, maxWidth, xstyle, className, style, children, ...props }: ScrollableAreaProps) {
    const { "data-scrollable": overflows, ...focus } = useScrollFocus(ref);
    return <div role="group" aria-label={label} {...props} {...focus} {...{ [`data-scrollable-${axis}`]: overflows }}
        {...elementProps("scrollable-area", { axis }, stylex.props(styles.viewport, axes[axis], xstyle), className, { ...sizingStyle({ height, maxWidth }), ...style })}>
        <div {...stylex.props(styles.content, axis === "inline" && styles.wide)}>{children}</div>
    </div>;
}
