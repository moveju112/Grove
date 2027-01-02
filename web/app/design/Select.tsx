import * as stylex from "@stylexjs/stylex";
import { type KeyboardEvent, type ReactNode, type Ref, useEffect, useId, useRef, useState } from "react";
import { type SizeValue, elementProps } from "../ui/element";
import { Field } from "../ui/Field";
import { DrawnIcon, signs } from "../ui/Icon";
import { Layer } from "../ui/layer/Layer";
import { useDisclosure } from "../ui/Popover";
import { pressStyles } from "../ui/press.stylex";
import { Spinner } from "../ui/Spinner";
import { Tooltip } from "../ui/Tooltip";
import { VisuallyHidden } from "../ui/VisuallyHidden";

const TOUCH_TEXT = "@supports (-webkit-touch-callout: none)";
const styles = stylex.create({
    trigger: {
        boxSizing: "border-box", position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--spacing-2)",
        width: "100%", minWidth: 0, minHeight: "var(--size-element-sm)", margin: 0, paddingBlock: 0, paddingInline: "var(--spacing-3)",
        borderWidth: 1, borderStyle: "solid", borderColor: { default: "var(--color-border-emphasized)", ":focus": "var(--color-accent)" }, borderRadius: "var(--radius-element)",
        backgroundColor: "var(--color-background-surface)", color: "var(--color-text-primary)", textAlign: "start", cursor: { default: "pointer", ":disabled": "default" },
        fontFamily: "var(--font-family-body)", fontWeight: "inherit", lineHeight: "max(var(--spacing-5), 20px, 1rem)",
        fontSize: { default: "var(--text-label-size)", "@media (pointer: coarse)": { default: null, [TOUCH_TEXT]: "max(1rem, var(--text-label-size))" } },
        boxShadow: {
            default: "none",
            ":hover:not(:focus,:disabled)": { default: null, "@media (hover: hover)": "inset 0 0 0 2px color-mix(in srgb, var(--color-border-emphasized) 30%, transparent)" },
        },
        transitionProperty: "border-color, box-shadow, background-color", transitionTimingFunction: "var(--ease-standard)",
        transitionDuration: { default: "var(--duration-fast)", "@media (prefers-reduced-motion: reduce)": "0s" },
    },
    ghost: { width: "auto", borderWidth: 0, backgroundColor: "transparent", boxShadow: "none", fontWeight: "var(--font-weight-medium)" },
    disabled: { opacity: 0.5, boxShadow: "none" },
    placeholder: { color: "var(--color-text-secondary)" },
    value: { flexGrow: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    arrow: { transitionProperty: "transform", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)" },
    arrowOpen: { transform: "rotate(180deg)" },
    list: {
        maxHeight: "min(300px, calc(100dvh - 24px))", overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain",
        paddingBlock: "var(--spacing-1)", paddingInline: "calc(var(--spacing-1) + 1px)", userSelect: "none",
    },
    least: (width: number) => ({ minWidth: width }),
    option: {
        boxSizing: "border-box", display: "flex", alignItems: "center", gap: "var(--spacing-2)", padding: "var(--spacing-2)", borderRadius: "var(--radius-element)", cursor: "pointer",
    },
    active: { backgroundColor: "var(--color-overlay-hover)" },
    selected: { fontWeight: "var(--font-weight-medium)" },
    optionDisabled: { opacity: 0.5, cursor: "default" },
    text: { display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0 },
    description: { fontSize: "var(--text-supporting-size)", fontWeight: "var(--font-weight-normal)", color: "var(--color-text-secondary)" },
    check: { display: "flex", alignItems: "center", flexShrink: 0, minWidth: 14, color: "var(--color-accent)" },
    icon: { display: "flex", flexShrink: 0 },
});

export type SelectOption = { value: string; label?: string; description?: string; icon?: ReactNode; disabled?: boolean };
export type SelectProps = {
    ref?: Ref<HTMLButtonElement>;
    label: string;
    hideLabel?: boolean;
    labelTooltip?: string;
    value: string;
    onChange: (value: string) => void;
    options: readonly SelectOption[];
    placeholder?: string;
    disabled?: boolean;
    /** 고를 수 없는 이유. */
    disabledMessage?: string;
    isLoading?: boolean;
    /** 목록이 여는 버튼을 덮지 않고 위로 펼쳐진다. */
    placement?: "above";
    isRequired?: boolean;
    variant?: "ghost";
    width?: SizeValue;
    "aria-label"?: string;
    "aria-description"?: string;
    [data: `data-${string}`]: unknown;
};

/** 초점은 여는 버튼에 두고, 펼친 목록에서는 가리킨 항목만 옮기는 선택 상자. */
export function Select({ ref, label, hideLabel = false, labelTooltip, value, onChange, options, placeholder = "", disabled = false, disabledMessage, isLoading = false, placement, isRequired, variant, width, ...props }: SelectProps) {
    const id = useId(), listId = useId();
    const trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
    const [isOpen, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const typed = useRef({ text: "", at: 0 }), offset = useRef<number | null>(null), handled = useRef(false);
    const reason = disabled ? disabledMessage : undefined;
    const selected = options.findIndex((option) => option.value === value);
    const toggle = (open: boolean) => { if (open) { setActive(Math.max(selected, 0)); offset.current = null; } setOpen(open && !disabled); };
    const disclosure = useDisclosure(isOpen, toggle);
    const choose = (option: SelectOption | undefined) => {
        if (!option || option.disabled) return;
        setOpen(false);
        if (option.value !== value) onChange(option.value);
    };
    useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
    useEffect(() => { if (isOpen) list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [isOpen, active]);
    const step = (from: number, direction: 1 | -1) => {
        for (let at = from; at >= 0 && at < options.length; at += direction) if (!options[at]!.disabled) return at;
        return active;
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
        const arrow = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (!isOpen) {
            if (arrow) { event.preventDefault(); toggle(true); }
            return;
        }
        if (event.key === "Tab") { setOpen(false); return; }
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); handled.current = true; choose(options[active]); return; }
        let next: number | undefined;
        if (arrow) next = step(active + arrow, arrow);
        else if (event.key === "Home") next = step(0, 1);
        else if (event.key === "End") next = step(options.length - 1, -1);
        else if (event.key.length === 1) {
            const now = performance.now(), text = (now - typed.current.at < 700 ? typed.current.text : "") + event.key.toLowerCase();
            typed.current = { text, at: now };
            const order = options.map((_, index) => (active + (text.length === 1 ? 1 : 0) + index) % options.length);
            next = order.find((index) => !options[index]!.disabled && (options[index]!.label ?? options[index]!.value).toLowerCase().startsWith(text)) ?? active;
        }
        if (next === undefined) return;
        event.preventDefault();
        setActive(next);
    };
    /** 고른 항목이 여는 버튼 바로 위에 겹치게 편다. 펼친 뒤 목록을 굴려도 자리는 그대로다. */
    const cover = (node: HTMLElement, anchor: { left: number; top: number; height: number }) => {
        if (offset.current === null) {
            const option = node.children[Math.max(selected, 0)] as HTMLElement | undefined;
            option?.scrollIntoView({ block: "nearest" });
            offset.current = option ? option.offsetTop + option.offsetHeight / 2 - node.scrollTop : 0;
        }
        return { left: anchor.left, top: anchor.top + anchor.height / 2 - offset.current };
    };
    const field = <Field inputId={id} {...{ label, isLabelHidden: hideLabel, labelTooltip, width, isRequired, isDisabled: disabled }}>
        <button {...props} id={id} type="button" role="combobox" disabled={disabled} data-selected-value={value} aria-busy={isLoading || undefined} aria-describedby={reason ? `${id}-reason` : undefined}
            ref={(node) => { trigger.current = node; if (typeof ref === "function") ref(node); else if (ref) ref.current = node; }}
            aria-haspopup="listbox" aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} aria-activedescendant={isOpen ? `${listId}-${active}` : undefined}
            {...disclosure} onKeyDown={onKeyDown}
            // Space로 고른 뒤 손을 뗄 때 버튼이 다시 눌리지 않게 한다.
            onKeyUp={(event) => { if (handled.current) { handled.current = false; event.preventDefault(); } }}
            {...elementProps("selector", { variant }, stylex.props(styles.trigger, variant === "ghost" && styles.ghost, variant === "ghost" && !disabled && pressStyles.overlay, disabled && styles.disabled))}>
            <span {...stylex.props(styles.value, selected < 0 && styles.placeholder)}>{selected < 0 ? placeholder : options[selected]!.label ?? value}</span>
            {isLoading ? <Spinner /> : <DrawnIcon glyph={signs.chevronDown} size={16} color="secondary" xstyle={[styles.arrow, isOpen && styles.arrowOpen]} />}
        </button>
        {reason && <VisuallyHidden id={`${id}-reason`}>{reason}</VisuallyHidden>}
        {isOpen && <Layer ref={list} id={listId} role="listbox" aria-label={label} anchor={() => trigger.current} dismiss="auto" onClose={() => setOpen(false)}
            side={placement} position={placement ? undefined : cover} xstyle={[styles.list, styles.least(trigger.current?.offsetWidth ?? 0)]}
            // 목록을 눌러도 초점은 여는 버튼에 남긴다.
            onMouseDown={(event) => event.preventDefault()}>
            {options.map((option, index) => <div key={option.value} id={`${listId}-${index}`} role="option" aria-selected={index === selected} aria-disabled={option.disabled || undefined}
                onPointerMove={(event) => { if (event.pointerType === "mouse" && !option.disabled) setActive(index); }} onClick={() => choose(option)}
                {...stylex.props(styles.option, index === active && styles.active, index === selected && styles.selected, option.disabled && styles.optionDisabled)}>
                {option.icon && <span {...stylex.props(styles.icon)}>{option.icon}</span>}
                <span data-option-value={option.value} {...stylex.props(styles.text)}>
                    {option.label ?? option.value}
                    {option.description && <span {...stylex.props(styles.description)}>{option.description}</span>}
                </span>
                <span {...stylex.props(styles.check)}>{index === selected && <DrawnIcon glyph={signs.check} size={16} />}</span>
            </div>)}
        </Layer>}
    </Field>;
    return reason ? <Tooltip content={reason}>{field}</Tooltip> : field;
}
