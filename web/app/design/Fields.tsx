import * as stylex from "@stylexjs/stylex";
import { type InputHTMLAttributes, type MouseEvent, type Ref, type TextareaHTMLAttributes, useId } from "react";
import { type SizeValue, elementProps } from "../ui/element";
import { Field, type FieldLabelProps } from "../ui/Field";
import { DrawnIcon, type Glyph, signs } from "../ui/Icon";

const TOUCH_TEXT = "@supports (-webkit-touch-callout: none)";
const styles = stylex.create({
    frame: {
        boxSizing: "border-box", position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: "var(--spacing-2)",
        paddingBlock: "var(--spacing-1)", paddingInline: "var(--spacing-3)", borderRadius: "var(--radius-element)",
        borderWidth: 1, borderStyle: "solid", borderColor: { default: "var(--color-border-emphasized)", ":focus-within": "var(--color-accent)" },
        backgroundColor: "var(--color-background-surface)",
        // 초점 테두리는 안쪽 입력 요소가 그린다. 바깥 상자에 겹쳐 그리지 않는다.
        boxShadow: {
            default: "none",
            ":hover:not(:focus-within)": { default: null, "@media (hover: hover)": "inset 0 0 0 2px color-mix(in srgb, var(--color-border-emphasized) 30%, transparent)" },
        },
        transitionProperty: "border-color, box-shadow", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-fast)", "@media (prefers-reduced-motion: reduce)": "0s", "@media (pointer: coarse)": "0s" },
    },
    disabled: { cursor: "default", opacity: 0.5, borderColor: "var(--color-border-emphasized)", boxShadow: "none" },
    text: {
        display: "block", minWidth: 0, borderWidth: 0, borderStyle: "none", fontFamily: "var(--font-family-body)", lineHeight: "var(--text-body-leading)",
        // iOS는 16px보다 작은 입력에 초점이 가면 화면을 확대한다.
        fontSize: { default: "var(--text-body-size)", "@media (pointer: coarse)": { default: null, [TOUCH_TEXT]: "max(1rem, var(--text-body-size))" } },
        color: "var(--color-text-primary)", backgroundColor: "transparent", "::placeholder": { color: "var(--color-text-secondary)" },
    },
    input: { flexGrow: 1, flexShrink: 1, flexBasis: 0, padding: 0 },
    areaFrame: { display: "block", paddingBlock: 0, paddingInline: 0 },
    area: { width: "100%", boxSizing: "border-box", paddingBlock: "var(--spacing-1)", paddingInline: "var(--field-inset, var(--spacing-3))", resize: "vertical" },
    file: {
        height: "var(--size-element-md)", width: "100%", textAlign: "start", color: "var(--color-text-secondary)", cursor: { default: "pointer", ":disabled": "default" },
        fontFamily: "var(--font-family-body)", lineHeight: "var(--text-body-leading)", fontWeight: "inherit",
        fontSize: { default: "var(--text-body-size)", "@media (pointer: coarse)": { default: null, [TOUCH_TEXT]: "max(1rem, var(--text-body-size))" } },
    },
});
const heights = stylex.create({
    sm: { height: "var(--size-element-sm)" },
    md: { height: "var(--size-element-md)" },
});

type Shared = FieldLabelProps & {
    width?: SizeValue;
    /** 입력을 감싼 상자의 배치. 상자 안 글자와 크기는 부품이 정한다. */
    controlXstyle?: stylex.StyleXStyles;
    hasSpellCheck?: boolean;
    isReadOnly?: boolean;
    hasAutoFocus?: boolean;
};
type Native<Props> = Omit<Props, "value" | "onChange" | "size" | "width" | "title" | "className" | "style" | "disabled" | "required" | "readOnly" | "autoFocus" | "spellCheck">;

export type TextInputProps = Shared & Native<InputHTMLAttributes<HTMLInputElement>> & {
    ref?: Ref<HTMLInputElement>;
    value: string;
    onChange?: (value: string) => void;
    size?: "sm" | "md";
    startIcon?: Glyph;
};

/** 아이콘이나 여백을 눌러도 입력으로 초점을 옮긴다. */
function focusField(event: MouseEvent<HTMLElement>) {
    const field = event.currentTarget.querySelector<HTMLElement>("input, textarea");
    if (event.target !== field) field?.focus();
}

/** native 검증·비활성화를 그대로 쓰는 입력. 숫자·시각의 미완성 초안은 앱이 소유하므로 blur 때 값을 바꾸지 않는다. */
export function TextInput({ label, isLabelHidden, isRequired, isDisabled = false, labelTooltip, width, controlXstyle, hasSpellCheck, isReadOnly, hasAutoFocus, size = "md", startIcon, id, value, onChange, ...props }: TextInputProps) {
    const ownId = useId(), inputId = id ?? ownId;
    return <Field inputId={inputId} width={width} {...{ label, isLabelHidden, isRequired, isDisabled, labelTooltip }}>
        <div onClick={focusField} {...elementProps("text-input", { size }, stylex.props(styles.frame, heights[size], isDisabled && styles.disabled, controlXstyle))}>
            {startIcon && <DrawnIcon glyph={startIcon} size={16} color="secondary" />}
            <input type="text" aria-label={label} {...props} id={inputId} value={value} onChange={(event) => onChange?.(event.target.value)}
                disabled={isDisabled} required={isRequired} readOnly={isReadOnly} autoFocus={hasAutoFocus} data-autofocus={hasAutoFocus || undefined} spellCheck={hasSpellCheck}
                {...stylex.props(styles.text, styles.input)} />
        </div>
    </Field>;
}

export type TextAreaProps = Shared & Native<TextareaHTMLAttributes<HTMLTextAreaElement>> & {
    ref?: Ref<HTMLTextAreaElement>;
    value: string;
    onChange?: (value: string) => void;
    [data: `data-${string}`]: unknown;
};

export function TextArea({ label, isLabelHidden, isRequired, isDisabled = false, labelTooltip, width, controlXstyle, hasSpellCheck = true, isReadOnly, hasAutoFocus, rows = 3, id, value, onChange, ...props }: TextAreaProps) {
    const ownId = useId(), inputId = id ?? ownId;
    return <Field inputId={inputId} width={width} {...{ label, isLabelHidden, isRequired, isDisabled, labelTooltip }}>
        <div {...elementProps("text-area", {}, stylex.props(styles.frame, styles.areaFrame, isDisabled && styles.disabled, controlXstyle))}>
            <textarea aria-label={label} {...props} id={inputId} rows={rows} value={value} onChange={(event) => onChange?.(event.target.value)}
                disabled={isDisabled} required={isRequired} readOnly={isReadOnly} autoFocus={hasAutoFocus} data-autofocus={hasAutoFocus || undefined} spellCheck={hasSpellCheck}
                {...stylex.props(styles.text, styles.area)} />
        </div>
    </Field>;
}

export type FileInputProps = Pick<FieldLabelProps, "label" | "isLabelHidden" | "isDisabled"> & Pick<InputHTMLAttributes<HTMLInputElement>, "accept" | "capture"> & {
    ref?: Ref<HTMLInputElement>;
    isMultiple?: boolean;
    onChange: (files: File[]) => void;
};

/** 고른 파일은 호출부가 바로 처리한다. 같은 파일을 다시 고를 수 있게 입력은 늘 비운다. */
export function FileInput({ ref, label, isLabelHidden, isDisabled = false, isMultiple = false, onChange, ...props }: FileInputProps) {
    const inputId = useId();
    return <Field inputId={inputId} {...{ label, isLabelHidden, isDisabled }}>
        <button type="button" aria-label={label} disabled={isDisabled} onClick={() => document.getElementById(inputId)?.click()}
            {...elementProps("file-input", {}, stylex.props(styles.frame, styles.file, isDisabled && styles.disabled))}>
            <DrawnIcon glyph={signs.upload} size={16} color="secondary" />파일 선택
        </button>
        <input {...props} ref={ref} id={inputId} type="file" hidden multiple={isMultiple} disabled={isDisabled} onChange={(event) => {
            const files = [...event.target.files ?? []];
            event.target.value = "";
            if (files.length) onChange(files);
        }} />
    </Field>;
}
