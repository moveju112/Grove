import * as stylex from "@stylexjs/stylex";
import type { ReactNode, Ref } from "react";
import { type ElementProps, elementProps } from "./element";
import { pressStyles } from "./press.stylex";

const styles = stylex.create({
    list: { display: "flex", flexDirection: "column", flex: 1, gap: "var(--spacing-0-5)", maxHeight: "100%", overflowY: "auto", padding: "var(--spacing-1)" },
    item: {
        display: "flex", alignItems: "center", gap: "var(--spacing-2)", width: "100%", paddingInline: "var(--spacing-3)", paddingBlock: "var(--spacing-2)", borderRadius: "var(--radius-inner)",
        fontFamily: "var(--font-family-body)", fontSize: "var(--text-label-size)", color: "var(--color-text-primary)", backgroundColor: "transparent", textAlign: "start", userSelect: "none", cursor: "pointer",
    },
    selected: { backgroundColor: "var(--color-accent-muted)" },
});

/** 입력 중에 고르는 추천 목록. 초점은 입력창에 남고 입력창이 `aria-activedescendant`로 고른 항목을 알린다. */
export function SuggestionList({ label, xstyle, className, style, ...props }: ElementProps & { ref?: Ref<HTMLDivElement>; label: string; children: ReactNode }) {
    return <div {...props} role="listbox" aria-label={label} {...elementProps("suggestion-list", {}, stylex.props(styles.list, xstyle), className, style)} />;
}

export function SuggestionItem({ isSelected, onSelect, children, ...props }: Omit<ElementProps, "onSelect" | "xstyle"> & { isSelected: boolean; onSelect: () => void; children: ReactNode }) {
    return <div {...props} role="option" aria-selected={isSelected}
        // 누르는 동안 입력창이 초점을 잃지 않는다.
        onMouseDown={(event) => event.preventDefault()} onClick={onSelect}
        {...elementProps("suggestion-item", {}, stylex.props(styles.item, pressStyles.overlay, isSelected && styles.selected))}>{children}</div>;
}
