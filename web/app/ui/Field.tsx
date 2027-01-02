import * as stylex from "@stylexjs/stylex";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import type { ReactNode } from "react";
import { type SizeValue, elementProps } from "./element";

const styles = stylex.create({
    field: { display: "flex", flexDirection: "column", isolation: "isolate", minWidth: 0 },
    gap: { gap: "var(--spacing-1)" },
    width: (width: SizeValue) => ({ width }),
    label: {
        display: "flex", alignItems: "center", gap: "var(--spacing-1)", fontFamily: "var(--font-family-body)", fontSize: "var(--text-label-size)",
        lineHeight: "var(--text-label-leading)", fontWeight: "var(--font-weight-medium)", color: "var(--color-text-secondary)", cursor: "pointer",
    },
    disabled: { color: "var(--color-text-disabled)", cursor: "default" },
    required: { fontWeight: "var(--font-weight-normal)", fontSize: "var(--text-supporting-size)", lineHeight: "var(--text-supporting-leading)" },
    row: { display: "inline-flex", alignItems: "center", verticalAlign: "top", gap: "var(--spacing-1)" },
    rowHidden: { display: "contents" },
    hidden: {
        position: "absolute", top: 0, insetInlineStart: 0, width: 1, height: 1, margin: -1, padding: 0, overflow: "hidden",
        clip: "rect(0, 0, 0, 0)", whiteSpace: "nowrap", pointerEvents: "none", userSelect: "none",
    },
    // 이름을 숨긴 칸의 도움말은 키보드 초점을 받을 때만 드러난다.
    tipHidden: {
        position: { default: "absolute", ":focus-visible": "relative" }, alignSelf: "flex-start", whiteSpace: "nowrap",
        clip: { default: "rect(0, 0, 0, 0)", ":focus-visible": "auto" }, overflow: { default: "hidden", ":focus-visible": "visible" },
    },
});

export type FieldLabelProps = {
    label: string;
    isLabelHidden?: boolean;
    isRequired?: boolean;
    isDisabled?: boolean;
    labelTooltip?: string;
};

export function FieldLabel({ label, inputId, isLabelHidden = false, isRequired = false, isDisabled = false, labelTooltip }: FieldLabelProps & { inputId: string }) {
    const text = <label htmlFor={inputId} {...elementProps("field-label", {}, stylex.props(styles.label, isDisabled && styles.disabled, isLabelHidden && styles.hidden))}>
        {label}
        {isRequired && <span {...stylex.props(styles.required)}><span aria-hidden="true"> ∙ </span>필수</span>}
    </label>;
    if (!labelTooltip) return text;
    return <span {...stylex.props(styles.row, isLabelHidden && styles.rowHidden)}>
        {text}
        <InfoTip content={labelTooltip} label={`${label} 도움말`} xstyle={isLabelHidden ? styles.tipHidden : undefined} />
    </span>;
}

/** 이름과 입력 요소를 세로로 묶는다. */
export function Field({ inputId, width, children, ...label }: FieldLabelProps & { inputId: string; width?: SizeValue; children: ReactNode }) {
    return <div {...elementProps("field", {}, stylex.props(styles.field, !label.isLabelHidden && styles.gap, width != null && styles.width(width)))}>
        <FieldLabel inputId={inputId} {...label} />
        {children}
    </div>;
}
