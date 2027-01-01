import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Stack } from "@astryxdesign/core/Stack";
import { Button as GroveButton } from "../design/Button";
import { chatLayout } from "./chat-layout.stylex";

type Spot = { text: string; top: number; left: number };
const BUTTON_HEIGHT = 44;

function messageRow(node: Node | null) {
    return (node instanceof Element ? node : node?.parentElement)?.closest("[data-seq]") ?? null;
}

/// 대화 글을 선택한 동안에만 선택 끝 가까이에 인용 버튼을 띄운다.
export function QuoteSelection({ within, onQuote }: { within: RefObject<HTMLElement | null>; onQuote: (text: string) => void }) {
    const [spot, setSpot] = useState<Spot | null>(null);
    // 마우스로 끄는 중에는 버튼이 선택 범위를 가리지 않게 기다린다.
    const dragging = useRef(false);
    // 터치 브라우저는 버튼을 누르는 사이 선택을 지운다. 누른 뒤 click이 올 때까지는 버튼을 거두지 않는다.
    const pressing = useRef(false);
    useEffect(() => {
        const read = () => {
            if (pressing.current) return;
            const selection = document.getSelection();
            const root = within.current;
            const text = selection && !selection.isCollapsed ? selection.toString().trim() : "";
            if (dragging.current || !root || !selection || !text || !selection.rangeCount) { setSpot(null); return; }
            const range = selection.getRangeAt(0);
            // 이 대화의 한 메시지 안에서 고른 글만 인용한다. 여러 메시지에 걸치면 시각 같은 주변 글이 섞인다.
            const row = messageRow(range.startContainer);
            if (!row || !root.contains(row) || row !== messageRow(range.endContainer)) { setSpot(null); return; }
            const rects = range.getClientRects();
            const first = rects[0], last = rects[rects.length - 1];
            if (!first || !last) { setSpot(null); return; }
            const coarse = window.matchMedia("(pointer: coarse)").matches;
            // 터치 기기는 선택 손잡이가 끝 아래에 달리므로 더 띄운다. 아래에 자리가 없으면 선택 위로 올린다.
            const gap = coarse ? 28 : 8;
            const below = last.bottom + gap;
            const top = below + BUTTON_HEIGHT <= window.innerHeight ? below : Math.max(8, first.top - gap - BUTTON_HEIGHT);
            // 열린 도구 패널 밑에 깔리지 않게 대화가 보이는 폭 안에 둔다.
            const dock = root.closest('[data-ui="workbench"]')?.querySelector('[data-testid="tool-dock"]')?.getBoundingClientRect();
            const edge = dock && dock.width > 0 && dock.left > 80 && dock.left < window.innerWidth ? dock.left : window.innerWidth;
            const left = Math.min(edge - 40, Math.max(40, last.left + last.width / 2));
            setSpot((current) => current && current.text === text && current.top === top && current.left === left ? current : { text, top, left });
        };
        // 버튼보다 먼저 받는다. 손가락을 떼지 않고 벗어나 click이 오지 않았던 누름도 다음 누름에서 풀린다.
        const down = (event: PointerEvent) => {
            pressing.current = false;
            if (event.pointerType === "mouse") dragging.current = true;
        };
        const up = () => { if (dragging.current) { dragging.current = false; read(); } };
        document.addEventListener("selectionchange", read);
        document.addEventListener("pointerdown", down, true);
        document.addEventListener("pointerup", up, true);
        window.addEventListener("scroll", read, { capture: true, passive: true });
        window.addEventListener("resize", read);
        return () => {
            document.removeEventListener("selectionchange", read);
            document.removeEventListener("pointerdown", down, true);
            document.removeEventListener("pointerup", up, true);
            window.removeEventListener("scroll", read, { capture: true });
            window.removeEventListener("resize", read);
        };
    }, [within]);
    if (!spot) return null;
    return createPortal(<Stack gap={0} xstyle={chatLayout.quoteFloat(spot.top, spot.left)} data-testid="quote-selection">
        <GroveButton type="button" variant="secondary" density="compact" xstyle={chatLayout.quoteButton}
            aria-label="선택한 글 인용" title="선택한 글을 입력창에 인용"
            onPointerDown={(event) => { event.preventDefault(); pressing.current = true; }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
                pressing.current = false;
                onQuote(spot.text);
                document.getSelection()?.removeAllRanges();
                setSpot(null);
            }}>인용</GroveButton>
    </Stack>, document.body);
}
