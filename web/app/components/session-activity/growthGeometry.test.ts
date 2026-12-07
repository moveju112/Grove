import { describe, expect, it } from "vitest";
import { growthLayout, leafSpring, nodeKeyframes, passedFraction, pointAt, stemPoint } from "./growthGeometry";
import { perimeterGeometry } from "./vineGeometry";

const geometry = perimeterGeometry(1118, 769);

describe("자라는 줄기", () => {
    it("둘레 위치는 끊김 없이 이어지고 시작점으로 돌아온다", () => {
        let previous = pointAt(geometry, 0);
        for (let d = 2; d <= geometry.perimeter; d += 2) {
            const next = pointAt(geometry, d);
            expect(Math.hypot(next.x - previous.x, next.y - previous.y)).toBeLessThan(2.01);
            previous = next;
        }
        expect(pointAt(geometry, geometry.perimeter).x).toBeCloseTo(pointAt(geometry, 0).x);
    });
    it("물결치는 줄기는 테두리 안쪽에 있고 시작점에서 끊기지 않는다", () => {
        const start = stemPoint(geometry, 0), end = stemPoint(geometry, geometry.perimeter - .01);
        expect(Math.hypot(start.x - end.x, start.y - end.y)).toBeLessThan(.1);
        for (let d = 0; d < geometry.perimeter; d += 5) {
            const { x, y } = stemPoint(geometry, d);
            expect(x).toBeGreaterThan(3);
            expect(y).toBeGreaterThan(3);
            expect(x).toBeLessThan(1118 - 3);
            expect(y).toBeLessThan(769 - 3);
        }
    });
    it("꼬리는 줄기 사이 간격을 넘지 않고, 크기 설정은 잎 수를 줄이며 잎을 키운다", () => {
        const base = growthLayout(1118, 769, geometry, 520, 2, 1)!;
        expect(base.trail).toBe(520);
        expect(growthLayout(390, 600, perimeterGeometry(390, 600), 760, 7, 1)!.trail).toBeLessThan(perimeterGeometry(390, 600).perimeter / 7);
        const large = growthLayout(1118, 769, geometry, 520, 2, 2)!;
        expect(large.nodes.length).toBeLessThan(base.nodes.length);
        expect(large.nodes[0]!.size).toBe(base.nodes[0]!.size * 2);
        expect(base.stems.map((stem) => stem.length)).toEqual([520, 416, 312, 208, 104].map((value) => expect.closeTo(value, 6)));
    });
    it("잎은 새순이 지난 뒤 피었다가 꼬리에서 사라지고 다음 새순까지 숨는다", () => {
        const layout = growthLayout(1118, 769, geometry, 520, 2, 1)!;
        const frames = nodeKeyframes(layout.nodes[0]!, layout.trail, layout.cycle);
        const offsets = frames.map((frame) => frame.offset!);
        expect(offsets[0]).toBe(0);
        expect(offsets.at(-1)).toBe(1);
        expect(offsets.every((offset, i) => i === 0 || offset >= offsets[i - 1]!)).toBe(true);
        expect(frames[0]!.opacity).toBeGreaterThan(.9);
        expect(frames.at(-2)!.offset).toBeCloseTo(layout.trail / layout.cycle);
        expect(frames.at(-2)!.opacity).toBe(0);
        expect(frames.at(-1)!.opacity).toBe(0);
        expect(Math.max(...[0, .2, .4, .6, .8, 1].map(leafSpring))).toBeGreaterThan(1);
    });
    it("시작 시각의 재생 위치는 새순과 잎의 거리 차이를 따른다", () => {
        expect(passedFraction(100, 100, 1000)).toBe(0);
        expect(passedFraction(100, 50, 1000)).toBeCloseTo(.05);
        expect(passedFraction(100, 150, 1000)).toBeCloseTo(.95);
    });
});
