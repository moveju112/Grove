import * as stylex from "@stylexjs/stylex";
import { type HTMLAttributes, type Ref, useEffect, useLayoutEffect, useRef } from "react";
import { closeOnEscape } from "./escape";
import { withBoundary } from "./boundary";
import { type Align, type Rect, type Side, place } from "./place";

const enter = stylex.keyframes({
    from: { opacity: 0, transform: "translate(var(--enter-x, 0), var(--enter-y, 0)) scale(0.95)" },
    to: { opacity: 1, transform: "none" },
});
const styles = stylex.create({
    layer: {
        position: "fixed", insetInlineEnd: "auto", insetBlockEnd: "auto", margin: 0, padding: 0, boxSizing: "border-box", overflow: "visible",
        // place의 화면 가장자리 여백(EDGE) 두 배.
        maxWidth: "calc(100vw - 24px)", maxHeight: "calc(100dvh - 24px)",
        borderWidth: 0, borderStyle: "none", borderRadius: "var(--radius-container)", outline: "none",
        backgroundColor: "var(--color-background-surface)", color: "var(--color-text-primary)", boxShadow: "var(--shadow-low)",
        // 여는 자리의 글자 모양을 물려받지 않는다.
        fontFamily: "var(--font-family-body)", fontSize: "var(--text-body-size)", fontWeight: "var(--text-body-weight)", lineHeight: "var(--text-body-leading)",
        textAlign: "start", whiteSpace: "normal", wordBreak: "normal", overflowWrap: "normal", letterSpacing: "normal", cursor: "auto",
        animationName: { default: enter, "@media (prefers-reduced-motion: reduce)": "none" },
        animationDuration: "var(--duration-fast-max)", animationTimingFunction: "var(--ease-standard)", animationFillMode: "backwards",
    },
});

/** 키보드가 가린 부분을 뺀 화면. 확대해 보는 중에는 전체 화면을 기준으로 한다. */
function viewport(): Rect {
    const visual = window.visualViewport;
    const root = document.documentElement;
    return visual && Math.abs(visual.scale - 1) < 0.01
        ? { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height }
        : { left: 0, top: 0, width: root.clientWidth, height: root.clientHeight };
}

export type LayerProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
    ref?: Ref<HTMLDivElement>;
    anchor: () => Element | Rect | null;
    onClose: () => void;
    /**
     * 바깥을 누르면 닫는 방법. auto는 브라우저에 맡겨 기기의 뒤로 가기로도 닫힌다.
     * press는 누르고 있는 동안 여는 메뉴용이다. auto는 그 손을 떼는 것도 바깥 누름으로 보아 바로 닫는다.
     */
    dismiss?: "auto" | "press";
    side?: Side;
    align?: Align;
    /** 기준 요소와의 거리. 4px 격자 칸 수이며 글자 크기를 따라 커진다. */
    gap?: number;
    /** 칸 수로 나타낼 수 없는 추가 거리(px). */
    offset?: number;
    /** 기준 요소를 덮는 목록처럼 자리를 직접 정할 때 쓴다. 화면 안으로 미는 것은 Layer가 한다. */
    position?: (node: HTMLElement, anchor: Rect) => { left: number; top: number };
    /** 닫힐 때 안에 있던 초점을 돌려줄 곳. 기본은 기준 요소. */
    returnFocus?: () => HTMLElement | null;
    xstyle?: stylex.StyleXStyles;
    [data: `data-${string}`]: unknown;
};

/**
 * 메뉴·팝오버·도움말이 함께 쓰는 떠 있는 표면. 열린 동안만 그린다.
 * 최상위 레이어(native popover)에 올려 잘림과 겹침 순서를 브라우저에 맡기고, 자리는 기준 요소를 따라 직접 계산한다.
 */
export function Layer({ ref, anchor, onClose, dismiss, side = "below", align = "start", gap = 1, offset = 0, position, returnFocus, xstyle, className, style, ...props }: LayerProps) {
    const node = useRef<HTMLDivElement>(null);
    const latest = useRef({ anchor, onClose, position, returnFocus });
    latest.current = { anchor, onClose, position, returnFocus };
    const update = useRef(() => {});
    update.current = () => {
        const layer = node.current, target = latest.current.anchor();
        if (!layer || !target) return;
        const box: Rect = target instanceof Element ? target.getBoundingClientRect() : target;
        // 기준 요소가 사라지거나 숨으면 허공에 남지 않는다.
        if (target instanceof Element && !target.getClientRects().length) { latest.current.onClose(); return; }
        const size = { width: layer.offsetWidth, height: layer.offsetHeight }, view = viewport();
        const own = latest.current.position?.(layer, box);
        const spot = own ? place({ ...own, width: 0, height: 0 }, size, view, "below", "start", 0)
            : place(box, size, view, side, align, gap * parseFloat(getComputedStyle(document.documentElement).fontSize) / 4 + offset);
        const shift = "calc(var(--spacing-2) * ";
        layer.style.setProperty("--enter-x", side === "after" ? `${shift}-1)` : "0px");
        layer.style.setProperty("--enter-y", side === "after" ? "0px" : `${shift}${spot.above ? 1 : -1})`);
        layer.style.left = `${spot.left}px`;
        layer.style.top = `${spot.top}px`;
    };
    useLayoutEffect(() => {
        const layer = node.current!;
        const target = latest.current.anchor();
        layer.showPopover();
        const move = () => update.current();
        const sizes = new ResizeObserver(move);
        sizes.observe(layer);
        if (target instanceof Element) sizes.observe(target);
        window.addEventListener("scroll", move, { capture: true, passive: true });
        window.addEventListener("resize", move);
        window.visualViewport?.addEventListener("resize", move);
        window.visualViewport?.addEventListener("scroll", move);
        // 바깥 누름이나 기기의 뒤로 가기로 브라우저가 먼저 닫은 경우.
        const toggled = (event: Event) => { if (event.target === layer && (event as ToggleEvent).newState === "closed") latest.current.onClose(); };
        layer.addEventListener("toggle", toggled);
        const release = closeOnEscape(() => latest.current.onClose());
        const pressed = (event: PointerEvent) => { if (!event.composedPath().includes(layer)) latest.current.onClose(); };
        if (dismiss === "press") document.addEventListener("pointerdown", pressed, true);
        return () => {
            release();
            document.removeEventListener("pointerdown", pressed, true);
            sizes.disconnect();
            window.removeEventListener("scroll", move, true);
            window.removeEventListener("resize", move);
            window.visualViewport?.removeEventListener("resize", move);
            window.visualViewport?.removeEventListener("scroll", move);
            layer.removeEventListener("toggle", toggled);
            const held = layer.contains(document.activeElement);
            if (layer.matches(":popover-open")) layer.hidePopover();
            if (held) (latest.current.returnFocus?.() ?? (target instanceof HTMLElement ? target : null))?.focus({ preventScroll: true });
        };
    }, []);
    useLayoutEffect(() => update.current());
    useEffect(() => () => { update.current = () => {}; }, []);
    return <div {...withBoundary(props)} popover={dismiss === "auto" ? "auto" : "manual"}
        ref={(element) => {
            node.current = element;
            const release = typeof ref === "function" ? ref(element) : undefined;
            if (ref && typeof ref === "object") ref.current = element;
            return () => {
                if (typeof release === "function") release(); else if (typeof ref === "function") ref(null); else if (ref) ref.current = null;
                node.current = null;
            };
        }}
        {...merge(stylex.props(styles.layer, xstyle), className, style)} />;
}

function merge(styled: { className?: string; style?: React.CSSProperties }, className?: string, style?: React.CSSProperties) {
    return { className: [styled.className, className].filter(Boolean).join(" "), style: { ...styled.style, ...style } };
}
