import * as stylex from "@stylexjs/stylex";

const desktop = "@media (min-width: 761px)";

export const activityStyles = stylex.create({
    overlay: {
        position: "absolute", inset: 0, zIndex: 4, overflow: "hidden",
        pointerEvents: "none", color: "var(--brand)",
        opacity: 0,
    },
    runner: {
        display: { default: "inline", "@media (prefers-reduced-motion: reduce)": "none" },
    },
    stem: {
        // 기존 모바일 경계(760px)까지는 같은 두께와 농도를 유지한다.
        strokeWidth: { default: .5, [desktop]: 1 },
        opacity: { default: .14, [desktop]: .55 },
    },
    leaf: {
        strokeWidth: { default: .3, [desktop]: .4 },
        transform: { default: "none", [desktop]: "scale(1.2)" },
        transformOrigin: "0 0",
    },
    leafTile: {
        position: "absolute", left: -1, top: -1, width: 7, height: 7,
        transformOrigin: "1px 1px",
    },
    canvas: { display: "block", overflow: "visible" },
    growthTile: {
        position: "absolute", left: 0, top: 0, width: 0, height: 0,
        transformOrigin: "0 0", opacity: 0,
    },
    growthBud: { position: "absolute", left: 0, top: 0, width: 0, height: 0, transformOrigin: "0 0" },
    growthBudLeaf: (angle: number, scale: number) => ({
        position: "absolute", left: 0, top: 0, width: 0, height: 0, transformOrigin: "0 0",
        transform: `rotate(${angle}deg) scale(${scale})`,
    }),
    // 잎 뿌리(0,0)가 타일 원점에 오도록 viewBox 시작점만큼 당긴다.
    growthLeaf: { position: "absolute", left: -1, top: -6 },
    growthTendril: { position: "absolute", left: -2, top: -12 },
    growthLight: { color: "color-mix(in oklab, var(--brand) 72%, white)" },
    // 타일의 회전 기준점(잎 뿌리)을 고정한 채 잎만 키운다.
    leafScale: (scale: number) => ({ transform: `scale(${scale})`, transformOrigin: "1px 1px" }),
});
