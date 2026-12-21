import { useLayoutEffect, useMemo, useRef } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Prefs } from "../../state/device";
import { activityStyles } from "./activity.stylex";
import { perimeterGeometry } from "./vineGeometry";
import { growthLayout } from "./growthGeometry";
import { drawGrowth, mixWithWhite, type GrowthPaint } from "./growthCanvas";

/// 프레임 간격 상한(ms). 새순은 초당 수백 px보다 느리게 움직여 30fps에서도 끊겨 보이지 않는다.
export const GROWTH_FRAME_MS = 1000 / 30;

// 줄기·잎·새순을 영역마다 canvas 하나에 그린다. 잎마다 DOM 타일과 무한 애니메이션을 두면
// 둘레 길이에 비례해 수백 개의 합성 레이어가 생기고 줄기 dash 애니메이션이 매 프레임 페인트를 일으킨다.
export function VineGrowth({ width, height, trailLength, duration, groups, scale }: {
    width: number; height: number; trailLength: number; duration: number; groups: Prefs["sessionVineGroups"]; scale: number;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const startedAt = useRef<number | null>(null);
    const layout = useMemo(() => growthLayout(width, height, perimeterGeometry(width, height), trailLength, groups, scale),
        [width, height, trailLength, groups, scale]);
    useLayoutEffect(() => {
        const node = canvas.current;
        const ctx = node?.getContext("2d");
        if (!layout || !node || !ctx) return;
        // 창 크기나 설정이 바뀌어 다시 만들어도 같은 재생 시각에서 이어간다.
        const startTime = startedAt.current ??= performance.now();
        let paint: GrowthPaint | null = null, drawnAt = -Infinity, frame = 0;
        // 색은 테마가 바뀔 때만 다시 읽는다. 매 프레임 계산된 스타일을 읽으면 스타일 재계산을 강제한다.
        const repaint = () => { paint = null; };
        const themeObserver = new MutationObserver(repaint);
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
        const scheme = matchMedia("(prefers-color-scheme: dark)");
        scheme.addEventListener("change", repaint);
        const render = (now: number) => {
            frame = requestAnimationFrame(render);
            // rAF 시각이 화면 주기에 맞춰 조금씩 흔들리므로 간격의 일부를 여유로 둔다.
            if (now - drawnAt < GROWTH_FRAME_MS * .8) return;
            drawnAt = now;
            const dpr = window.devicePixelRatio || 1;
            const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
            if (node.width !== pixelWidth || node.height !== pixelHeight) {
                node.width = pixelWidth;
                node.height = pixelHeight;
            }
            if (!paint) {
                const main = getComputedStyle(node).color;
                paint = { main, light: mixWithWhite(main, .72) };
            }
            drawGrowth(ctx, layout, now - startTime, duration, groups, dpr, paint);
        };
        render(performance.now());
        return () => {
            cancelAnimationFrame(frame);
            themeObserver.disconnect();
            scheme.removeEventListener("change", repaint);
        };
    }, [layout, width, height, duration, groups]);
    if (!layout) return null;
    return <canvas ref={canvas} data-testid="session-vine-growth" aria-hidden="true" {...stylex.props(activityStyles.runner, activityStyles.growthCanvas)} />;
}
