import { useLayoutEffect, useMemo, useRef } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Prefs } from "../../state/device";
import { activityStyles } from "./activity.stylex";
import { perimeterGeometry } from "./vineGeometry";
import { GROWTH_STEM_LAYER_OPACITY, growthLayout, nodeKeyframes, passedFraction, TENDRIL_PATH } from "./growthGeometry";

const LEAF_PATH = "M0 0C2.5-4.2 8.5-5.6 13.5-1.2C9.5 3.4 3.2 3.4 0 0Z";
const LEAF_RIB = "M.8 0C4.5-1 8.5-1.3 12.4-1.1";

function GrowthLeaf({ light = false }: { light?: boolean }) {
    return <svg width="16" height="10" viewBox="-1 -6 16 10" {...stylex.props(activityStyles.canvas, activityStyles.growthLeaf, light && activityStyles.growthLight)}>
        <path data-vine-growth-leaf="" d={LEAF_PATH} fill="currentColor" />
        <path d={LEAF_RIB} fill="none" stroke="#fff" strokeWidth=".55" strokeLinecap="round" opacity=".45" />
    </svg>;
}

// 줄기는 dash 구간을 둘레 방향으로 옮겨 자라는 것처럼 보이고, 잎·덩굴손·새순은 HTML 타일의 transform·opacity만 움직인다.
export function VineGrowth({ width, height, trailLength, duration, groups, scale }: {
    width: number; height: number; trailLength: number; duration: number; groups: Prefs["sessionVineGroups"]; scale: number;
}) {
    const stems = useRef<SVGGElement>(null);
    const tiles = useRef<HTMLSpanElement>(null);
    const startedAt = useRef<Animation["startTime"]>(null);
    const layout = useMemo(() => growthLayout(width, height, perimeterGeometry(width, height), trailLength, groups, scale),
        [width, height, trailLength, groups, scale]);
    useLayoutEffect(() => {
        if (!layout) return;
        // 창 크기나 설정이 바뀌어 다시 만들어도 같은 재생 시각에서 이어간다.
        const startTime = startedAt.current ??= document.timeline.currentTime;
        const cycleMs = duration * 1000 / groups;
        const animations: Animation[] = [];
        const keep = (animation: Animation) => {
            if (startTime !== null) animation.startTime = startTime;
            animations.push(animation);
        };
        stems.current!.querySelectorAll<SVGPathElement>("[data-vine-growth-stem]").forEach((path, i) => {
            const from = layout.stems[i]!.length - layout.head;
            keep(path.animate([{ strokeDashoffset: String(from) }, { strokeDashoffset: String(from - layout.cycle) }],
                { duration: cycleMs, iterations: Infinity }));
        });
        tiles.current!.querySelectorAll<HTMLElement>("[data-vine-growth-node]").forEach((tile, i) => {
            const node = layout.nodes[i]!;
            keep(tile.animate(nodeKeyframes(node, layout.trail, layout.cycle), {
                duration: cycleMs, delay: -cycleMs * passedFraction(layout.head, node.distance, layout.cycle),
                iterations: Infinity, fill: "backwards",
            }));
        });
        tiles.current!.querySelectorAll<HTMLElement>("[data-vine-growth-bud]").forEach((bud, i) => {
            keep(bud.animate(layout.bud, {
                duration: duration * 1000, delay: -duration * 1000 * (((layout.head + i * layout.cycle) / layout.perimeter) % 1),
                iterations: Infinity, fill: "backwards",
            }));
        });
        return () => animations.forEach((animation) => animation.cancel());
    }, [layout, duration, groups]);
    if (!layout) return null;
    return <>
        <svg width="100%" height="100%" {...stylex.props(activityStyles.canvas)}>
            <g ref={stems} {...stylex.props(activityStyles.runner)}>
                {layout.stems.map((stem, i) => <path key={i} data-vine-growth-stem="" d={layout.path} pathLength={layout.perimeter}
                    fill="none" stroke="currentColor" strokeWidth={stem.width} strokeLinecap="round" opacity={GROWTH_STEM_LAYER_OPACITY}
                    strokeDasharray={`${stem.length} ${layout.cycle - stem.length}`} strokeDashoffset={stem.length - layout.head} />)}
            </g>
        </svg>
        <span ref={tiles} data-testid="session-vine-growth" {...stylex.props(activityStyles.runner)}>
            {layout.nodes.map((node, i) => <span key={i} data-vine-growth-node="" {...stylex.props(activityStyles.growthTile)}>
                {node.kind === "leaf" ? <GrowthLeaf />
                    : <svg width="16" height="14" viewBox="-2 -12 16 14" {...stylex.props(activityStyles.canvas, activityStyles.growthTendril)}>
                        <path d={TENDRIL_PATH} fill="none" stroke="currentColor" strokeWidth=".9" strokeLinecap="round" />
                    </svg>}
            </span>)}
            {Array.from({ length: groups }, (_, i) => <span key={`bud-${i}`} data-vine-growth-bud="" {...stylex.props(activityStyles.growthBud)}>
                <span {...stylex.props(activityStyles.growthBudLeaf(-22, .62 * scale))}><GrowthLeaf light /></span>
                <span {...stylex.props(activityStyles.growthBudLeaf(22, .55 * scale))}><GrowthLeaf /></span>
            </span>)}
        </span>
    </>;
}
