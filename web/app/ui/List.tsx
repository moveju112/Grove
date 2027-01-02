import * as stylex from "@stylexjs/stylex";
import { createContext, type MouseEvent, type ReactNode, type Ref, type RefObject, use } from "react";
import { type ElementProps, elementProps } from "./element";

const NAVIGATION = ':has(button[data-variant="navigation"])';

const styles = stylex.create({
    list: { display: "flex", flexDirection: "column", gap: "var(--spacing-0-5)", margin: 0, padding: 0, listStyleType: "none", overflowInline: "clip" },
    divided: { gap: 0 },
    // 번호 폭이 달라도 본문 시작선이 나란하도록 번호와 본문이 목록 전체의 두 열을 함께 쓴다.
    numbered: { display: "grid", gridTemplateColumns: "max-content minmax(0, 1fr)", columnGap: "var(--spacing-2)" },
    item: {
        display: "flex", alignItems: "center", gap: "var(--spacing-2)", position: "relative", boxSizing: "border-box",
        textAlign: "start", borderRadius: "var(--radius-element)",
        outline: { default: "none", ":has(:focus-visible)": "var(--focus-outline-width) var(--focus-outline-style) var(--focus-outline-color)" },
        outlineOffset: { default: 0, ":has(:focus-visible)": "var(--focus-outline-offset)" },
    },
    itemDivided: {
        borderRadius: 0,
        borderBlockEndWidth: { default: 1, ":last-child": 0 }, borderBlockEndStyle: "solid", borderBlockEndColor: "var(--color-border)",
    },
    itemNumbered: { display: "grid", gridTemplateColumns: "subgrid", gridColumn: "1 / -1" },
    firstLine: { alignItems: "baseline" },
    pressable: {
        cursor: "pointer", transitionProperty: "background-color", transitionDuration: "var(--duration-fast-min)", transitionTimingFunction: "var(--ease-standard)",
        backgroundColor: { default: "transparent", ":hover": { default: null, "@media (hover: hover)": "var(--color-overlay-hover)" }, ":active": "var(--color-overlay-pressed)" },
    },
    row: { display: "flex", alignItems: "inherit", alignSelf: "stretch", gap: "inherit", minWidth: 0 },
    rowFirstLine: { alignSelf: "baseline" },
    content: { display: "flex", flexDirection: "column", flexGrow: 1, flexBasis: 0, minWidth: 0, textAlign: "start" },
    action: { cursor: "inherit", color: "inherit", outline: "none" },
    label: { color: "var(--color-text-primary)", fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)" },
    description: { color: "var(--color-text-secondary)", fontSize: "var(--text-supporting-size)", lineHeight: "var(--text-supporting-leading)" },
    oneLine: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    side: { display: "flex", flexShrink: 0 },
    end: { marginInlineStart: "auto" },
    // 아이콘·버튼만 있는 칸도 본문 첫 줄 글자의 밑선에 맞춘다.
    sideFirstLine: {
        alignItems: "center",
        "::before": { content: '"\\200B"', inlineSize: 0, overflow: "hidden", fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)" },
    },
    bulletBox: {
        alignSelf: "baseline", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: "var(--spacing-4)",
        marginTop: "calc((1em * var(--text-body-leading) - 6px) / 2)",
    },
    bullet: { width: 6, height: 6, borderRadius: "50%", backgroundColor: "var(--color-text-primary)" },
    number: {
        alignSelf: "baseline", display: "flex", justifyContent: "flex-end", flexShrink: 0, minWidth: "var(--spacing-4)", whiteSpace: "nowrap",
        color: "var(--color-text-primary)", fontSize: "var(--text-body-size)", lineHeight: "var(--text-body-leading)", fontVariantNumeric: "tabular-nums",
        "::before": { content: 'counter(grove-list) "."' },
    },
    counted: { counterIncrement: "grove-list" },
});
// 줄 안의 탐색 버튼이 높이를 정하므로 줄 자체의 위아래 여백은 없앤다.
const densities = stylex.create({
    compact: { paddingInline: 0, paddingBlock: { default: "var(--spacing-1)", [NAVIGATION]: 0 }, minHeight: { default: null, [NAVIGATION]: 32 } },
    balanced: { paddingInline: "var(--spacing-2)", paddingBlock: { default: "var(--spacing-2)", [NAVIGATION]: 0 }, minHeight: { default: null, [NAVIGATION]: 32 } },
});
// 여백이 있는 목록에서는 번호가 줄 여백 안쪽으로 걸린다.
const hangs = stylex.create({ compact: { "::before": { marginInlineStart: 0 } }, balanced: { "::before": { marginInlineStart: "calc(-1 * var(--spacing-2))" } } });

type Marker = "none" | "disc" | "decimal";
type Density = keyof typeof densities;
const ListStyle = createContext<{ density: Density; hasDividers: boolean; listStyle: Marker }>({ density: "balanced", hasDividers: false, listStyle: "none" });

export type ListProps = ElementProps & {
    ref?: Ref<any>;
    /** compact는 좌우 여백 없이 부모의 시작선에 붙는다. */
    density?: Density;
    hasDividers?: boolean;
    listStyle?: Marker;
    start?: number;
    children?: ReactNode;
};

export function List({ density = "balanced", hasDividers = false, listStyle = "none", start = 1, xstyle, className, style, ...props }: ListProps) {
    const numbered = listStyle === "decimal";
    const Tag = numbered ? "ol" : "ul";
    const styled = stylex.props(styles.list, numbered && styles.numbered, hasDividers && styles.divided, xstyle);
    // list-style을 지우면 일부 화면 낭독기가 목록으로 읽지 않으므로 역할을 명시한다.
    return <ListStyle value={{ density, hasDividers, listStyle }}>
        <Tag {...props} {...(numbered && start !== 1 ? { start } : undefined)} role="list"
            {...elementProps("list", { density }, styled, className, numbered ? { counterReset: `grove-list ${start - 1}`, ...style } : style)} />
    </ListStyle>;
}

export type ListItemProps = Omit<ElementProps, "onClick"> & {
    ref?: Ref<HTMLLIElement>;
    label: ReactNode;
    description?: ReactNode;
    startContent?: ReactNode;
    endContent?: ReactNode;
    align?: "center" | "first-line";
    onClick?: () => void;
    /** 줄의 빈 곳을 누르면 대신 눌릴 줄 안의 버튼. */
    interactiveRef?: RefObject<HTMLElement | null>;
};

export function ListItem({ label, description, startContent, endContent, align = "center", onClick, interactiveRef, xstyle, className, style, ...props }: ListItemProps) {
    const { density, hasDividers, listStyle } = use(ListStyle);
    const firstLine = align === "first-line", numbered = listStyle === "decimal";
    const styled = stylex.props(
        styles.item, densities[density], firstLine && styles.firstLine, (onClick || interactiveRef) && styles.pressable,
        numbered && [styles.itemNumbered, styles.counted], hasDividers && styles.itemDivided, xstyle,
    );
    const press = onClick || interactiveRef ? (event: MouseEvent<HTMLLIElement>) => {
        if (belongsToControl(event) || selectsText(event.currentTarget)) return;
        if (onClick) onClick(); else interactiveRef!.current?.click();
    } : undefined;
    const words = <>
        <span {...stylex.props(styles.label, typeof label === "string" && styles.oneLine)}>{label}</span>
        {shows(description) && <span {...stylex.props(styles.description, typeof description === "string" && styles.oneLine)}>{description}</span>}
    </>;
    const body = <>
        {shows(startContent) && <span {...stylex.props(styles.side, firstLine && styles.sideFirstLine)}>{startContent}</span>}
        {onClick ? <button type="button" onClick={onClick} {...stylex.props(styles.content, styles.action)}>{words}</button>
            : <span {...stylex.props(styles.content)}>{words}</span>}
        {shows(endContent) && <span {...stylex.props(styles.side, styles.end, firstLine && styles.sideFirstLine)}>{endContent}</span>}
    </>;
    return <li {...props} {...elementProps("item", { density, align }, styled, ["astryx-list-item", className].filter(Boolean).join(" "), style)} onClick={press}>
        {listStyle === "disc" && <span {...stylex.props(styles.bulletBox)}><span {...stylex.props(styles.bullet)} /></span>}
        {numbered ? <><span {...stylex.props(styles.number, hangs[density])} /><span {...stylex.props(styles.row, firstLine && styles.rowFirstLine)}>{body}</span></> : body}
    </li>;
}

const shows = (node: ReactNode) => node !== undefined && node !== null && node !== false && node !== true && node !== "";

function belongsToControl(event: MouseEvent<HTMLElement>) {
    const control = (event.target as Element).closest('button, a, input, select, textarea, [role="button"], [role="link"], dialog, [popover]');
    return !!control && control !== event.currentTarget;
}

// 글을 끌어 고른 뒤 손을 떼는 것은 누른 것이 아니다.
function selectsText(row: HTMLElement) {
    const selection = document.getSelection();
    return !!selection && !selection.isCollapsed && row.contains(selection.anchorNode);
}
