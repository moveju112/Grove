import { useCallback, useEffect, useRef, useState } from "react";

const ACTS = "a[href], button, input, select, textarea, summary, [role=button], [contenteditable]:not([contenteditable=false])";

export type HintOptions = {
    /** 마우스를 올리고 열릴 때까지, 벗어나고 닫힐 때까지(ms). */
    delay: number; hideDelay: number;
    /** tap은 늘, text는 누르는 기능이 없는 요소에서만 손가락으로 연다. */
    touch: "tap" | "text" | "none";
    focus: "keyboard" | "any" | "none";
    /** 누르면 물러난다. 조작을 가리는 짧은 도움말에 쓴다. */
    hidesOnPress?: boolean;
    /** 고정하지 않았어도 바깥을 누르면 닫는다. */
    hidesOnOutsidePress?: boolean;
};

/** 마우스를 올리거나 초점을 옮기거나 손가락으로 눌러 잠깐 여는 표면의 수명. */
export function useHint({ delay, hideDelay, touch, focus, hidesOnPress = false, hidesOnOutsidePress = false }: HintOptions) {
    const [isOpen, setOpen] = useState(false);
    const anchor = useRef<HTMLElement | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const state = useRef({ isOpen, pinned: false, touching: false, returnedAt: -Infinity });
    state.current.isOpen = isOpen;
    const show = useCallback(() => { clearTimeout(timer.current); setOpen(true); }, []);
    const hide = useCallback(() => { clearTimeout(timer.current); state.current.pinned = false; if (document.activeElement?.closest("[data-hint]")) state.current.returnedAt = performance.now(); setOpen(false); }, []);
    /** 벗어나도 닫지 않는다. Escape나 바깥 누름, 다시 누르기로 닫는다. */
    const pin = useCallback(() => { state.current.pinned = true; show(); }, [show]);
    const leave = useCallback(() => {
        clearTimeout(timer.current);
        if (!state.current.pinned) timer.current = setTimeout(hide, hideDelay);
    }, [hide, hideDelay]);
    const stay = useCallback(() => { if (!state.current.touching) clearTimeout(timer.current); }, []);
    const ref = useCallback((node: HTMLElement | null) => {
        anchor.current = node;
        if (!node) return;
        const now = state.current;
        const entered = (event: PointerEvent) => { now.touching = event.pointerType === "touch"; };
        // pointerenter가 아니라 mouseenter를 쓴다. 호출부가 움직이지 않은 마우스의 mouseenter를 걸러 낸다.
        const over = () => { if (!now.touching && !now.isOpen) { clearTimeout(timer.current); timer.current = setTimeout(show, delay); } else if (!now.touching) clearTimeout(timer.current); };
        const out = () => { if (!now.touching) leave(); };
        const pressed = (event: PointerEvent) => {
            now.touching = event.pointerType === "touch";
            if (!now.touching && hidesOnPress && !now.pinned) hide();
        };
        const tapped = (event: MouseEvent) => {
            // 손가락 누르기는 여기서 끝난다. 이어지는 초점 이동은 키보드나 코드가 한 것이다.
            now.touching = false;
            if ((event as PointerEvent).pointerType !== "touch" || touch === "none" || touch === "text" && node.matches(ACTS)) return;
            if (now.isOpen) hide(); else pin();
        };
        const cancelled = () => { now.touching = false; };
        const focused = (event: FocusEvent) => {
            if (now.touching || focus === "none" || focus === "keyboard" && !(event.target as Element).matches(":focus-visible")) return;
            // 안에 있던 초점을 닫히면서 돌려받은 것으로 다시 열지 않는다.
            if (performance.now() - now.returnedAt > 100) show();
        };
        const blurred = (event: FocusEvent) => {
            // 눌러 고정한 카드는 초점이 안으로 옮겨 가거나 빈 곳을 눌러 사라져도 풀지 않는다. 바깥 누름은 아래에서 닫는다.
            if (now.pinned && (!event.relatedTarget || event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-hint]"))) return;
            if (focus !== "none") { now.pinned = false; leave(); }
        };
        node.addEventListener("pointerenter", entered);
        node.addEventListener("mouseenter", over);
        node.addEventListener("mouseleave", out);
        node.addEventListener("pointerdown", pressed);
        node.addEventListener("pointercancel", cancelled);
        node.addEventListener("click", tapped);
        node.addEventListener("focusin", focused);
        node.addEventListener("focusout", blurred);
        return () => {
            anchor.current = null;
            clearTimeout(timer.current);
            node.removeEventListener("pointerenter", entered);
            node.removeEventListener("mouseenter", over);
            node.removeEventListener("mouseleave", out);
            node.removeEventListener("pointerdown", pressed);
            node.removeEventListener("pointercancel", cancelled);
            node.removeEventListener("click", tapped);
            node.removeEventListener("focusin", focused);
            node.removeEventListener("focusout", blurred);
        };
    }, [delay, focus, hide, hidesOnPress, leave, pin, show, touch]);
    useEffect(() => () => clearTimeout(timer.current), []);
    useEffect(() => {
        if (!isOpen) return;
        const outside = (event: PointerEvent) => {
            const path = event.composedPath();
            if ((state.current.pinned || hidesOnOutsidePress) && !path.includes(anchor.current!) && !path.some((item) => item instanceof HTMLElement && item.hasAttribute("data-hint"))) hide();
        };
        document.addEventListener("pointerdown", outside, true);
        return () => document.removeEventListener("pointerdown", outside, true);
    }, [isOpen, hide, hidesOnOutsidePress]);
    return { ref, anchor, isOpen, show, hide, pin, surface: { onMouseEnter: stay, onMouseLeave: () => { if (!state.current.touching) leave(); } }, leave };
}
