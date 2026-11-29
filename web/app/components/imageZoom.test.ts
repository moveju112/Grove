import { describe, expect, it } from "vitest";
import { FIT, clampZoom, maxScale, zoomTo, type ZoomBounds } from "./imageZoom";

const bounds: ZoomBounds = { image: { width: 300, height: 500 }, stage: { width: 340, height: 600 }, max: 4 };

describe("imageZoom", () => {
    it("가리킨 화소를 제자리에 두고 확대한다", () => {
        const zoomed = zoomTo(FIT, 2, 100, -50, bounds);
        expect(zoomed).toEqual({ scale: 2, x: -100, y: 50 });
        // 화면 좌표 = 이동 + 배율 × 사진 좌표
        expect(zoomed.x + zoomed.scale * 100).toBe(100);
    });

    it("배율을 맞춤 크기와 상한 사이로 제한하고 맞춤 크기에서는 이동을 되돌린다", () => {
        expect(zoomTo({ scale: 2, x: -100, y: 50 }, 0.2, 100, -50, bounds)).toEqual(FIT);
        expect(zoomTo(FIT, 99, 0, 0, bounds).scale).toBe(4);
    });

    it("확대한 사진이 영역 밖으로 벗어나지 않게 이동을 제한한다", () => {
        // 2배: 600×1000 사진, 340×600 영역 → 가로 ±130, 세로 ±200
        expect(clampZoom({ scale: 2, x: 999, y: -999 }, bounds)).toEqual({ scale: 2, x: 130, y: -200 });
        // 영역보다 작은 축은 가운데에 고정한다.
        expect(clampZoom({ scale: 1.1, x: 40, y: 0 }, bounds).x).toBe(0);
    });

    it("큰 원문은 원본 화소의 두 배까지 확대한다", () => {
        expect(maxScale({ width: 300, height: 500 }, 600)).toBe(4);
        expect(maxScale({ width: 300, height: 500 }, 3000)).toBe(20);
        expect(maxScale({ width: 0, height: 0 }, 3000)).toBe(4);
    });
});
