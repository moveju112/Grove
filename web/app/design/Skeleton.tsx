import * as stylex from "@stylexjs/stylex";
import { type SizeValue, elementProps } from "../ui/element";

const styles = stylex.create({
    skeleton: { backgroundColor: "color-mix(in srgb, var(--text) 13%, transparent)", opacity: { default: 0.25, "@media (forced-colors: active)": 1 } },
    1: { borderRadius: "var(--radius-inner)" },
    3: { borderRadius: "var(--radius-container)" },
    rounded: { borderRadius: "var(--radius-full)" },
});

// 연결 복구를 기다리는 동안에도 반복 애니메이션 없이 모양을 유지한다.
export function Skeleton({ width = "100%", height = "100%", radius = 3 }: { width?: SizeValue; height?: SizeValue; radius?: 1 | 3 | "rounded" }) {
    return <div aria-hidden="true" {...elementProps("skeleton", {}, stylex.props(styles.skeleton, styles[radius]), undefined, { width, height })} />;
}
