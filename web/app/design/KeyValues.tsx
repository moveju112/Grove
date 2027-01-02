import * as stylex from "@stylexjs/stylex";
import { Fragment, type HTMLAttributes, type ReactNode } from "react";
import { elementProps } from "../ui/element";
import { Text } from "../ui/Text";
import { contentStyles } from "./content.stylex";

const styles = stylex.create({
    list: { display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", columnGap: "var(--spacing-4)", rowGap: "var(--spacing-2)", alignItems: "baseline", margin: 0, padding: 0 },
    cell: { margin: 0, minHeight: 24, wordBreak: "break-word", fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)", color: "var(--color-text-primary)" },
    label: { display: "flex", alignItems: "center", fontWeight: "var(--font-weight-medium)", color: "var(--color-text-secondary)" },
});

/** 용어와 값을 두 열로 나란히 둔다. 값은 링크·코드도 받는다. */
export function KeyValues({ items, supporting = false, className, style, ...props }: Omit<HTMLAttributes<HTMLElement>, "children"> & {
    items: readonly (readonly [string, ReactNode])[];
    supporting?: boolean;
}) {
    return <dl {...props} {...elementProps("metadata-list", {}, stylex.props(styles.list), className, style)}>
        {items.map(([label, value], index) => <Fragment key={index}>
            <dt {...stylex.props(styles.cell, styles.label)}>{label}</dt>
            <dd {...stylex.props(styles.cell)}><Text type={supporting ? "supporting" : "body"} xstyle={contentStyles.plainText}>{value}</Text></dd>
        </Fragment>)}
    </dl>;
}
