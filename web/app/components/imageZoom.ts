import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";

export type Zoom = { scale: number; x: number; y: number };
type Size = { width: number; height: number };
export type ZoomBounds = { image: Size; stage: Size; max: number };

export const FIT: Zoom = { scale: 1, x: 0, y: 0 };

const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

/// 원본이 맞춤 크기보다 훨씬 크면 원본 화소의 두 배까지 확대를 허용한다.
export function maxScale(image: Size, naturalWidth: number) {
    return Math.max(4, image.width ? naturalWidth / image.width * 2 : 0);
}

/// 확대한 사진이 영역 밖으로 밀려 빈 곳만 보이지 않게 배율과 이동을 제한한다. 좌표는 영역 중심 기준이다.
export function clampZoom(zoom: Zoom, { image, stage, max }: ZoomBounds): Zoom {
    const scale = Math.min(max, Math.max(1, zoom.scale));
    return {
        scale,
        x: clamp(zoom.x, Math.max(0, (image.width * scale - stage.width) / 2)),
        y: clamp(zoom.y, Math.max(0, (image.height * scale - stage.height) / 2)),
    };
}

/// (px, py) 아래의 화소가 제자리에 남도록 배율을 바꾼다.
export function zoomTo(zoom: Zoom, target: number, px: number, py: number, bounds: ZoomBounds): Zoom {
    const scale = Math.min(bounds.max, Math.max(1, target));
    const ratio = scale / zoom.scale;
    return clampZoom({ scale, x: px - (px - zoom.x) * ratio, y: py - (py - zoom.y) * ratio }, bounds);
}

const TAP_SLOP = 6;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 30;

/// 사진 영역의 휠·핀치·끌기·클릭(터치는 두 번 탭) 확대. 프레임마다 React 상태를 바꾸지 않고 transform만 직접 쓴다.
export function useImageZoom(stage: RefObject<HTMLElement | null>, image: RefObject<HTMLImageElement | null>, identity: string) {
    const zoom = useRef(FIT);
    const controls = useMemo(() => {
        const bounds = (): ZoomBounds | null => {
            const img = image.current, el = stage.current;
            if (!img || !el || !img.offsetWidth) return null;
            const size = { width: img.offsetWidth, height: img.offsetHeight };
            return { image: size, stage: { width: el.clientWidth, height: el.clientHeight }, max: maxScale(size, img.naturalWidth) };
        };
        const apply = (next: Zoom, animate = false) => {
            zoom.current = next;
            const img = image.current;
            if (!img) return;
            img.style.transition = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "transform var(--duration-fast-max, 160ms) var(--motion-ease, ease-out)" : "";
            img.style.transform = next.scale === 1 ? "" : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
            img.style.cursor = next.scale > 1 ? "zoom-out" : "zoom-in";
        };
        return {
            bounds, apply,
            /// 사진 크기나 영역이 바뀐 뒤 현재 배율을 새 범위에 맞춘다.
            refresh: () => { const b = bounds(); apply(b ? clampZoom(zoom.current, b) : FIT); },
            step: (factor: number) => { const b = bounds(); if (b) apply(zoomTo(zoom.current, zoom.current.scale * factor, 0, 0, b), true); },
            reset: () => apply(FIT, true),
        };
    }, [stage, image]);
    // 같은 사진의 주소가 썸네일에서 원문으로 바뀌어도 배율을 유지하도록 주소가 아니라 사진 식별자로 되돌린다.
    useLayoutEffect(() => { controls.apply(FIT); }, [controls, identity]);
    useEffect(() => {
        const el = stage.current;
        if (!el) return;
        const { bounds, apply } = controls;
        const point = (event: { clientX: number; clientY: number }) => {
            const rect = el.getBoundingClientRect();
            return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
        };
        const toggle = (event: PointerEvent, b: ZoomBounds) => {
            if (zoom.current.scale > 1) { apply(FIT, true); return; }
            const at = point(event);
            apply(zoomTo(FIT, Math.max(2, image.current!.naturalWidth / b.image.width), at.x, at.y, b), true);
        };
        const wheel = (event: WheelEvent) => {
            const b = bounds();
            if (!b) return;
            event.preventDefault();
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
            const at = point(event);
            apply(zoomTo(zoom.current, zoom.current.scale * Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002)), at.x, at.y, b));
        };
        const pointers = new Map<number, { x: number; y: number }>();
        let tap: { x: number; y: number; onImage: boolean } | null = null;
        let lastTap: { x: number; y: number; at: number } | null = null;
        const spread = () => {
            const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
            return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        };
        const down = (event: PointerEvent) => {
            // 사진 위에 겹친 이전·다음 버튼의 클릭은 가져가지 않는다.
            if ((event.target as Element).closest("button") || (event.pointerType === "mouse" && event.button !== 0) || pointers.size >= 2) return;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            el.setPointerCapture(event.pointerId);
            tap = pointers.size === 1 ? { x: event.clientX, y: event.clientY, onImage: event.target === image.current } : null;
        };
        const move = (event: PointerEvent) => {
            const previous = pointers.get(event.pointerId);
            const b = bounds();
            if (!previous || !b) return;
            if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP) tap = null;
            const before = pointers.size === 2 ? spread() : null;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            const current = zoom.current;
            if (before) {
                const after = spread();
                const at = point({ clientX: after.x, clientY: after.y });
                const moved = { ...current, x: current.x + after.x - before.x, y: current.y + after.y - before.y };
                apply(zoomTo(moved, current.scale * (before.distance ? after.distance / before.distance : 1), at.x, at.y, b));
            } else if (!tap && current.scale > 1) {
                apply(clampZoom({ ...current, x: current.x + event.clientX - previous.x, y: current.y + event.clientY - previous.y }, b));
            }
        };
        const up = (event: PointerEvent) => {
            if (!pointers.delete(event.pointerId)) return;
            const b = bounds();
            const tapped = tap;
            tap = null;
            if (event.type !== "pointerup" || !tapped?.onImage || !b) return;
            if (event.pointerType === "mouse") { toggle(event, b); return; }
            const now = performance.now();
            if (lastTap && now - lastTap.at < DOUBLE_TAP_MS && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < DOUBLE_TAP_SLOP) {
                lastTap = null;
                toggle(event, b);
            } else lastTap = { x: event.clientX, y: event.clientY, at: now };
        };
        const resize = new ResizeObserver(controls.refresh);
        resize.observe(el);
        el.addEventListener("wheel", wheel, { passive: false });
        el.addEventListener("pointerdown", down);
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
        return () => {
            resize.disconnect();
            el.removeEventListener("wheel", wheel);
            el.removeEventListener("pointerdown", down);
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerup", up);
            el.removeEventListener("pointercancel", up);
        };
    }, [controls, stage, image]);
    return controls;
}
