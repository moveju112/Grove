import * as stylex from "@stylexjs/stylex";
import { type ButtonHTMLAttributes, type HTMLAttributes, type KeyboardEvent, type ReactNode, createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { elementProps } from "./element";
import { DrawnIcon, signs } from "./Icon";
import { pressStyles } from "./press.stylex";

const FADE = "var(--spacing-8)";
const styles = stylex.create({
    list: { display: "flex", alignItems: "stretch", gap: "var(--spacing-0-5)", maxWidth: "100%", minWidth: 0, position: "relative" },
    fill: { width: "100%" },
    divider: {
        borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: "var(--color-border)", paddingBlockEnd: "var(--spacing-1)",
        "--indicator-bottom": "calc(-1 * (var(--spacing-1) + 1px))",
    },
    strip: { display: "flex", alignItems: "stretch", gap: "inherit", flexGrow: 1, flexShrink: 1, minWidth: 0, alignSelf: "flex-start" },
    // 밑줄과 초점 테두리가 스크롤 영역에서 잘리지 않게 안쪽 여백을 늘리고 같은 만큼 바깥에서 줄인다.
    scroll: {
        overflowX: "auto", overflowY: "hidden", overscrollBehaviorX: "contain", scrollbarWidth: "none",
        scrollBehavior: { default: "smooth", "@media (prefers-reduced-motion: reduce)": "auto" },
        "--bleed": { default: "0px", ":has(:focus-visible)": "3px" }, "--bleed-end": "max(var(--bleed), calc(-1 * var(--indicator-bottom, -1px)))",
        paddingBlock: "var(--bleed) var(--bleed-end)", marginBlock: "calc(-1 * var(--bleed)) calc(-1 * var(--bleed-end))",
        paddingInline: "var(--bleed)", marginInline: "calc(-1 * var(--bleed))",
    },
    fadeStart: { maskImage: `linear-gradient(to right, transparent, black ${FADE})` },
    fadeEnd: { maskImage: `linear-gradient(to left, transparent, black ${FADE})` },
    fadeBoth: { maskImage: `linear-gradient(to right, transparent, black ${FADE}, black calc(100% - ${FADE}), transparent)` },
    arrow: {
        position: "absolute", insetBlockStart: 0, display: { default: "none", "@media (hover: hover)": "flex" }, alignItems: "center", justifyContent: "center",
        width: "var(--size-element-md)", height: "var(--size-element-md)", padding: 0, borderWidth: 0, borderStyle: "none", borderRadius: "var(--radius-full)", cursor: "pointer",
        backgroundColor: "var(--color-background-popover)", boxShadow: "var(--shadow-low)",
        color: { default: "var(--color-text-secondary)", ":hover": "var(--color-text-primary)" },
    },
    arrowStart: { insetInlineStart: 0 },
    arrowEnd: { insetInlineEnd: 0 },
    tab: {
        position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "var(--spacing-1)", flexShrink: 0,
        paddingBlock: 0, paddingInline: "var(--spacing-3)", backgroundColor: "transparent", borderWidth: 0, borderStyle: "none", borderRadius: "var(--radius-element)",
        fontFamily: "inherit", fontSize: "var(--text-label-size)", lineHeight: "var(--text-label-leading)", fontWeight: "var(--font-weight-normal)",
        color: "var(--color-text-secondary)", whiteSpace: "nowrap", cursor: "pointer",
        transitionProperty: "color", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)",
    },
    tabFill: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
    selected: { color: "var(--color-text-primary)", fontWeight: "var(--font-weight-semibold)" },
    indicator: {
        position: "absolute", bottom: "var(--indicator-bottom, -1px)", insetInline: "var(--spacing-3)", height: 2, borderRadius: "var(--radius-full)",
        backgroundColor: "var(--color-accent)", pointerEvents: "none", opacity: 0,
        transitionProperty: "opacity", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)",
    },
    indicatorOn: { opacity: 1 },
    icon: { display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: 18, height: 18 },
    // 선택해 글자가 굵어져도 옆 탭이 밀리지 않게 굵은 폭을 미리 잡는다.
    label: { display: "inline-grid", "::after": { content: "attr(data-label)", gridArea: "1 / 1", visibility: "hidden", height: 0, overflow: "hidden", fontWeight: "var(--font-weight-semibold)" } },
    end: { display: "inline-flex", alignItems: "center", flexShrink: 0 },
});
const heights = stylex.create({
    sm: { minHeight: "var(--size-element-sm)" },
    md: { minHeight: "var(--size-element-md)" },
    lg: { minHeight: "var(--size-element-lg)" },
});

const Tabs = createContext<{ value: string; onChange: (value: string) => void; size: keyof typeof heights; fill: boolean } | null>(null);

export type TabListProps = Omit<HTMLAttributes<HTMLDivElement>, "onChange"> & {
    value: string;
    onChange: (value: string) => void;
    "aria-label": string;
    size?: keyof typeof heights;
    /** 탭이 폭을 똑같이 나눠 가진다. */
    isFill?: boolean;
    hasDivider?: boolean;
    /** 넘치는 탭을 가로로 넘기지 않고 호출부의 배치를 따른다. */
    isScrollable?: boolean;
    xstyle?: stylex.StyleXStyles;
    [data: `data-${string}`]: unknown;
};

export function TabList({ value, onChange, "aria-label": label, size = "md", isFill = false, hasDivider = false, isScrollable = true, xstyle, className, style, children, ...props }: TabListProps) {
    const strip = useRef<HTMLDivElement>(null);
    const [hidden, setHidden] = useState({ start: false, end: false });
    const reveal = useCallback(() => {
        const node = strip.current, tab = node?.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!node || !tab) return;
        // 흐려지는 가장자리까지 비켜 선택한 탭 전체를 보인다.
        const inset = parseFloat(getComputedStyle(node).getPropertyValue("--spacing-8")) || 24;
        const box = node.getBoundingClientRect(), target = tab.getBoundingClientRect();
        const past = Math.max(0, target.right - box.right + inset), before = Math.min(0, target.left - box.left - inset);
        if (past || before) node.scrollBy({ left: before || past, behavior: "instant" });
    }, []);
    useEffect(() => {
        const node = strip.current;
        if (!node || !isScrollable) return;
        const measure = () => {
            const start = node.scrollLeft > 1, end = node.scrollWidth - node.clientWidth - node.scrollLeft > 1;
            setHidden((last) => last.start === start && last.end === end ? last : { start, end });
        };
        const sizes = new ResizeObserver(() => { reveal(); measure(); });
        for (const item of [node, ...node.children]) sizes.observe(item);
        node.addEventListener("scroll", measure, { passive: true });
        return () => { sizes.disconnect(); node.removeEventListener("scroll", measure); };
    }, [isScrollable, reveal]);
    useEffect(() => { if (isScrollable) reveal(); }, [isScrollable, reveal, value]);
    const move = (event: KeyboardEvent<HTMLDivElement>) => {
        const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')], at = tabs.indexOf(event.target as HTMLElement);
        const step = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: -1 }[event.key];
        if (at < 0 || step === undefined || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        tabs.at(step % tabs.length)!.focus();
    };
    const page = (direction: number) => strip.current?.scrollBy({ left: direction * strip.current.clientWidth * 0.8 });
    const arrow = (side: "start" | "end") => <button type="button" aria-hidden="true" tabIndex={-1} onMouseDown={(event) => event.preventDefault()}
        onClick={() => page(side === "start" ? -1 : 1)} {...stylex.props(styles.arrow, side === "start" ? styles.arrowStart : styles.arrowEnd)}>
        <DrawnIcon glyph={side === "start" ? signs.chevronLeft : signs.chevronRight} size={16} />
    </button>;
    const fade = hidden.start ? hidden.end ? styles.fadeBoth : styles.fadeStart : hidden.end && styles.fadeEnd;
    return <Tabs value={{ value, onChange, size, fill: isFill }}>
        <div {...props} {...elementProps("tab-list", { size }, stylex.props(styles.list, isFill && styles.fill, hasDivider && styles.divider, xstyle), className, style)}>
            <div ref={strip} role="tablist" aria-label={label} onKeyDown={move} {...elementProps("tab-strip", {}, stylex.props(styles.strip, isScrollable && styles.scroll, isScrollable && fade))}>
                {children}
            </div>
            {isScrollable && hidden.start && arrow("start")}
            {isScrollable && hidden.end && arrow("end")}
        </div>
    </Tabs>;
}

export type TabProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "title"> & {
    value: string; label: string; panelId: string; icon?: ReactNode; endContent?: ReactNode; xstyle?: stylex.StyleXStyles;
};

export function Tab({ value, label, panelId, icon, endContent, xstyle, className, style, ...props }: TabProps) {
    const tabs = use(Tabs)!, selected = tabs.value === value;
    return <button type="button" role="tab" aria-selected={selected} aria-controls={panelId} tabIndex={selected ? 0 : -1} onClick={() => tabs.onChange(value)} {...props}
        {...elementProps("tab", { selected: selected ? "selected" : undefined }, stylex.props(styles.tab, pressStyles.overlay, heights[tabs.size], tabs.fill && styles.tabFill, selected && styles.selected, xstyle), className, style)}>
        {icon && <span {...stylex.props(styles.icon)}>{icon}</span>}
        <span data-label={label} {...stylex.props(styles.label)}>{label}</span>
        {endContent && <span {...stylex.props(styles.end)}>{endContent}</span>}
        <span {...elementProps("tab-indicator", {}, stylex.props(styles.indicator, selected && styles.indicatorOn))} />
    </button>;
}
