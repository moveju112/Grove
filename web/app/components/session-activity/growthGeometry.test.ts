import { describe, expect, it } from "vitest";
import { GROWTH_STEM_STEP, growthLayout, headDistances, leafSpring, nodeState, passedFraction, pointAt, stemPoint } from "./growthGeometry";
import { mixWithWhite } from "./growthCanvas";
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
        const node = layout.nodes[0]!;
        expect(nodeState(node, 0, layout.trail).opacity).toBeGreaterThan(.9);
        expect(nodeState(node, layout.trail, layout.trail).opacity).toBe(0);
        expect(nodeState(node, layout.trail + 1, layout.trail).opacity).toBe(0);
        const opacities = [0, .25, .5, .75, 1].map((share) => nodeState(node, layout.trail * share, layout.trail).opacity);
        expect(opacities.every((value, i) => i === 0 || value <= opacities[i - 1]!)).toBe(true);
        // 잎은 열릴 때 살짝 넘쳤다가 자리를 잡는다.
        expect(Math.max(...[0, .2, .4, .6, .8, 1].map(leafSpring))).toBeGreaterThan(1);
        expect(nodeState(node, node.grow * .5, layout.trail).scale).toBeGreaterThan(nodeState(node, 0, layout.trail).scale);
    });
    it("어느 재생 시각에도 새순이 지난 꼬리 안의 잎만 보이고 나머지 둘레의 잎은 숨는다", () => {
        const layout = growthLayout(1118, 769, geometry, 520, 2, 1)!;
        for (const elapsed of [0, 3000, 11_000, 23_999]) {
            const [head] = headDistances(layout, elapsed, 24, 2);
            const opacities = layout.nodes.map((node) => nodeState(node, layout.cycle * passedFraction(head!, node.distance, layout.cycle), layout.trail).opacity);
            expect(opacities.filter((value) => value > .5).length).toBeGreaterThan(5);
            expect(opacities.filter((value) => value === 0).length).toBeGreaterThan(opacities.length / 3);
        }
    });
    it("새순은 한 주기 동안 둘레를 한 바퀴 돌고 무리끼리 같은 간격을 유지한다", () => {
        const layout = growthLayout(1118, 769, geometry, 520, 3, 1)!;
        const [start] = headDistances(layout, 0, 24, 3);
        expect(start).toBeCloseTo(layout.head);
        expect(headDistances(layout, 24_000, 24, 3)[0]).toBeCloseTo(layout.head);
        expect(headDistances(layout, 6000, 24, 3)[0]).toBeCloseTo((layout.head + layout.perimeter / 4) % layout.perimeter);
        const heads = headDistances(layout, 1234, 24, 3);
        expect((heads[1]! - heads[0]! + layout.perimeter) % layout.perimeter).toBeCloseTo(layout.cycle);
    });
    it("줄기 점은 둘레를 일정 간격으로 덮는다", () => {
        const layout = growthLayout(1118, 769, geometry, 520, 2, 1)!;
        expect(layout.points.length / 2).toBe(Math.ceil(geometry.perimeter / GROWTH_STEM_STEP));
        expect(layout.points[0]).toBeCloseTo(stemPoint(geometry, 0).x, 4);
    });
    it("밝은 잎 색은 CSS color-mix(in oklab, 색 72%, white)와 같은 계산이다", () => {
        expect(mixWithWhite("rgb(47, 125, 85)", 1)).toBe("rgb(47, 125, 85)");
        expect(mixWithWhite("rgb(47, 125, 85)", 0)).toBe("rgb(255, 255, 255)");
        expect(mixWithWhite("oklab(0.5 0 0)", .72)).toBe("oklab(0.5 0 0)");
    });
    it("시작 시각의 재생 위치는 새순과 잎의 거리 차이를 따른다", () => {
        expect(passedFraction(100, 100, 1000)).toBe(0);
        expect(passedFraction(100, 50, 1000)).toBeCloseTo(.05);
        expect(passedFraction(100, 150, 1000)).toBeCloseTo(.95);
    });
});
