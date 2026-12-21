import { GROWTH_STEM_LAYER_OPACITY, GROWTH_STEM_STEP, headDistances, nodeState, passedFraction, stemPoint, TENDRIL_PATH, type GrowthLayout } from "./growthGeometry";

// 잎·잎맥·덩굴손 모양은 이전 SVG 타일과 같은 좌표다. 타일 원점(잎 뿌리)이 노드 위치에 온다.
export const GROWTH_LEAF_PATH = "M0 0C2.5-4.2 8.5-5.6 13.5-1.2C9.5 3.4 3.2 3.4 0 0Z";
export const GROWTH_LEAF_RIB = "M.8 0C4.5-1 8.5-1.3 12.4-1.1";
// 새순 두 잎: [회전(도), 크기 배율, 밝은 잎 여부]. 밝은 잎을 먼저 그려 기본 잎이 위에 온다.
const BUD_LEAVES = [[-22, .62, true], [22, .55, false]] as const;

export type GrowthPaint = { main: string; light: string };
type Shapes = { leaf: Path2D; rib: Path2D; tendril: Path2D };
let shapes: Shapes | null = null;
const shapesOnce = (): Shapes => shapes ??= { leaf: new Path2D(GROWTH_LEAF_PATH), rib: new Path2D(GROWTH_LEAF_RIB), tendril: new Path2D(TENDRIL_PATH) };

const srgbToLinear = (c: number) => c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
const linearToSrgb = (c: number) => c <= .0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - .055;

/// CSS color-mix(in oklab, color share%, white)와 같은 계산. 계산된 rgb() 문자열만 섞고 그 밖의 형식은 그대로 돌려준다.
export function mixWithWhite(color: string, share: number): string {
    const match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(color);
    if (!match) return color;
    const oklab = (r: number, g: number, b: number) => {
        const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
        const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
        const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
        return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
    };
    const [r, g, b] = match.slice(1, 4).map((value) => srgbToLinear(Number(value) / 255));
    const a = oklab(r!, g!, b!), w = oklab(1, 1, 1);
    const [L, A, B] = a.map((value, i) => value * share + w[i]! * (1 - share));
    const l = Math.pow(L! + .3963377774 * A! + .2158037573 * B!, 3);
    const m = Math.pow(L! - .1055613458 * A! - .0638541728 * B!, 3);
    const s = Math.pow(L! - .0894841775 * A! - 1.291485548 * B!, 3);
    const rgb = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
    return `rgb(${rgb.map((value) => Math.round(Math.max(0, Math.min(1, linearToSrgb(value))) * 255)).join(", ")})`;
}

/// 둘레 거리 구간 [from, to]의 줄기 선. 저장한 점을 잇고 양 끝은 보간한다.
function traceStem(ctx: CanvasRenderingContext2D, layout: GrowthLayout, from: number, to: number) {
    const { points } = layout;
    const count = points.length / 2;
    const at = (distance: number): [number, number] => {
        const t = distance / GROWTH_STEM_STEP;
        const i = Math.floor(t), f = t - i;
        const a = ((i % count) + count) % count, b = (a + 1) % count;
        return [points[a * 2]! + (points[b * 2]! - points[a * 2]!) * f, points[a * 2 + 1]! + (points[b * 2 + 1]! - points[a * 2 + 1]!) * f];
    };
    const [sx, sy] = at(from);
    ctx.moveTo(sx, sy);
    for (let i = Math.floor(from / GROWTH_STEM_STEP) + 1; i * GROWTH_STEM_STEP < to; i++) {
        const index = ((i % count) + count) % count;
        ctx.lineTo(points[index * 2]!, points[index * 2 + 1]!);
    }
    const [ex, ey] = at(to);
    ctx.lineTo(ex, ey);
}

function drawLeaf(ctx: CanvasRenderingContext2D, fill: string, alpha: number) {
    const { leaf, rib } = shapesOnce();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.fill(leaf);
    ctx.globalAlpha = alpha * .45;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = .55;
    ctx.stroke(rib);
}

/// 한 프레임. 줄기 층 → 잎·덩굴손 → 새순 순서로 이전 SVG·타일의 겹침 순서를 유지한다.
export function drawGrowth(ctx: CanvasRenderingContext2D, layout: GrowthLayout, elapsedMs: number, duration: number, groups: number, dpr: number, paint: GrowthPaint) {
    const heads = headDistances(layout, elapsedMs, duration, groups);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = paint.main;
    ctx.globalAlpha = GROWTH_STEM_LAYER_OPACITY;
    for (const stem of layout.stems) {
        ctx.lineWidth = stem.width;
        ctx.beginPath();
        // 새순이 시작점을 지나도 끊기지 않게 음수 거리는 저장한 점을 한 바퀴 돌려 읽는다.
        for (const head of heads) traceStem(ctx, layout, head - stem.length, head);
        ctx.stroke();
    }
    const { tendril } = shapesOnce();
    for (const node of layout.nodes) {
        const age = layout.cycle * passedFraction(heads[0]!, node.distance, layout.cycle);
        const { opacity, scale } = nodeState(node, age, layout.trail);
        if (opacity <= .004) continue;
        const radians = node.angle * Math.PI / 180;
        const cos = Math.cos(radians) * scale * dpr, sin = Math.sin(radians) * scale * dpr;
        ctx.setTransform(cos, sin, -sin, cos, node.x * dpr, node.y * dpr);
        if (node.kind === "leaf") drawLeaf(ctx, paint.main, opacity);
        else {
            ctx.globalAlpha = opacity;
            ctx.strokeStyle = paint.main;
            ctx.lineWidth = .9;
            ctx.stroke(tendril);
        }
    }
    for (const head of heads) {
        const { x, y, angle } = stemPoint(layout.geometry, head, layout.scale);
        for (const [turn, size, light] of BUD_LEAVES) {
            const radians = (angle + turn) * Math.PI / 180;
            const cos = Math.cos(radians) * size * layout.scale * dpr, sin = Math.sin(radians) * size * layout.scale * dpr;
            ctx.setTransform(cos, sin, -sin, cos, x * dpr, y * dpr);
            drawLeaf(ctx, light ? paint.light : paint.main, 1);
        }
    }
    ctx.globalAlpha = 1;
}
