import * as stylex from "@stylexjs/stylex";
import type { ButtonHTMLAttributes, Ref } from "react";
import { type SizeValue, elementProps } from "../ui/element";
import { pressStyles } from "../ui/press.stylex";
import { Stack } from "../ui/Stack";

const styles = stylex.create({
    button: {
        position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "var(--spacing-2)", minWidth: 0, maxWidth: "100%",
        padding: "var(--spacing-2) var(--spacing-3)", borderWidth: 0, borderStyle: "none", borderRadius: "var(--radius-element)", boxShadow: "none",
        fontFamily: "inherit", fontSize: 13, lineHeight: "var(--text-label-leading)", fontWeight: 400, whiteSpace: "nowrap",
        cursor: { default: "pointer", ":is(:disabled,[aria-disabled=\"true\"])": "default" },
        transform: {
            default: null,
            ":active:where(:not(:disabled,[aria-disabled=\"true\"]))": { default: "scale(0.98)", "@media (pointer: coarse)": null, "@media (prefers-reduced-motion: reduce)": null },
        },
        transitionProperty: "background-image, background-color, color, opacity, transform", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-fast)", "@media (prefers-reduced-motion: reduce)": "0s" },
    },
    disabled: { opacity: 0.5 },
    iconOnly: { aspectRatio: "1 / 1", padding: 0, flexShrink: 0, maxWidth: "none" },
    icon: { display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: "1rem", height: "1rem", fontSize: "1rem" },
    iconTouch: { width: "1.25rem", height: "1.25rem", fontSize: "1.25rem" },
    label: { overflow: "hidden", minWidth: 0 },
    // 탐색·설정의 짧은 제목도 왼쪽에 두도록 글자 칸을 끝까지 채운다.
    labelFill: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
    width: (width: SizeValue) => ({ width }),
});
const sizes = stylex.create({
    sm: { height: "max(var(--size-element-sm), 1lh)" },
    md: { height: "max(var(--size-element-md), 1lh)" },
    lg: { height: "max(var(--size-element-lg), 1lh)", minHeight: 44 },
});
const variants = stylex.create({
    primary: { backgroundColor: "var(--color-accent)", color: "var(--color-on-accent)" },
    secondary: { backgroundColor: "var(--color-neutral)", color: "var(--color-text-primary)" },
    ghost: { backgroundColor: "transparent", color: "var(--color-text-primary)" },
    destructive: { backgroundColor: "var(--color-error-muted)", color: "var(--color-on-error-muted)" },
});
// 배경 없이 놓이는 버튼. 눌린 항목(aria-pressed·aria-current)만 배경으로 표시한다.
const quiet = stylex.create({
    base: {
        backgroundColor: { default: "transparent", ":hover:where(:not(:disabled,[aria-disabled=\"true\"]))": "var(--hover)" },
        color: "var(--text)", textAlign: "start",
    },
    selected: { backgroundColor: "var(--sel)" },
    selectedIcon: { backgroundColor: "var(--sel)", color: "var(--accent)" },
    selectedChoice: { backgroundColor: "var(--sel)", color: "var(--text)" },
});
const looks = stylex.create({
    "inline-link": { height: "auto", minHeight: 28, padding: 0 },
    icon: { height: 32, minHeight: 32, color: "var(--muted)" },
    navigation: { height: 32, minHeight: 32, padding: "0 var(--spacing-2)", fontSize: 12, lineHeight: "18px", justifyContent: "flex-start" },
    choice: { height: 32, minHeight: 32, padding: "0 var(--spacing-2)", fontSize: 12, color: "var(--muted)" },
    "settings-menu": { height: "auto", minHeight: 36, padding: "var(--spacing-2) var(--spacing-3)", justifyContent: "flex-start" },
    menu: { height: 32, minHeight: 32, padding: "0 var(--spacing-2)", color: "var(--muted)" },
    disclosure: { height: "auto", minHeight: 32, padding: 0, fontSize: 12, justifyContent: "flex-start" },
    send: { width: 36, height: 36, minHeight: 36, borderRadius: "50%", backgroundColor: "var(--text)", color: "var(--panel)" },
});
// 기본 높이의 조용한 버튼은 좌우 여백이 한 단계 넓다.
const roomy = stylex.create({ inline: { padding: "0 var(--spacing-3)" } });
const touch = stylex.create({
    navigation: { height: 40, minHeight: 40, fontSize: "var(--font-size)" },
    choice: { height: 44, minHeight: 44 },
});

const APPEARANCE = {
    link: "inline-link",
    icon: "icon",
    navigation: "navigation",
    choice: "choice",
    settings: "settings-menu",
    menu: "menu",
    disclosure: "disclosure",
    send: "send",
} as const;

const DEFAULT_WIDTH: Partial<Record<keyof typeof APPEARANCE, SizeValue>> = {
    navigation: "100%", settings: "100%", icon: 32, menu: 32,
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    ref?: Ref<HTMLButtonElement>;
    variant?: keyof typeof variants;
    density?: "compact" | "touch";
    appearance?: keyof typeof APPEARANCE;
    xstyle?: stylex.StyleXStyles;
    width?: SizeValue;
};

/** 폼 제출·취소·native disabled·ref 계약을 그대로 두는 공용 버튼. */
export function Button({ children, disabled, type = "submit", variant = "primary", density, appearance, width, xstyle, className, style, ...props }: ButtonProps) {
    const size = density === "touch" ? "lg" : density === "compact" ? "sm" : "md";
    const look = appearance && APPEARANCE[appearance];
    const iconOnly = appearance === "icon" || appearance === "send";
    const fill = appearance === "navigation" || appearance === "settings";
    const pressed = String(props["aria-pressed"]) === "true", current = props["aria-current"] === "page";
    const fixedWidth = width ?? (appearance && DEFAULT_WIDTH[appearance]);
    const styled = stylex.props(
        styles.button, pressStyles.overlay, sizes[size], iconOnly && styles.iconOnly,
        look ? [look !== "send" && quiet.base, looks[look]] : variants[variant],
        size === "md" && (look === "navigation" || look === "choice" || look === "menu") && roomy.inline,
        size === "lg" && (look === "navigation" || look === "choice") && touch[look],
        current && fill && quiet.selected,
        pressed && (look === "icon" ? quiet.selectedIcon : look === "choice" && quiet.selectedChoice),
        (disabled || props["aria-disabled"] === true) && styles.disabled, fixedWidth != null && styles.width(fixedWidth), xstyle,
    );
    return <button {...props} type={type} disabled={disabled} aria-disabled={disabled || props["aria-disabled"] || undefined}
        {...elementProps("button", { variant: look ?? variant, size }, styled, className, style)}>
        {iconOnly ? <span {...stylex.props(styles.icon, size === "lg" && styles.iconTouch)}>{children}</span>
            : <span {...stylex.props(styles.label, fill && styles.labelFill)}>
                <Stack as="span" direction="horizontal" data-grove-button-content="" width="100%" gap={2} align="center" justify={appearance ? "start" : "center"}>{children}</Stack>
            </span>}
    </button>;
}
