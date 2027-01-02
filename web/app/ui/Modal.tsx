import * as stylex from "@stylexjs/stylex";
import { type HTMLAttributes, type PointerEvent, type ReactNode, type Ref, type SyntheticEvent, useLayoutEffect, useRef, useState } from "react";
import { type SizeValue, elementProps } from "./element";
import { closeOnEscape } from "./layer/escape";
import { pressBoundary } from "./layer/boundary";
import type { SpacingStep } from "./spacing.stylex";

const rise = stylex.keyframes({ from: { opacity: 0, transform: "translate(0, 16px) scale(0.95)" }, to: { opacity: 1, transform: "none" } });
const fade = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const still = "@media (prefers-reduced-motion: reduce)";
const styles = stylex.create({
    surface: {
        position: "fixed", padding: 0, boxSizing: "border-box", flexDirection: "column", borderWidth: 0, borderStyle: "none", outline: "none", display: "none",
        backgroundColor: "var(--color-background-surface)", color: "var(--color-text-primary)", boxShadow: "var(--shadow-high)", overscrollBehavior: "contain",
        fontFamily: "var(--font-family-body)", fontSize: "var(--text-body-size)", fontWeight: "var(--text-body-weight)", lineHeight: "var(--text-body-leading)",
        textAlign: "start", whiteSpace: "normal", letterSpacing: "normal",
    },
    shown: { display: "flex" },
    dialog: {
        margin: "auto", height: "fit-content", borderRadius: "var(--radius-container)",
        animationName: { default: rise, [still]: "none" }, animationDuration: "var(--duration-medium-max)", animationTimingFunction: "var(--ease-standard)", animationFillMode: "backwards",
        "::backdrop": { backgroundColor: "var(--color-overlay)" },
    },
    size: (width: SizeValue, maxHeight: string) => ({ width, maxHeight, maxWidth: "min(100%, 100dvw - 24px)" }),
    fullscreen: { inset: 0, margin: 0, width: "100dvw", height: "100dvh", maxWidth: "100dvw", maxHeight: "100dvh", borderRadius: 0, animationName: { default: fade, [still]: "none" } },
    inner: {
        display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, flexBasis: "auto", minHeight: 0, overflow: "hidden", borderRadius: "inherit",
        paddingBlock: "var(--container-padding-block-start)", paddingInline: "var(--container-padding-inline-start)",
    },
    // 표처럼 끝까지 펼치는 내용이 안쪽 여백을 되돌릴 수 있게 변수로도 알린다.
    pad: (inline: string, block: string) => ({
        "--container-padding-inline-start": inline, "--container-padding-inline-end": inline, "--container-padding-block-start": block, "--container-padding-block-end": block,
    }),
    drawer: {
        margin: 0, insetBlockStart: 0, insetBlockEnd: 0, height: "100dvh", maxHeight: "none", borderRadius: 0, overflow: "clip",
        transitionProperty: "transform", transitionDuration: { default: "280ms", [still]: "10ms" }, transitionTimingFunction: "var(--motion-ease)",
    },
    drawerWidth: (wide: string, narrow: string) => ({ width: { default: wide, "@media (max-width: 640px)": narrow }, maxWidth: "100dvw" }),
    start: { insetInlineStart: 0, insetInlineEnd: "auto", transform: "translateX(-100%)" },
    startOpen: { transform: { default: "translateX(0)", "@starting-style": "translateX(-100%)" } },
    end: { insetInlineEnd: 0, insetInlineStart: "auto", transform: "translateX(100%)" },
    endOpen: { transform: { default: "translateX(0)", "@starting-style": "translateX(100%)" } },
    scrim: {
        "::backdrop": {
            backgroundColor: "var(--color-overlay)", opacity: 0, transitionProperty: "opacity", transitionTimingFunction: "var(--ease-standard)",
            transitionDuration: { default: "var(--duration-medium)", [still]: "10ms" },
        },
    },
    scrimOpen: { "::backdrop": { opacity: { default: 1, "@starting-style": 0 } } },
    drawerContent: {
        boxSizing: "border-box", flexGrow: 1, minHeight: 0, width: "100%", overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y", outline: "none",
        backgroundColor: "var(--color-background-surface)", paddingInline: "var(--container-padding-inline-start)", paddingBlockStart: "var(--container-padding-block-start)",
        paddingBlockEnd: "calc(var(--container-padding-block-end) + env(safe-area-inset-bottom, 0px))",
    },
});
const space = (step: SpacingStep) => step ? `var(--spacing-${String(step).replace(".", "-")})` : "0px";

type Common = Omit<HTMLAttributes<HTMLDialogElement>, "title"> & { isOpen: boolean; onClose: () => void; xstyle?: stylex.StyleXStyles; [data: `data-${string}`]: unknown };

/** 닫으라는 요청은 모두 onClose로 모은다: Escape, 기기의 뒤로 가기(cancel), 바깥 배경 누름. */
function useClosing({ isOpen, onClose }: Pick<Common, "isOpen" | "onClose">) {
    const latest = useRef(onClose);
    latest.current = onClose;
    const pressed = useRef(false);
    const onBackdrop = (event: PointerEvent<HTMLDialogElement>) => event.target === event.currentTarget;
    return {
        latest,
        props: {
            ...pressBoundary,
            onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
                // 안쪽 파일 선택 창의 cancel도 여기까지 올라온다.
                if (event.target !== event.currentTarget) return;
                event.preventDefault();
                onClose();
            },
            // 브라우저가 cancel을 막지 못하게 하고 바로 닫은 경우에도 화면 상태를 맞춘다.
            onClose: (event: SyntheticEvent<HTMLDialogElement>) => { if (event.target === event.currentTarget && isOpen) onClose(); },
            // 안에서 시작한 끌기나, 안에 열린 메뉴를 닫는 누름은 배경을 누른 것이 아니다.
            onPointerDownCapture: (event: PointerEvent<HTMLDialogElement>) => { pressed.current = onBackdrop(event) && !event.currentTarget.querySelector("[popover=auto]:popover-open"); },
            onPointerUpCapture: (event: PointerEvent<HTMLDialogElement>) => { pressed.current &&= onBackdrop(event); },
            onClick: (event: React.MouseEvent<HTMLDialogElement>) => {
                if (pressed.current && event.target === event.currentTarget) onClose();
                pressed.current = false;
                pressBoundary.onClick(event);
            },
        },
    };
}

const setRef = (ref: Ref<HTMLDialogElement> | undefined, node: HTMLDialogElement | null) => { if (typeof ref === "function") ref(node); else if (ref) ref.current = node; };
const showModal = (node: HTMLDialogElement) => { node.showModal(); node.querySelector<HTMLElement>("[data-autofocus]")?.focus(); };

export type DialogProps = Common & {
    ref?: Ref<HTMLDialogElement>; width: SizeValue; maxHeight: string; padding?: SpacingStep; isFullscreen?: boolean; children: ReactNode;
};

/** native 모달 대화상자. 닫혀 있는 동안에도 내용을 지우지 않는다. */
export function Dialog({ ref, isOpen, onClose, width, maxHeight, padding, isFullscreen = false, xstyle, className, style, children, ...props }: DialogProps) {
    const node = useRef<HTMLDialogElement>(null);
    const closing = useClosing({ isOpen, onClose });
    const { latest } = closing;
    useLayoutEffect(() => {
        const dialog = node.current!;
        if (!isOpen) return;
        showModal(dialog);
        const release = closeOnEscape(() => latest.current());
        // 닫으면 브라우저가 열기 전의 초점을 돌려준다.
        return () => { release(); dialog.close(); };
    }, [isOpen, latest]);
    const inline = padding == null ? "var(--astryx-dialog-padding-inline, var(--spacing-4))" : isFullscreen ? `max(${space(padding)}, env(safe-area-inset-left), env(safe-area-inset-right))` : space(padding);
    const block = padding == null ? "var(--spacing-4)" : isFullscreen ? `max(${space(padding)}, env(safe-area-inset-top), env(safe-area-inset-bottom))` : space(padding);
    return <dialog {...props} {...closing.props} aria-modal={isOpen || undefined} ref={(element) => { node.current = element; setRef(ref, element); }}
        {...elementProps("dialog", {}, stylex.props(styles.surface, styles.dialog, isOpen && styles.shown, isFullscreen ? styles.fullscreen : styles.size(width, maxHeight), xstyle), className, style)}>
        <div {...stylex.props(styles.inner, styles.pad(inline, block))}>{children}</div>
    </dialog>;
}

export type DrawerProps = Common & {
    side?: "start" | "end"; width: number | string; isFullWidthOnMobile?: boolean; padding: SpacingStep;
    /** 뒤 화면을 가리고 막는다. 아니면 뒤 화면과 함께 쓴다. */
    hasScrim?: boolean; children: ReactNode;
};

/** 화면 옆에서 밀려 나오는 판. 나가는 움직임이 끝난 뒤에 실제로 닫는다. */
export function Drawer({ isOpen, onClose, side = "end", width, isFullWidthOnMobile = false, padding, hasScrim = true, xstyle, className, style, children, ...props }: DrawerProps) {
    const node = useRef<HTMLDialogElement>(null), before = useRef<HTMLElement | null>(null);
    const [rendered, setRendered] = useState(isOpen);
    if (isOpen && !rendered) setRendered(true);
    const closing = useClosing({ isOpen, onClose });
    const { latest } = closing;
    const shown = (drawer: HTMLDialogElement) => hasScrim ? drawer.open : drawer.matches(":popover-open");
    useLayoutEffect(() => {
        const drawer = node.current!;
        if (isOpen) {
            if (!shown(drawer)) {
                before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                if (hasScrim) showModal(drawer); else drawer.showPopover();
            }
            return closeOnEscape(() => latest.current());
        }
        if (!shown(drawer)) return;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(backstop);
            // 닫기 버튼은 누르는 즉시 사라져 초점이 body로 빠진다. 사용자가 옮겨 둔 초점만 그대로 둔다.
            const held = hasScrim || document.activeElement === document.body || drawer.contains(document.activeElement);
            if (hasScrim) drawer.close(); else drawer.hidePopover();
            setRendered(false);
            if (held) before.current?.focus({ preventScroll: true });
        };
        const backstop = setTimeout(finish, 600);
        void Promise.allSettled(drawer.getAnimations().map((animation) => animation.finished)).then(finish);
        return () => { done = true; clearTimeout(backstop); };
    }, [isOpen, hasScrim, latest]);
    useLayoutEffect(() => {
        const drawer = node.current!;
        return () => { if (drawer.open) drawer.close(); else if (drawer.matches(":popover-open")) drawer.hidePopover(); };
    }, [hasScrim]);
    const wide = typeof width === "number" ? `${width}px` : width;
    return <dialog {...props} {...closing.props} ref={node} popover={hasScrim ? undefined : "manual"} aria-modal={hasScrim || undefined}
        {...elementProps("drawer", { side }, stylex.props(
            styles.surface, styles.drawer, styles[side], styles.drawerWidth(wide, isFullWidthOnMobile ? "100dvw" : `min(${wide}, calc(100dvw - 56px))`),
            rendered && styles.shown, isOpen && styles[`${side}Open`], hasScrim && styles.scrim, hasScrim && isOpen && styles.scrimOpen, xstyle,
        ), className, style)}>
        <div tabIndex={-1} {...stylex.props(styles.drawerContent, styles.pad(space(padding), space(padding)))}>{children}</div>
    </dialog>;
}
