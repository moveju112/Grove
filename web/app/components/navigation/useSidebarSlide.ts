import { useLayoutEffect, useRef, type RefObject } from "react";

const WIDE = 280, RAIL = 48;

/**
 * 사이드바를 접고 펼 때 본문이 미끄러지게 한다.
 * 배치는 한 번에 끝내고 본문은 옮겨 그리기만 해서, 긴 대화도 프레임마다 다시 줄바꿈하지 않는다.
 */
export function useSidebarSlide(panel: RefObject<HTMLElement | null>, collapsed: boolean, enabled: boolean) {
    const last = useRef({ collapsed, enabled });
    const running = useRef<Animation[]>([]);
    useLayoutEffect(() => {
        const before = last.current, sidebar = panel.current, main = sidebar?.nextElementSibling;
        last.current = { collapsed, enabled };
        const moved = main?.getBoundingClientRect().left ?? 0;
        for (const animation of running.current) animation.cancel();
        running.current = [];
        if (!sidebar || !main || !enabled || !before.enabled || before.collapsed === collapsed || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        // 움직이는 중에 다시 누르면 보이던 자리에서 이어 간다.
        const shift = (collapsed ? WIDE - RAIL : RAIL - WIDE) + moved - main.getBoundingClientRect().left;
        const timing = { duration: 300, easing: getComputedStyle(document.documentElement).getPropertyValue("--motion-ease") };
        const kept = collapsed ? { width: `${WIDE}px`, marginInlineEnd: `${-WIDE}px` } : {};
        const shown = (offset: number) => `inset(0 ${collapsed ? WIDE - offset : -offset}px 0 0)`;
        running.current = [
            main.animate([{ translate: `${shift}px` }, { translate: "0px" }], timing),
            sidebar.animate([{ ...kept, clipPath: shown(shift) }, { ...kept, clipPath: shown(0) }], timing),
        ];
    }, [panel, collapsed, enabled]);
}
