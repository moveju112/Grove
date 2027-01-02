import * as stylex from "@stylexjs/stylex";
import { createContext, type HTMLAttributes, type ReactNode, type TableHTMLAttributes, type TdHTMLAttributes, type ThHTMLAttributes, use, useCallback, useState } from "react";
import { elementProps } from "./element";
import { watchOverflow } from "./overflow";

const styles = stylex.create({
    // 감싼 카드의 끝까지 펼쳐 가로로 넘겨도 여백에서 잘리지 않게 한다.
    scroller: {
        overflowX: "auto",
        marginInline: "calc(-1 * var(--container-padding-inline-start, 0px))",
        width: "calc(100% + var(--container-padding-inline-start, 0px) + var(--container-padding-inline-end, 0px))",
        marginTop: { default: null, ":first-child": "calc(-1 * var(--container-padding-block-start, 0px))" },
        marginBottom: { default: null, ":last-child": "calc(-1 * var(--container-padding-block-end, 0px))" },
        outlineOffset: { default: null, ":focus-visible": -3 },
    },
    // 넘치지 않을 때도 막으면 감싼 스크롤 영역이 손가락으로 밀리지 않는다.
    contained: { overscrollBehaviorX: "contain" },
    table: { width: "100%", borderCollapse: "collapse", borderSpacing: 0, tableLayout: "auto", color: "var(--color-text-primary)" },
    row: { "--row-line": { default: "1px", ":last-child": "0px" } },
    cell: {
        boxSizing: "border-box", paddingBlock: "var(--spacing-1)", maxWidth: 0, overflow: "hidden", verticalAlign: "middle", fontSize: "var(--text-body-size)",
        // 호출부가 paddingInline 하나로 바꿀 수 있게 양끝 값을 변수로 넘긴다.
        paddingInline: "var(--cell-start) var(--cell-end)",
        "--cell-start": { default: "var(--spacing-2)", ":first-child": "max(var(--container-padding-inline-start, var(--spacing-2)), var(--spacing-2))" },
        "--cell-end": { default: "var(--spacing-2)", ":last-child": "max(var(--container-padding-inline-end, var(--spacing-2)), var(--spacing-2))" },
    },
    wrap: { overflowWrap: "break-word", wordBreak: "break-word" },
    truncate: { textOverflow: "ellipsis", whiteSpace: "nowrap" },
    line: { borderBottomWidth: "var(--row-line)", borderBottomStyle: "solid", borderBottomColor: "var(--color-border)" },
    header: {
        fontSize: "var(--text-label-size)", fontWeight: "var(--font-weight-semibold)", color: "var(--color-text-secondary)", textAlign: "start", verticalAlign: null,
        borderBottomWidth: 1, borderBottomStyle: "solid", borderBottomColor: "var(--color-border)",
    },
});

type Styled = { xstyle?: stylex.StyleXStyles };
const TableStyle = createContext<{ dividers: "rows" | "none"; textOverflow: "wrap" | "truncate" }>({ dividers: "rows", textOverflow: "wrap" });

export function Table({ dividers = "rows", textOverflow = "wrap", xstyle, className, style, ...props }: TableHTMLAttributes<HTMLTableElement> & Styled & {
    dividers?: "rows" | "none"; textOverflow?: "wrap" | "truncate"; children?: ReactNode;
}) {
    const [overflows, setOverflows] = useState(false);
    const watch = useCallback((node: HTMLDivElement | null) => node ? watchOverflow(node, setOverflows) : undefined, []);
    return <TableStyle value={{ dividers, textOverflow }}>
        <div ref={watch} role="group" aria-label={props["aria-label"] ?? "표"} tabIndex={overflows ? 0 : undefined} data-scrollable-inline={overflows || undefined}
            {...elementProps("table-scroll-wrapper", {}, stylex.props(styles.scroller, overflows && styles.contained))}>
            <table {...elementProps("table", {}, stylex.props(styles.table, xstyle), className, style)} {...props} />
        </div>
    </TableStyle>;
}

export function TableHeader(props: HTMLAttributes<HTMLTableSectionElement>) {
    return <thead {...props} />;
}

export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>) {
    return <tbody {...props} />;
}

export function TableRow({ xstyle, className, style, ...props }: HTMLAttributes<HTMLTableRowElement> & Styled) {
    return <tr {...elementProps("table-row", {}, stylex.props(styles.row, xstyle), className, style)} {...props} />;
}

export function TableCell({ xstyle, className, style, ...props }: TdHTMLAttributes<HTMLTableCellElement> & Styled) {
    const { dividers, textOverflow } = use(TableStyle);
    return <td {...elementProps("table-cell", {}, stylex.props(styles.cell, styles[textOverflow], dividers === "rows" && styles.line, xstyle), className, style)} {...props} />;
}

export function TableHeaderCell({ xstyle, className, style, ...props }: ThHTMLAttributes<HTMLTableCellElement> & Styled) {
    return <th {...elementProps("table-header-cell", {}, stylex.props(styles.cell, styles.truncate, styles.header, xstyle), className, style)} {...props} />;
}
