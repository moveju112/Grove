import { expect, test } from "vitest";
import { place } from "./place";

const view = { left: 0, top: 0, width: 400, height: 600 };
const size = { width: 120, height: 200 };

test("기준 요소 아래에 간격을 두고, 정한 쪽 끝을 맞춘다", () => {
    const anchor = { left: 100, top: 50, width: 40, height: 30 };
    expect(place(anchor, size, view, "below", "start", 4)).toEqual({ left: 100, top: 84, above: false });
    expect(place({ ...anchor, left: 200 }, size, view, "below", "end", 4).left).toBe(120);
    expect(place({ ...anchor, left: 200 }, size, view, "below", "center", 4).left).toBe(160);
});

test("아래가 모자라면 위로, 위가 모자라면 아래로 넘긴다", () => {
    expect(place({ left: 100, top: 500, width: 40, height: 30 }, size, view, "below", "start", 4)).toMatchObject({ top: 296, above: true });
    expect(place({ left: 100, top: 50, width: 40, height: 30 }, size, view, "above", "start", 4)).toMatchObject({ top: 84, above: false });
});

test("위아래가 모두 모자라면 넓은 쪽을 쓰되 화면 안에 둔다", () => {
    const tall = { width: 120, height: 400 };
    expect(place({ left: 100, top: 350, width: 40, height: 30 }, tall, view, "below", "start", 4)).toMatchObject({ top: 12, above: true });
    expect(place({ left: 100, top: 220, width: 40, height: 30 }, tall, view, "above", "start", 4)).toMatchObject({ top: 188, above: false });
});

test("옆이 모자라면 반대쪽 끝을 맞추고, 그래도 넘치면 가장자리까지 민다", () => {
    expect(place({ left: 340, top: 50, width: 40, height: 30 }, size, view, "below", "start", 4).left).toBe(260);
    expect(place({ left: 395, top: 50, width: 5, height: 30 }, size, view, "below", "start", 4).left).toBe(268);
});

test("옆으로 펼치는 메뉴는 오른쪽이 모자라면 왼쪽에 연다", () => {
    expect(place({ left: 50, top: 50, width: 100, height: 30 }, size, view, "after", "start", 0)).toMatchObject({ left: 150, top: 50 });
    expect(place({ left: 200, top: 50, width: 150, height: 30 }, size, view, "after", "start", 0).left).toBe(80);
});

test("키보드가 가려 줄어든 화면의 시작점을 기준으로 한다", () => {
    expect(place({ left: 100, top: 110, width: 40, height: 30 }, size, { left: 0, top: 100, width: 400, height: 300 }, "above", "start", 4)).toMatchObject({ top: 144, above: false });
});
