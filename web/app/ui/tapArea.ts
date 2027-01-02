const MIN = 44;
const SMALL = ".astryx-button, .astryx-info-tip, input[type=\"checkbox\"]";
const TAKEN = "a[href], button, input, select, textarea, summary, label, [contenteditable], [role], [tabindex]:not([tabindex=\"-1\"])";

/** 손끝이 작은 버튼을 살짝 비껴 빈 곳에 닿으면 가장 가까운 버튼을 누른 것으로 본다. 버튼마다 44px 안에서만 받는다. */
export function installTapArea(root: Document = document): () => void {
    const onClick = (event: MouseEvent) => {
        if (!event.isTrusted || (event as PointerEvent).pointerType !== "touch" || !(event.target instanceof Element)) return;
        const { clientX: x, clientY: y, target } = event;
        // 글자 선택이나 다른 조작을 가로채지 않는다. 묶음·대화상자처럼 역할만 있는 바깥 상자는 빈 곳으로 본다.
        const owner = target.closest(TAKEN);
        if (owner && !owner.matches("[role=\"group\"], [role=\"dialog\"], [role=\"tabpanel\"], [role=\"list\"], [role=\"listitem\"], [role=\"region\"], [role=\"toolbar\"]")) return;
        let nearest: HTMLElement | undefined, shortest = Infinity;
        for (const item of (owner ?? root).querySelectorAll<HTMLElement>(SMALL)) {
            if (item.matches(":disabled, [aria-disabled=\"true\"]")) continue;
            const box = item.getBoundingClientRect();
            const dx = Math.max(box.left - x, 0, x - box.right), dy = Math.max(box.top - y, 0, y - box.bottom);
            if (!box.width || dx > (MIN - box.width) / 2 || dy > (MIN - box.height) / 2) continue;
            const distance = Math.hypot(dx, dy);
            if (distance < shortest) { nearest = item; shortest = distance; }
        }
        if (!nearest) return;
        const box = nearest.getBoundingClientRect(), top = root.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
        if (!top || !nearest.contains(top)) return;
        event.stopPropagation();
        nearest.click();
    };
    root.addEventListener("click", onClick, true);
    return () => root.removeEventListener("click", onClick, true);
}
