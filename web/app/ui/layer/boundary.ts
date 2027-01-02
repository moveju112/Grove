import type { SyntheticEvent } from "react";

const stop = (event: SyntheticEvent) => { event.isPropagationStopped = () => true; };

/**
 * 표면은 여는 버튼 옆에 그려져서, 안에서 누른 것이 React 조상(행·탭)의 처리까지 올라간다. 그것만 멈춘다.
 * native 이벤트는 그대로 두어 바깥 누름·스와이프를 보는 document 처리기가 계속 받는다.
 */
export const pressBoundary = {
    onClick: stop, onAuxClick: stop, onDoubleClick: stop, onContextMenu: stop,
    onMouseDown: stop, onMouseUp: stop, onMouseMove: stop, onMouseOver: stop, onMouseOut: stop,
    onPointerDown: stop, onPointerUp: stop, onPointerMove: stop, onPointerOver: stop, onPointerOut: stop, onPointerCancel: stop,
    onTouchStart: stop, onTouchMove: stop, onTouchEnd: stop, onTouchCancel: stop,
};

/** 표면 자신의 처리기를 부른 뒤에 멈춘다. */
export function withBoundary<Props extends object>(own: Props): Props & typeof pressBoundary {
    const props = { ...pressBoundary } as Record<string, (event: SyntheticEvent) => void>;
    for (const name of Object.keys(pressBoundary)) {
        const handler = (own as Record<string, unknown>)[name];
        if (typeof handler === "function") props[name] = (event) => { handler(event); stop(event); };
    }
    return { ...own, ...props } as Props & typeof pressBoundary;
}
