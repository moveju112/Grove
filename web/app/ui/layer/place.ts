export type Side = "above" | "below" | "after";
export type Align = "start" | "center" | "end";
export type Rect = { left: number; top: number; width: number; height: number };

/** 화면 가장자리와 띄우는 거리. */
const EDGE = 12;
const clamp = (value: number, from: number, to: number) => Math.max(from, Math.min(value, to));

/** 기준 요소 옆에 놓을 자리. 모자라면 반대쪽으로 넘기고, 그래도 넘치면 화면 안으로 민다. */
export function place(anchor: Rect, size: { width: number; height: number }, view: Rect, side: Side, align: Align, gap: number) {
    const right = anchor.left + anchor.width, bottom = anchor.top + anchor.height;
    const minLeft = view.left + EDGE, minTop = view.top + EDGE;
    const maxLeft = view.left + view.width - EDGE - size.width, maxTop = view.top + view.height - EDGE - size.height;
    const fits = (left: number) => left >= minLeft && left <= maxLeft;
    let left: number, top: number, above = side === "above";
    if (side === "after") {
        left = right + gap;
        if (!fits(left) && fits(anchor.left - gap - size.width)) left = anchor.left - gap - size.width;
        top = anchor.top;
    } else {
        const up = anchor.top - gap - size.height, down = bottom + gap;
        const upFits = up >= minTop, downFits = down <= maxTop;
        // 두 쪽 다 모자라면 넓은 쪽을 쓴다.
        if (above ? !upFits : !downFits) above = upFits || (!downFits && anchor.top - view.top > view.top + view.height - bottom);
        top = above ? up : down;
        const start = anchor.left, end = right - size.width;
        left = align === "center" ? anchor.left + (anchor.width - size.width) / 2 : align === "start" ? start : end;
        if (align !== "center" && !fits(left)) { const other = align === "start" ? end : start; if (fits(other)) left = other; }
    }
    return { left: clamp(left, minLeft, Math.max(minLeft, maxLeft)), top: clamp(top, minTop, Math.max(minTop, maxTop)), above };
}
