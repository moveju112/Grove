import * as stylex from "@stylexjs/stylex";
import { type MouseEvent, type ReactNode, type RefObject, useId, useLayoutEffect, useRef } from "react";
import { elementProps } from "./element";
import { DrawnIcon, signs } from "./Icon";
import { Layer } from "./layer/Layer";
import { useHint } from "./layer/useHint";

const styles = stylex.create({
    tooltip: {
        maxWidth: "min(300px, calc(100vw - 24px))", overflow: "auto", paddingBlock: "var(--spacing-1)", paddingInline: "var(--spacing-2)",
        backgroundColor: "var(--color-text-primary)", color: "var(--color-background-surface)", boxShadow: "none", wordBreak: "break-word",
    },
    contents: { display: "contents" },
    tip: {
        position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", verticalAlign: "middle", flexShrink: 0,
        margin: 0, padding: "var(--spacing-0-5)", borderWidth: 0, borderStyle: "none", borderRadius: "var(--radius-full)", backgroundColor: "transparent", cursor: "pointer",
        color: { default: "var(--color-icon-secondary)", ":hover": { default: null, "@media (hover: hover)": "var(--color-icon-primary)" } },
        transitionProperty: "color", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)",
    },
});
const QUICK = { delay: 200, hideDelay: 100 } as const;

function TooltipSurface({ id, hint, children }: { id: string; hint: ReturnType<typeof useHint>; children: ReactNode }) {
    return hint.isOpen && <Layer id={id} role="tooltip" data-hint="" anchor={() => hint.anchor.current} onClose={hint.hide} side="above" align="center"
        {...hint.surface} {...elementProps("tooltip", {}, {})} xstyle={styles.tooltip}>{children}</Layer>;
}

export type TooltipProps = {
    content: ReactNode;
    /** 도움말이 붙는 요소 하나. 없으면 anchorRef가 가리키는 요소에 붙인다. */
    children?: ReactNode;
    anchorRef?: RefObject<HTMLElement | null>;
    touch?: "text" | "none";
    focus?: "keyboard" | "none";
};

export function Tooltip({ content, children, anchorRef, touch = "text", focus = "keyboard" }: TooltipProps) {
    const id = useId();
    const wrapper = useRef<HTMLSpanElement>(null);
    const hint = useHint({ ...QUICK, touch, focus, hidesOnPress: true });
    const { ref, isOpen } = hint;
    useLayoutEffect(() => ref(anchorRef ? anchorRef.current : wrapper.current!.firstElementChild as HTMLElement | null), [anchorRef, ref]);
    useLayoutEffect(() => {
        const node = hint.anchor.current;
        if (!isOpen || !node) return;
        const given = node.getAttribute("aria-describedby");
        node.setAttribute("aria-describedby", [given, id].filter(Boolean).join(" "));
        return () => { if (given) node.setAttribute("aria-describedby", given); else node.removeAttribute("aria-describedby"); };
    }, [isOpen, id, hint.anchor]);
    return <>
        {!anchorRef && <span ref={wrapper} {...stylex.props(styles.contents)}>{children}</span>}
        <TooltipSurface id={id} hint={hint}>{content}</TooltipSurface>
    </>;
}

/** 누르면 펼친 채로 두는 도움말 단추. 마우스를 올리거나 키보드로 옮겨 가도 잠깐 보인다. */
export function InfoTip({ label, content, xstyle }: { label: string; content: ReactNode; xstyle?: stylex.StyleXStyles }) {
    const id = useId();
    const hint = useHint({ ...QUICK, touch: "none", focus: "keyboard" });
    const pinned = useRef(false);
    if (!hint.isOpen) pinned.current = false;
    const press = (event: MouseEvent) => {
        // 이름표나 행 안에 있어도 그 행을 누른 것으로 보지 않는다.
        event.stopPropagation();
        event.preventDefault();
        if (pinned.current) { hint.hide(); return; }
        pinned.current = true;
        hint.pin();
    };
    return <>
        <button ref={hint.ref} type="button" aria-label={label} aria-expanded={hint.isOpen} aria-describedby={id} onClick={press}
            {...elementProps("info-tip", {}, stylex.props(styles.tip, xstyle))}>
            <DrawnIcon glyph={signs.info} size={16} />
        </button>
        <TooltipSurface id={id} hint={hint}>{content}</TooltipSurface>
        {/* 접혀 있어도 스크린 리더가 단추의 설명으로 읽는다. */}
        {!hint.isOpen && <div id={id} hidden>{content}</div>}
    </>;
}
