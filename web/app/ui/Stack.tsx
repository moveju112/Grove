import * as stylex from "@stylexjs/stylex";
import { type ElementType, type ReactNode, type Ref, useCallback, useState } from "react";
import { type ElementProps, type PaddingProps, type SizingProps, elementProps, paddingStyles, sizingStyle } from "./element";
import { type SpacingStep, gaps } from "./spacing.stylex";

const styles = stylex.create({
    stack: { display: "flex" },
    horizontal: { flexDirection: "row" },
    vertical: { flexDirection: "column" },
    scrollable: { overflow: "auto" },
    item: { minWidth: 0, minHeight: 0 },
    fill: { flexGrow: 1 },
    static: { flexGrow: 0, flexShrink: 0 },
});
const crossAxis = stylex.create({
    start: { alignItems: "flex-start" },
    center: { alignItems: "center" },
    end: { alignItems: "flex-end" },
    stretch: { alignItems: "stretch" },
});
const mainAxis = stylex.create({
    start: { justifyContent: "flex-start" },
    center: { justifyContent: "center" },
    end: { justifyContent: "flex-end" },
    between: { justifyContent: "space-between" },
    around: { justifyContent: "space-around" },
    evenly: { justifyContent: "space-evenly" },
});
const wraps = stylex.create({
    nowrap: { flexWrap: "nowrap" },
    wrap: { flexWrap: "wrap" },
});

export type StackProps = ElementProps & PaddingProps & SizingProps & {
    as?: ElementType;
    // 태그를 호출부가 고르므로 그 요소의 ref를 그대로 받는다.
    ref?: Ref<any>;
    direction?: "horizontal" | "vertical";
    /** 늘어놓는 방향의 정렬. */
    justify?: keyof typeof mainAxis;
    /** 늘어놓는 방향과 직각인 정렬. */
    align?: keyof typeof crossAxis;
    gap?: SpacingStep;
    wrap?: keyof typeof wraps;
    isScrollable?: boolean;
    children?: ReactNode;
};

export function Stack({
    as: Element = "div", direction = "vertical", justify, align, gap, wrap, isScrollable,
    padding, paddingInline, paddingInlineStart, paddingInlineEnd, paddingBlock, paddingBlockStart, paddingBlockEnd,
    width, height, maxWidth, minHeight, xstyle, className, style, ...props
}: StackProps) {
    const styled = stylex.props(
        styles.stack, styles[direction], gap != null && gaps[gap], align && crossAxis[align], justify && mainAxis[justify], wrap && wraps[wrap],
        ...paddingStyles({ padding, paddingInline, paddingInlineStart, paddingInlineEnd, paddingBlock, paddingBlockStart, paddingBlockEnd }),
        isScrollable && styles.scrollable, xstyle,
    );
    return <Element {...elementProps("stack", { direction, gap, wrap }, styled, className, { ...style, ...sizingStyle({ width, height, maxWidth, minHeight }) })} {...props} />;
}

export type StackItemProps = ElementProps & {
    as?: ElementType;
    ref?: Ref<any>;
    size?: "fill" | "static";
    isScrollable?: boolean;
    children?: ReactNode;
};

export function StackItem({ as: Element = "div", ref, size, isScrollable = false, role, xstyle, className, style, ...props }: StackItemProps) {
    const [overflows, setOverflows] = useState(false);
    const watched = isScrollable && role === undefined;
    const attach = useCallback((node: HTMLElement | null) => {
        const release = typeof ref === "function" ? ref(node) : undefined;
        if (ref && typeof ref === "object") ref.current = node;
        const stop = node && watched ? watchOverflow(node, setOverflows) : undefined;
        return () => {
            stop?.();
            if (typeof release === "function") release();
            else if (typeof ref === "function") ref(null);
            else if (ref) ref.current = null;
        };
    }, [ref, watched]);
    // 넘칠 때만 이름 있는 묶음으로 알린다. 넘치지 않는 영역까지 읽어 주면 훑어보기만 길어진다.
    const group = watched && overflows;
    return <Element {...elementProps("stack-item", { size }, stylex.props(styles.item, size === "fill" ? styles.fill : styles.static, isScrollable && styles.scrollable, xstyle), className, style)}
        {...props} ref={attach} role={role ?? (group ? "group" : undefined)} aria-label={props["aria-label"] ?? (group ? "스크롤 영역" : undefined)} />;
}

/** 영역이나 바로 아래 내용의 크기가 바뀔 때마다 넘치는지 다시 본다. */
function watchOverflow(node: HTMLElement, report: (overflows: boolean) => void) {
    const sizes = new ResizeObserver(() => report(node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1));
    const observe = () => { sizes.disconnect(); for (const item of [node, ...node.children]) sizes.observe(item); };
    const children = new MutationObserver(observe);
    children.observe(node, { childList: true });
    observe();
    return () => { sizes.disconnect(); children.disconnect(); };
}
