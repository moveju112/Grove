import * as stylex from "@stylexjs/stylex";
import { contextMeterStyles as styles } from "./context-meter.stylex";

export function UsageRing({ progress, large = false }: { progress: number | null; large?: boolean }) {
    // 작은 링은 22px로 그려 선 굵기가 3px이 된다.
    const radius = large ? 54 : 51.8;
    return <svg viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth={large ? 9 : 16.4}
        aria-hidden="true" {...stylex.props(large ? styles.largeRing : styles.ring)}>
        <circle cx="60" cy="60" r={radius} {...stylex.props(large ? styles.largeTrack : styles.track)} />
        {progress !== null && progress > 0 && <circle cx="60" cy="60" r={radius} pathLength="100"
            strokeLinecap="round" transform="rotate(-90 60 60)" strokeDasharray={`${progress} ${100 - progress}`} />}
    </svg>;
}
