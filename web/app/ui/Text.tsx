import { Tooltip } from "@astryxdesign/core/Tooltip";
import * as stylex from "@stylexjs/stylex";
import { type ElementType, type FocusEvent, type PointerEvent, type ReactNode, type Ref, useCallback, useRef, useState } from "react";
import { type ElementProps, elementProps } from "./element";
import { headingLevels, headingTypes, textBreaks, textClamps, textColors, textDisplays, textExtras, textSizes, textTypes, textWeights, textWraps } from "./text.stylex";

type SharedProps = ElementProps & {
    color?: keyof typeof textColors;
    weight?: keyof typeof textWeights;
    display?: keyof typeof textDisplays;
    /** 이 줄 수를 넘으면 말줄임하고, 잘린 글은 도움말로 보인다. */
    maxLines?: number;
    hasTruncateTooltip?: boolean;
    wordBreak?: keyof typeof textBreaks;
    textWrap?: keyof typeof textWraps;
    justify?: "start" | "center" | "end";
    children?: ReactNode;
};

export type TextProps = SharedProps & {
    as?: ElementType;
    // 태그를 호출부가 고르므로 그 요소의 ref를 그대로 받는다.
    ref?: Ref<any>;
    type?: keyof typeof textTypes;
    size?: keyof typeof textSizes;
    hasTabularNumbers?: boolean;
};

export type HeadingProps = SharedProps & {
    ref?: Ref<HTMLHeadingElement>;
    level: 1 | 2 | 3 | 4 | 5 | 6;
    type?: keyof typeof headingTypes;
};

export function Text({ as = "span", type = "body", size, color = type === "supporting" ? "secondary" : type === "inherit" ? "inherit" : "primary", hasTabularNumbers, ...props }: TextProps) {
    return <Words {...props} as={as} name="text" color={color} state={{ type, size, color }}
        scale={[textTypes[type], size && textSizes[size], hasTabularNumbers && textExtras.tabular]} />;
}

export function Heading({ level, type, color = "primary", display = "block", ...props }: HeadingProps) {
    return <Words {...props} as={`h${level}`} name="heading" color={color} display={display} state={{ level, type, color, weight: props.weight }}
        scale={[type ? headingTypes[type] : headingLevels[level]]} />;
}

function Words({
    as: Element, name, state, scale, ref, color, weight, display = "inline", maxLines = 0, hasTruncateTooltip = true, wordBreak, textWrap, justify,
    xstyle, className, style, onPointerEnter, onFocus, ...props
}: SharedProps & {
    as: ElementType; ref?: Ref<any>; name: string; color: keyof typeof textColors;
    state: Record<string, string | number | undefined>; scale: stylex.StyleXStyles[];
}) {
    const hints = maxLines > 0 && hasTruncateTooltip;
    const anchor = useRef<HTMLElement>(null);
    const [cut, setCut] = useState<string | null>(null);
    const measure = useCallback((node: HTMLElement) => {
        const over = maxLines === 1 ? node.scrollWidth > node.offsetWidth : node.scrollHeight > node.offsetHeight;
        setCut(over ? node.textContent : null);
    }, [maxLines]);
    const attach = useCallback((node: HTMLElement | null) => {
        anchor.current = node;
        const release = typeof ref === "function" ? ref(node) : undefined;
        if (ref && typeof ref === "object") ref.current = node;
        const sizes = node && hints ? new ResizeObserver(() => measure(node)) : undefined;
        if (node) sizes?.observe(node);
        return () => {
            sizes?.disconnect();
            anchor.current = null;
            if (typeof release === "function") release();
            else if (typeof ref === "function") ref(null);
            else if (ref) ref.current = null;
        };
    }, [ref, hints, measure]);
    const styled = stylex.props(
        textColors[color], ...scale, weight && textWeights[weight],
        maxLines === 1 ? textClamps.one : maxLines > 1 ? textClamps.many : textDisplays[display],
        maxLines > 0 && textBreaks[wordBreak ?? (maxLines === 1 ? "break-all" : "break-word")],
        textWrap && textWraps[textWrap], justify && justify !== "start" && textExtras[justify], xstyle,
    );
    return <>
        <Element {...elementProps(name, state, styled, className, maxLines > 1 ? { ...style, WebkitLineClamp: maxLines } : style)} {...props} ref={attach}
            // 상자 크기는 그대로인 채 글만 바뀐 경우를 쓰기 직전에 바로잡는다.
            onPointerEnter={hints ? (event: PointerEvent<HTMLElement>) => { measure(event.currentTarget); onPointerEnter?.(event); } : onPointerEnter}
            onFocus={hints ? (event: FocusEvent<HTMLElement>) => { measure(event.currentTarget); onFocus?.(event); } : onFocus} />
        {hints && cut !== null && <Tooltip anchorRef={anchor} content={<span {...stylex.props(textExtras.tooltip)}>{cut}</span>} />}
    </>;
}
