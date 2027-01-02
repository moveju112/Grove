import * as stylex from "@stylexjs/stylex";
import { type AnchorHTMLAttributes, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, createContext, use, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Divider } from "./Divider";
import { elementProps } from "./element";
import { DrawnIcon, signs } from "./Icon";
import { Layer, type LayerProps } from "./layer/Layer";
import type { Align, Rect } from "./layer/place";
import { useDisclosure } from "./Popover";
import { Spinner } from "./Spinner";

const styles = stylex.create({
    menu: {
        display: "flex", flexDirection: "column", gap: "var(--spacing-0-5)", padding: "var(--spacing-1)",
        maxHeight: "min(300px, calc(100dvh - 24px))", overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain",
        userSelect: "none", WebkitTouchCallout: "none",
    },
    least: (width: number | string) => ({ minWidth: width }),
    contents: { display: "contents" },
    group: { display: "flex", flexDirection: "column", gap: "var(--spacing-0-5)" },
    item: {
        position: "relative", boxSizing: "border-box", display: "flex", alignItems: "center", gap: "var(--spacing-2)", flexShrink: 0, width: "100%",
        paddingBlock: "var(--spacing-1-5)", paddingInline: "var(--spacing-2)", borderRadius: "calc(var(--radius-container) - var(--spacing-1))",
        color: "var(--color-text-primary)", textDecoration: "none", cursor: "pointer", outlineOffset: -2,
        backgroundColor: { default: "transparent", ":focus": "var(--color-overlay-hover)", ":active": "var(--color-overlay-pressed)" },
        transitionProperty: "background-color", transitionDuration: "var(--duration-fast)", transitionTimingFunction: "var(--ease-standard)",
    },
    marked: { paddingBlock: "var(--spacing-2)" },
    expanded: { backgroundColor: "var(--color-overlay-hover)" },
    disabled: { opacity: 0.5, cursor: "default", backgroundColor: { default: "transparent", ":focus": "transparent", ":active": "transparent" } },
    text: { display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, flexBasis: "auto", minWidth: 0 },
    label: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    description: { overflow: "hidden", textOverflow: "ellipsis", fontSize: "var(--text-supporting-size)", color: "var(--color-text-secondary)" },
    end: { display: "flex", alignItems: "center", flexShrink: 0, marginInlineStart: "auto" },
    marker: {
        boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, width: 24, height: 24, pointerEvents: "none",
        borderWidth: 1, borderStyle: "solid", borderColor: "var(--color-border-emphasized)", backgroundColor: "var(--color-background-surface)",
        order: { default: 0, "@media (pointer: coarse)": 1 }, marginInlineStart: { default: 0, "@media (pointer: coarse)": "auto" },
    },
    round: { borderRadius: "var(--radius-full)" },
    square: { borderRadius: "var(--radius-inner)" },
    on: { borderColor: "var(--color-accent)", backgroundColor: "var(--color-accent)", color: "var(--color-on-accent)" },
    dot: { width: 10, height: 10, borderRadius: "var(--radius-full)", backgroundColor: "var(--color-on-accent)" },
    divider: { marginBlock: "var(--spacing-1)" },
});

type FocusAt = "first" | "last" | "menu" | "none";
type MenuState = { closeAll: () => void; drilled: string | null; drill: (id: string | null) => void; host: HTMLElement | null };
const Menu = createContext<MenuState | null>(null);

const rows = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    .filter((row) => row.closest('[role="menu"]') === menu && row.getAttribute("aria-disabled") !== "true" && row.getClientRects().length > 0);

function focusMenu(menu: HTMLElement, at: FocusAt) {
    if (at === "none") return;
    (at === "menu" ? menu : at === "last" ? rows(menu).at(-1) : rows(menu)[0] ?? menu)?.focus({ preventScroll: at === "menu" });
}

/** 방향키·Home·End·첫 글자로 옮기고 Enter·Space로 고른다. 안에서 펼친 하위 메뉴의 키는 그 메뉴가 맡는다. */
function useMenuKeys(closeAll: () => void) {
    const typed = useRef({ text: "", at: 0 });
    return (event: KeyboardEvent<HTMLElement>) => {
        const menu = event.currentTarget, target = event.target as HTMLElement;
        if (event.defaultPrevented || target.closest('[role="menu"]') !== menu || event.nativeEvent.isComposing) return;
        if (event.key === "Tab") { closeAll(); return; }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const list = rows(menu), at = list.indexOf(target);
        const go = (row: HTMLElement | undefined) => { event.preventDefault(); row?.focus(); };
        switch (event.key) {
            case "ArrowDown": return go(list[(at + 1) % list.length]);
            case "ArrowUp": return go(list.at(at < 0 ? -1 : at - 1));
            case "Home": return go(list[0]);
            case "End": return go(list.at(-1));
            case "Enter": case " ":
                event.preventDefault();
                if (at >= 0 && !event.repeat) target.click();
                return;
        }
        if (event.key.length !== 1) return;
        const now = performance.now(), text = (now - typed.current.at < 700 ? typed.current.text : "") + event.key.toLowerCase();
        typed.current = { text, at: now };
        const from = text.length === 1 ? at + 1 : Math.max(at, 0);
        const found = [...list.slice(from), ...list.slice(0, from)].find((row) => row.textContent!.trim().toLowerCase().startsWith(text));
        if (found) go(found);
    };
}

type MenuSurfaceProps = Pick<LayerProps, "anchor" | "side" | "align" | "gap" | "dismiss" | "returnFocus" | "aria-label" | "aria-labelledby"> & {
    id?: string; onClose: () => void; focusAt: FocusAt; least: number | string; children: ReactNode;
};

function MenuSurface({ onClose, focusAt, least, children, ...layer }: MenuSurfaceProps) {
    const node = useRef<HTMLDivElement>(null);
    const [drilled, drill] = useState<string | null>(null);
    const [host, setHost] = useState<HTMLElement | null>(null);
    const onKeyDown = useMenuKeys(onClose);
    useLayoutEffect(() => focusMenu(node.current!, focusAt), [focusAt]);
    return <Menu value={{ closeAll: onClose, drilled, drill, host }}>
        <Layer {...layer} ref={node} role="menu" tabIndex={-1} onClose={onClose} onKeyDown={onKeyDown}
            {...elementProps("dropdown-menu", {}, {})} xstyle={[styles.menu, styles.least(least)]}>
            <div hidden={drilled !== null} {...(drilled === null ? stylex.props(styles.contents) : undefined)}>{children}</div>
            <div ref={setHost} {...stylex.props(styles.contents)} />
        </Layer>
    </Menu>;
}

export type MenuTriggerProps = {
    ref: (node: HTMLButtonElement | null) => void;
    id: string;
    "aria-haspopup": "menu";
    "aria-expanded": boolean;
    "aria-controls": string | undefined;
    onPointerDown: () => void;
    onClick: (event: MouseEvent) => void;
    onKeyDown: (event: KeyboardEvent) => void;
};
export type MenuOption = { label: string; isDisabled?: boolean; onClick?: () => void };

export type DropdownMenuProps = {
    renderTrigger: (props: MenuTriggerProps) => ReactNode;
    placement?: "above" | "below";
    alignment?: Align;
    isMenuOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** 누르고 있는 동안 여는 메뉴. */
    opensOnHold?: boolean;
    items?: MenuOption[];
    children?: ReactNode;
};

export function DropdownMenu({ renderTrigger, placement = "below", alignment = "start", isMenuOpen, onOpenChange, opensOnHold = false, items, children }: DropdownMenuProps) {
    const id = useId(), triggerId = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const [own, setOwn] = useState(false);
    const [focusAt, setFocusAt] = useState<FocusAt>("menu");
    const isOpen = isMenuOpen ?? own;
    const setOpen = (open: boolean) => { setOwn(open); onOpenChange?.(open); };
    const disclosure = useDisclosure(isOpen, setOpen);
    return <>
        {renderTrigger({
            ref: (node) => { trigger.current = node; }, id: triggerId,
            "aria-haspopup": "menu", "aria-expanded": isOpen, "aria-controls": isOpen ? id : undefined,
            onPointerDown: disclosure.onPointerDown,
            onClick: (event) => { setFocusAt(event.detail === 0 ? "first" : "menu"); disclosure.onClick(event); },
            onKeyDown: (event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || event.defaultPrevented) return;
                event.preventDefault();
                setFocusAt(event.key === "ArrowUp" ? "last" : "first");
                setOpen(true);
            },
        })}
        {isOpen && <MenuSurface id={id} aria-labelledby={triggerId} anchor={() => trigger.current} side={placement} align={alignment} dismiss={opensOnHold ? "press" : "auto"}
            onClose={() => setOpen(false)} focusAt={focusAt} least={trigger.current?.offsetWidth ?? 0}>
            {items ? items.map((item) => <DropdownMenuItem key={item.label} {...item} />) : children}
        </MenuSurface>}
    </>;
}

/** 화면의 한 점에 뜨는 메뉴. 여는 버튼이 없어 이름을 따로 받는다. */
export function PointMenu({ label, items, at, onClose }: { label: string; items: MenuOption[]; at: { x: number; y: number }; onClose: () => void }) {
    const [before] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const point: Rect = { left: at.x, top: at.y, width: 0, height: 0 };
    return <MenuSurface aria-label={label} anchor={() => point} gap={0} dismiss="press" onClose={onClose} focusAt="first" least={160} returnFocus={() => before}>
        {items.map((item) => <DropdownMenuItem key={item.label} {...item} />)}
    </MenuSurface>;
}

type RowProps = Omit<AnchorHTMLAttributes<HTMLElement>, "title"> & {
    ref?: React.Ref<HTMLElement>; isDisabled?: boolean; isMarked?: boolean; isExpanded?: boolean;
    icon?: ReactNode; label: ReactNode; description?: ReactNode; endContent?: ReactNode; marker?: ReactNode;
    [data: `data-${string}`]: unknown;
};

function Row({ ref, role = "menuitem", isDisabled = false, isMarked = false, isExpanded = false, icon, label, description, endContent, marker, href, onClick, onPointerEnter, ...props }: RowProps) {
    const Element = href && !isDisabled ? "a" : "div";
    return <Element {...props} ref={ref as never} href={Element === "a" ? href : undefined} role={role} tabIndex={-1} aria-disabled={isDisabled || undefined}
        // 마우스가 가리킨 항목과 키보드로 옮긴 항목이 따로 강조되지 않게 초점 하나로 모은다.
        onPointerMove={(event: PointerEvent<HTMLElement>) => {
            if (!isDisabled && event.pointerType === "mouse" && document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true });
        }}
        onPointerEnter={onPointerEnter} onClick={(event: MouseEvent<HTMLElement>) => { if (!isDisabled) onClick?.(event as never); }}
        {...elementProps("dropdown-menu-item", {}, stylex.props(styles.item, isMarked && styles.marked, isExpanded && styles.expanded, isDisabled && styles.disabled))}>
        {marker}
        {icon}
        <span {...stylex.props(styles.text)}>
            <span {...stylex.props(styles.label)}>{label}</span>
            {description && <span {...stylex.props(styles.description)}>{description}</span>}
        </span>
        {endContent && <span {...stylex.props(styles.end)}>{endContent}</span>}
    </Element>;
}

type ItemProps = Pick<RowProps, "label" | "description" | "icon" | "endContent" | "href" | "target" | "isDisabled" | `data-${string}`> & { onClick?: () => void; hasCloseOnSelect?: boolean };

export function DropdownMenuItem({ onClick, hasCloseOnSelect = true, ...props }: ItemProps) {
    const menu = use(Menu)!;
    return <Row {...props} rel={props.target === "_blank" ? "noopener noreferrer" : undefined} onClick={() => { onClick?.(); if (hasCloseOnSelect) menu.closeAll(); }} />;
}

export function DropdownMenuDivider() {
    return <Divider xstyle={styles.divider} />;
}

export function DropdownMenuCheckboxItem({ value, onChange, ...props }: Omit<ItemProps, "onClick"> & { value: boolean; onChange: (value: boolean) => void }) {
    return <Row {...props} role="menuitemcheckbox" aria-checked={value} isMarked onClick={() => onChange(!value)}
        marker={<span aria-hidden="true" {...stylex.props(styles.marker, styles.square, value && styles.on)}>{value && <DrawnIcon glyph={signs.check} size={16} />}</span>} />;
}

const Radio = createContext<{ value: string | undefined; onChange: (value: string) => void } | null>(null);

export function DropdownMenuRadioGroup({ label, value, onChange, children }: { label: string; value: string | undefined; onChange: (value: string) => void; children: ReactNode }) {
    return <Radio value={{ value, onChange }}><div role="group" aria-label={label} {...stylex.props(styles.group)}>{children}</div></Radio>;
}

export function DropdownMenuRadioItem({ value, ...props }: Omit<ItemProps, "onClick"> & { value: string }) {
    const group = use(Radio)!, menu = use(Menu)!, checked = group.value === value;
    return <Row {...props} role="menuitemradio" aria-checked={checked} isMarked onClick={() => { group.onChange(value); menu.closeAll(); }}
        marker={<span aria-hidden="true" {...stylex.props(styles.marker, styles.round, checked && styles.on)}>{checked && <span {...stylex.props(styles.dot)} />}</span>} />;
}

const OPEN_DELAY = 150, CLOSE_DELAY = 200;

/** 마우스에서는 옆으로 펼치고, 손가락 화면에서는 같은 자리에서 한 단계 들어간다. */
export function DropdownMenuSubMenu({ label, icon, isDisabled, hasSpinner = false, menuDataTestId, onOpenChange, children, ...data }: {
    label: string; icon?: ReactNode; isDisabled?: boolean; hasSpinner?: boolean; menuDataTestId?: string;
    onOpenChange?: (open: boolean) => void; children: ReactNode; [data: `data-${string}`]: unknown;
}) {
    const id = useId(), rowId = useId();
    const menu = use(Menu)!;
    const row = useRef<HTMLElement>(null), list = useRef<HTMLDivElement>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [flown, setFlown] = useState(false);
    const [focusAt, setFocusAt] = useState<FocusAt>("none");
    const drilled = menu.drilled === id, isOpen = flown || drilled;
    const show = (at: FocusAt) => {
        clearTimeout(timer.current);
        setFocusAt(at);
        if (isOpen) { if (list.current) focusMenu(list.current, at); return; }
        if (matchMedia("(pointer: coarse)").matches) menu.drill(id); else setFlown(true);
        onOpenChange?.(true);
    };
    const hide = () => {
        clearTimeout(timer.current);
        if (!isOpen) return;
        setFlown(false);
        if (drilled) menu.drill(null);
        onOpenChange?.(false);
    };
    const later = (run: () => void, delay: number) => { clearTimeout(timer.current); timer.current = setTimeout(run, delay); };
    // 한 단계 들어간 목록은 원래 행이 숨겨지므로 포인터가 벗어나도 닫지 않는다.
    const latestLeave = useRef(() => {});
    latestLeave.current = () => { if (flown) hide(); };
    useEffect(() => () => clearTimeout(timer.current), []);
    const keys = useMenuKeys(menu.closeAll);
    const back = () => { hide(); requestAnimationFrame(() => row.current?.focus({ preventScroll: true })); };
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        const inside = (event.target as Element).closest('[role="menu"]') === event.currentTarget;
        if (inside && (event.key === "ArrowLeft" || drilled && event.key === "Escape")) { event.preventDefault(); back(); return; }
        keys(event);
    };
    useLayoutEffect(() => { if (drilled && list.current) focusMenu(list.current, "first"); }, [drilled]);
    return <>
        <Row {...data} ref={row} id={rowId} label={label} icon={icon} isDisabled={isDisabled} isExpanded={isOpen}
            aria-haspopup="menu" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined}
            endContent={hasSpinner ? <Spinner /> : <DrawnIcon glyph={signs.chevronRight} size={16} color="secondary" />}
            onClick={() => show("first")}
            onKeyDown={(event) => { if (event.key === "ArrowRight" && !isDisabled) { event.preventDefault(); show("first"); } }}
            onPointerEnter={(event) => { if (event.pointerType === "mouse" && !isDisabled) later(() => show("none"), OPEN_DELAY); }}
            onPointerLeave={(event) => { if (event.pointerType === "mouse") later(() => latestLeave.current(), CLOSE_DELAY); }} />
        {flown && <Layer ref={list} id={id} role="menu" aria-labelledby={rowId} tabIndex={-1} data-testid={menuDataTestId} anchor={() => row.current} side="after"
            onClose={hide} onKeyDown={onKeyDown} {...elementProps("dropdown-menu", {}, {})} xstyle={[styles.menu, styles.least(160)]}
            onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={(event) => { if (event.pointerType === "mouse") later(() => latestLeave.current(), CLOSE_DELAY); }}>
            <FocusOnMount at={focusAt} />
            {children}
        </Layer>}
        {drilled && menu.host && createPortal(<div ref={list} id={id} role="menu" aria-label={label} tabIndex={-1} data-testid={menuDataTestId} onKeyDown={onKeyDown} {...stylex.props(styles.group)}>
            <Row label="뒤로" icon={<DrawnIcon glyph={signs.chevronLeft} size={16} color="secondary" />} onClick={back} />
            {children}
        </div>, menu.host)}
    </>;
}

/** 표면이 화면에 오른 뒤 첫 항목으로 초점을 옮긴다. */
function FocusOnMount({ at }: { at: FocusAt }) {
    const mark = useRef<HTMLSpanElement>(null);
    useEffect(() => focusMenu(mark.current!.closest<HTMLElement>('[role="menu"]')!, at), [at]);
    return <span ref={mark} hidden />;
}
