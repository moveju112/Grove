import * as stylex from "@stylexjs/stylex";
import { type ElementProps, elementProps } from "./element";

const styles = stylex.create({
    keys: { display: "inline-flex", alignItems: "center", gap: "var(--spacing-1)", flexShrink: 0 },
    key: {
        display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: "var(--spacing-5)", height: "var(--spacing-5)", minHeight: "1lh",
        paddingInline: "var(--spacing-1)", borderRadius: "var(--radius-inner)", backgroundColor: "var(--color-neutral)",
        borderBottomWidth: 2, borderBottomStyle: "solid", borderBottomColor: "var(--color-border-emphasized)",
        color: "var(--color-text-primary)", fontFamily: "var(--font-family-body)", fontSize: "var(--text-supporting-size)",
        fontWeight: "var(--font-weight-medium)", lineHeight: "var(--text-supporting-leading)", userSelect: "none",
    },
});
const APPLE: Record<string, string> = { meta: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" };
const OTHER: Record<string, string> = { meta: "Win", ctrl: "Ctrl", alt: "Alt", shift: "Shift" };
const SYMBOLS: Record<string, string> = { enter: "↵", backspace: "⌫", tab: "⇥", up: "↑", down: "↓", left: "←", right: "→", escape: "Esc" };
const NAMES: Record<string, string> = {
    meta: "Meta", ctrl: "Control", alt: "Alt", shift: "Shift", enter: "Enter", backspace: "Backspace", escape: "Escape", tab: "Tab",
    up: "위쪽 화살표", down: "아래쪽 화살표", left: "왼쪽 화살표", right: "오른쪽 화살표",
};
const isApple = () => typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.platform);

/** `ctrl+shift+t`처럼 적은 단축키. 화면 낭독기에는 기호 대신 키 이름을 읽어 준다. */
export function Kbd({ keys, xstyle, className, style, ...props }: ElementProps & { keys: string }) {
    const parts = keys.split("+").map((key) => key.trim().toLowerCase());
    const modifiers = isApple() ? APPLE : OTHER;
    return <span {...props} role="img" aria-label={parts.map((key) => NAMES[key] ?? key.toUpperCase()).join(" + ")}
        {...elementProps("kbd", {}, stylex.props(styles.keys, xstyle), className, style)}>
        {parts.map((key, index) => <kbd key={index} aria-hidden="true" {...stylex.props(styles.key)}>{modifiers[key] ?? SYMBOLS[key] ?? key.toUpperCase()}</kbd>)}
    </span>;
}
