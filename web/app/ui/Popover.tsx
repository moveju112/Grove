import * as stylex from "@stylexjs/stylex";
import { type HTMLAttributes, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactElement, type ReactNode, type Ref, cloneElement, useId, useLayoutEffect, useRef, useState } from "react";
import { type SizeValue, elementProps, sizingStyle } from "./element";
import { Layer } from "./layer/Layer";
import { tabStops } from "./layer/focus";
import type { Align, Side } from "./layer/place";
import { type SpacingStep, paddingBottom, paddingEnd, paddingStart, paddingTop } from "./spacing.stylex";
import { VisuallyHidden } from "./VisuallyHidden";

const styles = stylex.create({
    surface: { overflow: "auto", overscrollBehavior: "contain" },
});

/** 여는 버튼이 받는 속성. 누르는 순간 열려 있었으면 바깥 누름으로 이미 닫히므로 다시 열지 않는다. */
export function useDisclosure(isOpen: boolean, setOpen: (open: boolean) => void) {
    const pressed = useRef(false);
    return {
        onPointerDown: () => { pressed.current = isOpen; },
        onClick: (event: MouseEvent) => {
            const wasOpen = event.detail === 0 ? isOpen : pressed.current;
            pressed.current = false;
            setOpen(!wasOpen);
        },
    };
}

export type PopoverSurfaceProps = {
    id?: string; label: string; anchor: () => HTMLElement | null; onClose: () => void;
    placement?: "above" | "below"; alignment?: Align; offset?: number; gap?: number;
    width?: SizeValue; padding?: SpacingStep;
    /** 탭 초점을 안에 가둔다. */
    isModal?: boolean;
    children: ReactNode;
};

export function PopoverSurface({ id, label, anchor, onClose, placement = "below", alignment = "start", offset, gap, width, padding = 4, isModal = true, children }: PopoverSurfaceProps) {
    const node = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const layer = node.current!;
        (layer.querySelector<HTMLElement>("[data-autofocus]") ?? tabStops(layer)[0] ?? layer).focus({ preventScroll: true });
    }, []);
    const contain = (event: KeyboardEvent<HTMLDivElement>) => {
        // 안에서 연 다른 표면의 Tab은 그 표면이 맡는다.
        if (!isModal || event.key !== "Tab" || event.defaultPrevented || (event.target as Element).closest("[popover]") !== event.currentTarget) return;
        const stops = tabStops(event.currentTarget), edge = event.shiftKey ? stops[0] : stops.at(-1);
        if (edge && document.activeElement !== edge && document.activeElement !== event.currentTarget) return;
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    };
    return <Layer ref={node} id={id} role="dialog" aria-label={label} aria-modal={isModal || undefined} tabIndex={-1} anchor={anchor} onClose={onClose} dismiss="auto"
        side={placement} align={alignment} gap={gap} offset={offset} onKeyDown={contain}
        {...elementProps("popover", {}, {}, undefined, sizingStyle({ width }))}
        xstyle={[styles.surface, paddingTop[padding], paddingBottom[padding], paddingStart[padding], paddingEnd[padding]]}>
        {children}
        {isModal && <VisuallyHidden><button type="button" tabIndex={-1} onClick={onClose}>{label} 닫기</button></VisuallyHidden>}
    </Layer>;
}

type TriggerProps = HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLButtonElement> };
export type PopoverProps = Omit<PopoverSurfaceProps, "id" | "anchor" | "onClose" | "children"> & {
    content: ReactNode;
    isOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** 여는 버튼 하나. */
    children: ReactElement<TriggerProps>;
};

export function Popover({ content, isOpen: controlled, onOpenChange, children, ...surface }: PopoverProps) {
    const id = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const [own, setOwn] = useState(false);
    const isOpen = controlled ?? own;
    const setOpen = (open: boolean) => { setOwn(open); onOpenChange?.(open); };
    const disclosure = useDisclosure(isOpen, setOpen);
    const given = children.props;
    return <>
        {cloneElement(children, {
            ref: (node: HTMLButtonElement | null) => {
                trigger.current = node;
                if (typeof given.ref === "function") given.ref(node); else if (given.ref) given.ref.current = node;
            },
            "aria-haspopup": "dialog", "aria-expanded": isOpen, "aria-controls": isOpen ? id : undefined,
            onPointerDown: (event: PointerEvent<HTMLElement>) => { given.onPointerDown?.(event); disclosure.onPointerDown(); },
            onClick: (event: MouseEvent<HTMLElement>) => { given.onClick?.(event); if (!event.defaultPrevented) disclosure.onClick(event); },
        })}
        {isOpen && <PopoverSurface {...surface} id={id} anchor={() => trigger.current} onClose={() => setOpen(false)}>{content}</PopoverSurface>}
    </>;
}
