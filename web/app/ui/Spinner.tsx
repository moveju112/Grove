import * as stylex from "@stylexjs/stylex";

const turn = stylex.keyframes({ to: { transform: "rotate(360deg)" } });
const styles = stylex.create({
    spinner: {
        display: "inline-block", verticalAlign: "middle", flexShrink: 0, width: 20, height: 20, fill: "none", willChange: "transform",
        animationName: turn, animationTimingFunction: "linear", animationIterationCount: "infinite",
        animationDuration: { default: "var(--duration-slow-min)", "@media (prefers-reduced-motion: reduce)": "3s" },
    },
    ring: { stroke: "currentColor", strokeWidth: 3 },
    track: { strokeOpacity: 0.3 },
    arc: { strokeLinecap: "round" },
});

/** 글자색을 따르는 진행 표시. 상태는 옆의 글이 전한다. */
export function Spinner() {
    return <svg viewBox="0 0 20 20" aria-hidden="true" className={`astryx-spinner ${stylex.props(styles.spinner).className}`}>
        <circle cx="10" cy="10" r="7" {...stylex.props(styles.ring, styles.track)} />
        <circle cx="10" cy="10" r="7" pathLength="8" strokeDasharray="3 5" transform="rotate(-90 10 10)" {...stylex.props(styles.ring, styles.arc)} />
    </svg>;
}
