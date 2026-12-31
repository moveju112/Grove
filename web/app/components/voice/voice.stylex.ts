import * as stylex from "@stylexjs/stylex";

// 녹음 중임을 색과 정지 아이콘으로 함께 알린다. 반복 효과는 쓰지 않는다.
export const voiceStyles = stylex.create({
    recording: { color: "var(--err)", backgroundColor: "var(--sel)" },
});
