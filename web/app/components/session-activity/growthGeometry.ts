import { inset, type perimeterGeometry } from "./vineGeometry";

type Geometry = ReturnType<typeof perimeterGeometry>;
export type GrowthNode = {
    kind: "leaf" | "tendril"; tone: "main" | "light";
    x: number; y: number; angle: number; distance: number;
    size: number; opacity: number; grow: number;
};

// 자라는 줄기: 줄기 끝(새순)이 둘레를 시계 방향으로 돌고, 지나간 자리의 잎이 피었다가 꼬리 쪽부터 옅어진다.
export const GROWTH_TRAIL_FACTOR = 5;
export const GROWTH_LEAF_SPACING = 24;
const HEAD_PHASE = .18;
// [꼬리에서 끝까지의 비율, 굵기]. 짧은 층일수록 끝에 가까워 겹친 농도와 굵기가 끝으로 갈수록 커진다.
export const GROWTH_STEM_LAYERS = [[1, .7], [.8, .9], [.6, 1.1], [.4, 1.3], [.2, 1.6]] as const;
export const GROWTH_STEM_LAYER_OPACITY = .2;

const clamp = (value: number) => Math.max(0, Math.min(1, value));
// 잎이 열릴 때 살짝 넘쳤다가 자리를 잡는 감쇠 진동.
export function leafSpring(t: number) {
    t = clamp(t);
    return t === 0 ? 0 : 1 - Math.cos(t * Math.PI * 2.2) * Math.exp(-5.5 * t) * (1 - t * .15);
}

/// 둘레 위 거리의 위치와 진행 방향(도). 경로는 perimeterGeometry와 같다.
export function pointAt(geometry: Geometry, distance: number) {
    const { right, bottom, radius, horizontal, vertical, perimeter } = geometry;
    let d = ((distance % perimeter) + perimeter) % perimeter;
    const arc = Math.PI * radius / 2;
    const corner = (cx: number, cy: number, start: number) => (s: number): [number, number, number] => {
        const a = s / radius + start;
        return [cx + radius * Math.sin(a), cy - radius * Math.cos(a), a * 180 / Math.PI];
    };
    const segments: [number, (s: number) => [number, number, number]][] = [
        [horizontal, (s) => [inset + radius + s, inset, 0]],
        [arc, corner(right - radius, inset + radius, 0)],
        [vertical, (s) => [right, inset + radius + s, 90]],
        [arc, corner(right - radius, bottom - radius, Math.PI / 2)],
        [horizontal, (s) => [right - radius - s, bottom, 180]],
        [arc, corner(inset + radius, bottom - radius, Math.PI)],
        [vertical, (s) => [inset, bottom - radius - s, 270]],
        [arc, corner(inset + radius, inset + radius, Math.PI * 1.5)],
    ];
    for (const [length, at] of segments) {
        if (d <= length) {
            const [x, y, angle] = at(d);
            return { x, y, angle };
        }
        d -= length;
    }
    return { x: inset + radius, y: inset, angle: 0 };
}

/// 테두리 안쪽으로 물결치는 줄기 위치. 둘레에 정수 번 들어가는 주기로 시작점에서 끊기지 않게 잇는다.
export function stemPoint(geometry: Geometry, distance: number, scale = 1) {
    const { x, y, angle } = pointAt(geometry, distance);
    const turn = 2 * Math.PI * distance / geometry.perimeter;
    const wave = (period: number) => Math.max(1, Math.round(geometry.perimeter / (2 * Math.PI * period)));
    const offset = (5.5 + 2.4 * Math.sin(wave(21) * turn) + 1.2 * Math.sin(wave(7.3) * turn)) * scale;
    const radians = angle * Math.PI / 180;
    return { x: x - Math.sin(radians) * offset, y: y + Math.cos(radians) * offset, angle };
}

/// 줄기 점 간격(px). canvas는 이 점을 이어 그리고 양 끝은 보간해 새순 이동이 계단처럼 보이지 않게 한다.
export const GROWTH_STEM_STEP = 2;

export function growthLayout(width: number, height: number, geometry: Geometry, trailLength: number, groups: number, scale: number) {
    const { perimeter } = geometry;
    if (geometry.radius <= 0 || width <= 0 || height <= 0) return null;
    const cycle = perimeter / groups;
    // 줄기끼리 겹치지 않게 한 무리 간격 안에서 꼬리가 끝난다.
    const trail = Math.min(trailLength * scale, cycle * .85);
    const count = Math.ceil(perimeter / GROWTH_STEM_STEP);
    const points = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
        const p = stemPoint(geometry, i * GROWTH_STEM_STEP, scale);
        points[i * 2] = p.x;
        points[i * 2 + 1] = p.y;
    }
    const spacing = GROWTH_LEAF_SPACING * scale;
    const nodes: GrowthNode[] = [];
    for (let k = 0; k * spacing < perimeter - spacing / 2; k++) {
        const distance = k * spacing;
        const { x, y, angle } = stemPoint(geometry, distance, scale);
        const base = { x, y, distance, grow: 70 * scale };
        nodes.push({ ...base, kind: "leaf", tone: "main", angle: angle + (k % 2 ? 52 : -52), size: 1.05 * scale, opacity: .95 });
        if (k % 2 === 0) nodes.push({ ...base, kind: "leaf", tone: "main", angle: angle + 128, size: .9 * scale, opacity: .9 });
        if (k % 5 === 2) nodes.push({ ...base, kind: "tendril", tone: "main", angle: angle + 18, size: .9 * scale, opacity: .8, grow: 120 * scale });
    }
    return {
        geometry, scale, points, perimeter, cycle, trail, nodes,
        head: HEAD_PHASE * perimeter,
        stems: GROWTH_STEM_LAYERS.map(([share, stroke]) => ({ length: trail * share, width: stroke * Math.sqrt(scale) })),
    };
}
export type GrowthLayout = NonNullable<ReturnType<typeof growthLayout>>;

/// 재생 시각의 무리별 새순 위치(둘레 거리). 한 바퀴는 duration초이고 무리는 cycle 간격으로 뒤따른다.
export function headDistances(layout: GrowthLayout, elapsedMs: number, duration: number, groups: number): number[] {
    const travelled = (elapsedMs / (duration * 1000)) * layout.perimeter;
    return Array.from({ length: groups }, (_, i) => (((layout.head + travelled + i * layout.cycle) % layout.perimeter) + layout.perimeter) % layout.perimeter);
}

/// 새순이 지나간 뒤의 나이(거리)에 따른 잎·덩굴손 크기. 잎은 감쇠 진동으로 열리고 덩굴손은 곧게 자란다.
export function nodeScale(node: GrowthNode, age: number): number {
    return node.kind === "leaf"
        ? node.size * (.55 + .5 * leafSpring(age / node.grow))
        : node.size * Math.max(.05, clamp(age / node.grow));
}

/// 나이에 따른 잎 상태. 꼬리 쪽부터 옅어지고 꼬리를 지나면 다음 새순이 올 때까지 숨는다.
export function nodeState(node: GrowthNode, age: number, trail: number): { opacity: number; scale: number } {
    if (age > trail) return { opacity: 0, scale: nodeScale(node, trail) };
    return { opacity: node.opacity * clamp(1 - Math.pow(age / trail, 2.2)), scale: nodeScale(node, age) };
}

/// 시작 시각에 이미 지난 비율. 새순은 head에서 출발해 cycle마다 같은 자리를 지난다.
export function passedFraction(head: number, distance: number, cycle: number) {
    return (((head - distance) / cycle) % 1 + 1) % 1;
}

/// 덩굴손 모양(끝에서 말리는 나선). 시안과 같은 식으로 한 번 계산한다.
export const TENDRIL_PATH = (() => {
    const points: string[] = [];
    for (let i = 0; i <= 40; i++) {
        const t = i / 40, r = 9 * (1 - t * .78), th = t * Math.PI * 2.6;
        points.push((t * 10 + r * Math.sin(th) * .55).toFixed(2) + " " + (-r * (1 - Math.cos(th)) * .55).toFixed(2));
    }
    return "M" + points.join("L");
})();
