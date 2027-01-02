const STOPS = "a[href], area[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable=false])";

/** Tab으로 갈 수 있는 요소를 화면 순서대로 찾는다. */
export function tabStops(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(STOPS)].filter((node) => node.tabIndex >= 0 && !node.matches(":disabled")
        && !node.closest("[hidden], [inert]") && node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible");
}
