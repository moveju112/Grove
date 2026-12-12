import * as stylex from "@stylexjs/stylex";
import { contextMeterStyles as styles } from "./context-meter.stylex";

export function UsageRing({ progress, large = false }: { progress: number | null; large?: boolean }) {
    const radius = large ? 54 : 45;
    return <svg viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth={large ? 9 : 10}
        aria-hidden="true" {...stylex.props(large ? styles.largeRing : styles.ring)}>
        <circle cx="60" cy="60" r={radius} {...stylex.props(large ? styles.largeTrack : styles.track)} />
        {progress !== null && progress > 0 && <circle cx="60" cy="60" r={radius} pathLength="100"
            strokeLinecap="round" transform="rotate(-90 60 60)" strokeDasharray={`${progress} ${100 - progress}`} />}
    </svg>;
}
