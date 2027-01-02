import * as stylex from "@stylexjs/stylex";
import { type ReactElement, type ReactNode, type Ref, cloneElement, useEffect, useId } from "react";
import { elementProps } from "./element";
import { Layer } from "./layer/Layer";
import type { Align } from "./layer/place";
import { useHint } from "./layer/useHint";

const styles = stylex.create({
    card: { boxShadow: "var(--shadow-med)" },
    content: { padding: "var(--spacing-3)" },
});
/** 카드나 여는 버튼에서 이만큼(px) 벗어나기 전에는 마우스가 떠난 것으로 보지 않는다. */
const SLACK = 32;

function near(event: MouseEvent, node: Element | null) {
    const box = node?.getBoundingClientRect();
    return !!box && event.clientX >= box.left - SLACK && event.clientX <= box.right + SLACK
        && event.clientY >= box.top - SLACK && event.clientY <= box.bottom + SLACK;
}

type Options = { label: string; placement?: "above" | "below"; alignment?: Align; xstyle?: stylex.StyleXStyles };

/** 마우스를 올리거나 초점을 옮기면 열리고 손가락으로는 눌러 여닫는, 안에서 조작할 수 있는 카드. 안을 누르면 바깥을 누르거나 Escape할 때까지 남는다. */
export function useHoverCard({ label, placement = "above", alignment = "center", xstyle }: Options) {
    const id = useId();
    const hint = useHint({ delay: 300, hideDelay: 500, touch: "tap", focus: "any", hidesOnOutsidePress: true });
    const { ref, isOpen, show, hide, pin, surface, anchor, leave } = hint;
    const stay = surface.onMouseEnter;
    useEffect(() => {
        if (!isOpen) return;
        // 키보드로 연 카드는 마우스가 한 번 다가온 뒤부터 거리를 따진다.
        let inside = false;
        const moved = (event: MouseEvent) => {
            if (near(event, document.getElementById(id)) || near(event, anchor.current)) { inside = true; stay(); }
            else if (inside) { inside = false; leave(); }
        };
        document.addEventListener("mousemove", moved, { passive: true });
        return () => document.removeEventListener("mousemove", moved);
    }, [anchor, id, isOpen, leave, stay]);
    return {
        id, ref, isOpen, show, hide, pin,
        renderHoverCard: (children: ReactNode) => isOpen && <Layer id={id} role="dialog" aria-label={label} data-hint="" anchor={() => anchor.current} onClose={hide}
            side={placement} align={alignment} {...surface} onPointerDown={pin} onFocus={stay}
            onBlur={(event) => {
                if (event.currentTarget.contains(event.relatedTarget) || anchor.current?.contains(event.relatedTarget)) return;
                // 누른 버튼이 disabled가 되거나 빈 곳을 눌러 초점만 사라진 것은 카드를 떠난 것이 아니다.
                if (!event.relatedTarget && (event.currentTarget.matches(":hover") || event.target.matches(":disabled"))) return;
                leave();
            }}
            {...elementProps("hover-card", {}, {})} xstyle={[styles.card, xstyle]}><div {...stylex.props(styles.content)}>{children}</div></Layer>,
    };
}

export function HoverCard({ content, children, ...options }: Options & { content: ReactNode; children: ReactElement<{ ref?: Ref<HTMLButtonElement> }> }) {
    const card = useHoverCard(options);
    return <>{cloneElement(children, { ref: card.ref as Ref<HTMLButtonElement> })}{card.renderHoverCard(content)}</>;
}
