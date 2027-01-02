// 겹쳐 열린 표면은 Escape 한 번에 맨 위 하나만 닫는다. 안에서 이미 처리한 Escape와 글자 조합 중인 Escape는 건드리지 않는다.
const open: { close: () => void }[] = [];

function onKeyDown(event: KeyboardEvent) {
    const top = open.at(-1);
    if (!top || event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    // 브라우저가 바깥 대화상자까지 닫지 않게 한다.
    event.preventDefault();
    top.close();
}

/** 열린 동안 Escape를 받는다. 돌려준 함수를 부르면 그만 받는다. */
export function closeOnEscape(close: () => void) {
    const entry = { close };
    if (!open.length) document.addEventListener("keydown", onKeyDown);
    open.push(entry);
    return () => {
        open.splice(open.indexOf(entry), 1);
        if (!open.length) document.removeEventListener("keydown", onKeyDown);
    };
}
