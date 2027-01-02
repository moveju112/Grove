import { type ReactNode, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closeOnEscape } from "../../ui/layer/escape";
import { Stack } from "../../ui/Stack";
import { sidePanelStyles as styles } from "./side-panel.stylex";

/// 본문과 패널을 나란히 놓을 수 있는 최소 폭.
const BESIDE_WIDTH = 900;

type Side = { slot: HTMLElement | null; covers: boolean; setOpen: (open: boolean) => void };
const SideContext = createContext<Side | null>(null);

/// 본문 옆에 패널 하나를 여는 자리. 넓으면 나란히, 좁으면 본문을 덮는다. 본문은 내리지 않는다.
export function SidePanelHost({ children }: { children: ReactNode }) {
    const host = useRef<HTMLDivElement>(null);
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    const [covers, setCovers] = useState(false);
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        const node = host.current!;
        // 숨긴 배치의 폭 0으로 모양을 바꾸지 않는다.
        const measure = () => { if (node.clientWidth) setCovers(node.clientWidth < BESIDE_WIDTH); };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const side = useMemo(() => ({ slot, covers, setOpen }), [slot, covers]);
    return <SideContext.Provider value={side}>
        <Stack ref={host} direction="horizontal" gap={2} xstyle={styles.host} data-ui="side-host">
            <Stack direction="horizontal" gap={0} xstyle={styles.main} inert={open && covers}>{children}</Stack>
            <Stack gap={0} ref={setSlot} xstyle={styles.slot} />
        </Stack>
    </SideContext.Provider>;
}

/// 가장 가까운 SidePanelHost의 패널. subject가 바뀌면 다른 것을 연 것으로 보고 초점을 다시 옮긴다.
export function SidePanel({ label, isOpen, isVisible, subject = "", onClose, children, ...props }: {
    label: string; isOpen: boolean;
    /** 이 화면이 보이는지. 가려진 동안에는 열린 채로 두고 Escape만 받지 않는다. */
    isVisible: boolean; subject?: string; onClose: () => void; children: ReactNode; [data: `data-${string}`]: unknown;
}) {
    const side = useContext(SideContext);
    const panel = useRef<HTMLElement>(null);
    const latest = useRef(onClose);
    latest.current = onClose;
    const setOpen = side?.setOpen;
    const shown = isOpen && !!side?.slot;
    useLayoutEffect(() => {
        if (!shown) return;
        const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen!(true);
        panel.current?.focus({ preventScroll: true });
        return () => {
            setOpen!(false);
            // 사용자가 옮겨 둔 초점은 그대로 둔다. 닫기 버튼은 누르는 즉시 사라져 초점이 body로 빠진다.
            const active = document.activeElement;
            if (active && active !== document.body && !panel.current?.contains(active)) return;
            requestAnimationFrame(() => { if (before?.isConnected) before.focus({ preventScroll: true }); });
        };
    }, [shown, subject, setOpen]);
    useEffect(() => shown && isVisible ? closeOnEscape(() => latest.current()) : undefined, [shown, isVisible]);
    return side?.slot ? createPortal(<Stack as="aside" ref={panel} gap={0} tabIndex={-1} aria-label={label} hidden={!isOpen} data-ui="side-panel"
        data-covers={side.covers || undefined} xstyle={[styles.panel, side.covers && styles.cover]} {...props}>{children}</Stack>, side.slot) : null;
}
