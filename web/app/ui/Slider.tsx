import * as stylex from "@stylexjs/stylex";
import { type CSSProperties, useId } from "react";
import { elementProps } from "./element";
import { Field } from "./Field";

const THUMB = {
    boxSizing: "border-box", width: 20, height: 20, borderWidth: 0, borderStyle: "none", borderRadius: "var(--radius-full)", backgroundColor: "var(--color-accent)", cursor: "grab",
} as const;
const TRACK = {
    height: 4, borderRadius: "var(--radius-full)", backgroundImage: "linear-gradient(to right, var(--color-accent) var(--filled), var(--color-track) var(--filled))",
} as const;
const styles = stylex.create({
    row: { display: "flex", alignItems: "center", gap: "var(--spacing-2)" },
    input: {
        appearance: "none", flexGrow: 1, flexBasis: 0, minWidth: 0, width: 0, margin: 0, backgroundColor: "transparent", cursor: "pointer",
        height: { default: 20, "@media (pointer: coarse)": 24 },
        "::-webkit-slider-runnable-track": TRACK,
        "::-webkit-slider-thumb": { ...THUMB, appearance: "none", marginTop: -8 },
        "::-moz-range-track": TRACK,
        "::-moz-range-thumb": THUMB,
    },
    value: { fontFamily: "var(--font-family-body)", fontSize: "var(--text-label-size)", color: "var(--color-text-primary)", whiteSpace: "nowrap", flexShrink: 0 },
});

export type SliderProps = { label: string; min: number; max: number; value: number; onChange: (value: number) => void; formatValue: (value: number) => string };

/** native range를 그대로 써서 키보드·터치 조작을 브라우저에 맡긴다. */
export function Slider({ label, min, max, value, onChange, formatValue }: SliderProps) {
    const id = useId();
    // 손잡이 가운데까지 칠한다. 손잡이는 트랙 밖으로 나가지 않으므로 양끝에서 반지름만큼 들어와 있다.
    const filled = { "--filled": `calc(10px + ${(value - min) / (max - min)} * (100% - 20px))` } as CSSProperties;
    return <Field inputId={id} label={label} isLabelHidden>
        <div {...elementProps("slider", {}, stylex.props(styles.row))}>
            <input id={id} type="range" min={min} max={max} value={value} aria-valuetext={formatValue(value)} onChange={(event) => onChange(event.target.valueAsNumber)}
                {...elementProps("slider-control", {}, stylex.props(styles.input), undefined, filled)} />
            <span {...stylex.props(styles.value)}>{formatValue(value)}</span>
        </div>
    </Field>;
}
