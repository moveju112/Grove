/** 영역이나 바로 아래 내용의 크기가 바뀔 때마다 넘치는지 다시 본다. */
export function watchOverflow(node: HTMLElement, report: (overflows: boolean) => void) {
    const sizes = new ResizeObserver(() => report(node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1));
    const observe = () => { sizes.disconnect(); for (const item of [node, ...node.children]) sizes.observe(item); };
    const children = new MutationObserver(observe);
    children.observe(node, { childList: true });
    observe();
    return () => { sizes.disconnect(); children.disconnect(); };
}
