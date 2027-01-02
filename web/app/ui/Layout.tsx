import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { type ElementProps, type SizeValue, elementProps } from "./element";

const styles = stylex.create({
    header: { flexShrink: 0, borderBlockEndWidth: 1, borderBlockEndStyle: "solid", borderBlockEndColor: "var(--color-border)" },
    panel: { boxSizing: "border-box", flexShrink: 0, overflow: "clip" },
    // 디자인 CSS가 좁은 화면에서 바꿀 수 있도록 인라인이 아닌 클래스로 정한다.
    height: (height: SizeValue) => ({ height }),
    width: (width: SizeValue) => ({ width }),
});

/** 화면 맨 위 가로줄. 아래 선이 본문과 나눈다. */
export function LayoutHeader({ height, xstyle, className, style, ...props }: ElementProps & { height: SizeValue } & { children?: ReactNode }) {
    return <div {...elementProps("layout-header", {}, stylex.props(styles.header, styles.height(height), xstyle), className, style)} {...props} />;
}

/** 폭이 고정된 옆 영역. */
export function LayoutPanel({ width, xstyle, className, style, ...props }: ElementProps & { ref?: Ref<HTMLDivElement>; width: SizeValue } & { children?: ReactNode }) {
    return <div {...elementProps("layout-panel", {}, stylex.props(styles.panel, styles.width(width), xstyle), className, style)} {...props} />;
}
