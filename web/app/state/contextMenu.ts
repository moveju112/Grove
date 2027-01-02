import type { ContextMenuOption } from "@astryxdesign/core/ContextMenu";
import type { MouseEvent as ReactMouseEvent } from "react";

/// 우클릭 규칙: 항목은 Grove 메뉴, 글·입력·링크·미디어는 브라우저 메뉴, 버튼과 빈 곳은 아무 메뉴도 열지 않는다.
export type ContextMenuRequest = { label: string; items: ContextMenuOption[]; x: number; y: number };

// ⋯ 메뉴가 있는 행과 그 여는 버튼. 행을 우클릭하면 같은 메뉴를 연다.
export const CONTEXT_ROW = { "data-context-menu-row": "" } as const;
export const CONTEXT_TRIGGER = { "data-context-menu-trigger": "" } as const;
// 버튼으로 그렸지만 본문 글처럼 다루는 곳(파일 링크).
export const BROWSER_MENU = { "data-browser-menu": "" } as const;

const NATIVE = "input, textarea, [contenteditable]:not([contenteditable=false]), a[href], img:not([alt='']), video, audio, canvas, iframe, [data-browser-menu]";
const CONTROL = "button, select, summary, [role=button], [role=tab], [role=menu], [role=toolbar]";
const NAVIGATION = "nav, [role=navigation], [role=complementary], [role=banner], [role=tablist], [data-mobile-drawer]";

let show: ((request: ContextMenuRequest) => void) | null = null;

/// 여는 버튼이 없는 항목(탭·최근 대화)의 우클릭 메뉴를 연다. 터치는 끌기·스와이프 동작을 그대로 쓴다.
export function openContextMenu(event: ReactMouseEvent<HTMLElement>, label: string, items: ContextMenuOption[]) {
    if (event.defaultPrevented || isTouch(event.nativeEvent)) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    // 키보드로 연 메뉴는 좌표가 0일 수 있어 항목 아래에 둔다.
    const keyboard = event.clientX === 0 && event.clientY === 0;
    show?.({ label, items, x: keyboard ? box.left : event.clientX, y: keyboard ? box.bottom : event.clientY });
}

export function installContextMenu(onShow: (request: ContextMenuRequest) => void) {
    show = onShow;
    window.addEventListener("contextmenu", handle);
    return () => {
        show = null;
        window.removeEventListener("contextmenu", handle);
    };
}

function isTouch(event: Event) {
    return (event as PointerEvent).pointerType === "touch";
}

// 터미널·전송 버튼·탭처럼 직접 처리한 곳은 이미 기본 메뉴를 막았다.
function handle(event: MouseEvent) {
    const target = event.target;
    if (event.defaultPrevented || !(target instanceof Element) || target.closest(NATIVE)) return;
    const trigger = rowTrigger(target);
    if (trigger) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
        if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
        return;
    }
    // 터치의 길게 누르기는 글 선택이므로 막지 않는다.
    if (isTouch(event)) return;
    const control = target.closest(CONTROL) || (target.closest(NAVIGATION) && !target.closest("[role=alert]"));
    if (control || !textAt(target, event.clientX, event.clientY)) event.preventDefault();
}

function rowTrigger(target: Element) {
    const row = target.closest("[data-context-menu-row]");
    // 행 안에서 연 대화상자·메뉴는 행이 아니다.
    const layer = target.closest("dialog, [popover], [role=dialog]");
    if (!row || (layer && row.contains(layer))) return null;
    return row.querySelector<HTMLButtonElement>("[data-context-menu-trigger]:not(:disabled)");
}

/// 좌표에 실제 글자가 있는지 본다. 글 옆의 빈 곳은 가장 가까운 글자로 잡히므로 글자 영역까지 확인한다.
function textAt(target: Element, x: number, y: number) {
    const caret = document.caretPositionFromPoint?.(x, y);
    const range = caret ? null : document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? range?.startContainer;
    const offset = caret?.offset ?? range?.startOffset ?? 0;
    if (!(node instanceof Text) || !target.contains(node)) return false;
    const around = document.createRange();
    around.setStart(node, Math.max(0, offset - 1));
    around.setEnd(node, Math.min(node.length, offset + 1));
    return [...around.getClientRects()].some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
}
