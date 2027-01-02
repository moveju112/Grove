import * as stylex from "@stylexjs/stylex";
import { type ReactElement, type ReactNode, type Ref, cloneElement, useId } from "react";
import { elementProps } from "./element";
import { Layer } from "./layer/Layer";
import type { Align } from "./layer/place";
import { useHint } from "./layer/useHint";

const styles = stylex.create({
    card: { boxShadow: "var(--shadow-med)" },
    content: { padding: "var(--spacing-3)" },
});
type Options = { label: string; placement?: "above" | "below"; alignment?: Align; xstyle?: stylex.StyleXStyles };

/** 마우스를 올리거나 초점을 옮기면 열리고 손가락으로는 눌러 여닫는, 안에서 조작할 수 있는 카드. */
export function useHoverCard({ label, placement = "above", alignment = "center", xstyle }: Options) {
    const id = useId();
    const hint = useHint({ delay: 300, hideDelay: 200, touch: "tap", focus: "any" });
    const { ref, isOpen, show, hide, surface, anchor, leave } = hint;
    return {
        id, ref, isOpen, show, hide,
        renderHoverCard: (children: ReactNode) => isOpen && <Layer id={id} role="dialog" aria-label={label} data-hint="" anchor={() => anchor.current} onClose={hide}
            side={placement} align={alignment} {...surface} onFocus={surface.onMouseEnter}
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
