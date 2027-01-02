import * as stylex from "@stylexjs/stylex";

const hover = "linear-gradient(var(--color-overlay-hover), var(--color-overlay-hover))";
const pressed = "linear-gradient(var(--color-overlay-pressed), var(--color-overlay-pressed))";
const enabled = ":where(:not(:disabled,[aria-disabled=\"true\"]))";

/** 배경색 위에 덧칠하는 hover·누름 표시. 손가락 화면에서는 hover가 남지 않게 누름만 보인다. */
export const pressStyles = stylex.create({
    overlay: {
        backgroundImage: {
            default: null,
            [enabled]: { default: null, ":hover": { default: null, "@media (hover: hover)": hover }, ":active": pressed },
        },
    },
});
