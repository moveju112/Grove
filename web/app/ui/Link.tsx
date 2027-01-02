import * as stylex from "@stylexjs/stylex";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import type { AnchorHTMLAttributes, ReactNode, Ref } from "react";
import { elementProps } from "./element";
import { DrawnIcon, signs } from "./Icon";
import { Text, type TextProps } from "./Text";
import { VisuallyHidden } from "./VisuallyHidden";

const styles = stylex.create({
    link: {
        display: "inline-flex", alignItems: "center", gap: "var(--spacing-0-5)", fontFamily: "inherit", fontSize: "inherit", lineHeight: "inherit", fontWeight: "inherit",
        color: {
            default: "var(--color-text-accent)",
            ":hover": { default: null, "@media (hover: hover)": "color-mix(in srgb, var(--color-text-accent), var(--color-tint-hover) 15%)" },
        },
        backgroundColor: { default: null, ":active": "var(--color-overlay-pressed)" },
        textDecoration: { default: "none", ":hover": { default: null, "@media (hover: hover)": "underline" } },
        cursor: "pointer", transitionProperty: "color, text-decoration", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)",
        outline: { default: "none", ":focus-visible": "var(--focus-outline-width) var(--focus-outline-style) var(--focus-outline-color)" },
        outlineOffset: { default: 0, ":focus-visible": "var(--focus-outline-offset)" },
    },
    underlined: { textDecoration: "underline" },
});

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "title" | "type"> & {
    ref?: Ref<HTMLAnchorElement>;
    href: string;
    type?: TextProps["type"];
    weight?: TextProps["weight"];
    hasUnderline?: boolean;
    /** 새 탭으로 여는 바깥 주소. 아이콘과 낭독용 안내를 붙인다. */
    isExternalLink?: boolean;
    tooltip?: string;
    xstyle?: stylex.StyleXStyles;
    children?: ReactNode;
};

export function Link({ type = "body", weight, hasUnderline = false, isExternalLink = false, tooltip, target = isExternalLink ? "_blank" : undefined, rel, xstyle, className, style, children, ...props }: LinkProps) {
    const link = <a target={target} rel={target === "_blank" ? [...new Set(["noopener", "noreferrer", ...(rel?.split(/\s+/) ?? [])])].join(" ") : rel}
        {...elementProps("link", {}, stylex.props(styles.link, hasUnderline && styles.underlined, xstyle), className, style)} {...props}>
        <Text type={type} weight={weight} color="inherit">{children}</Text>
        {isExternalLink && <><DrawnIcon glyph={signs.externalLink} size={12} /><VisuallyHidden>(새 탭에서 열기)</VisuallyHidden></>}
    </a>;
    return tooltip ? <Tooltip content={tooltip} placement="above">{link}</Tooltip> : link;
}
