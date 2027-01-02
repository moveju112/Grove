import * as stylex from "@stylexjs/stylex";
import { createContext, useCallback, useContext, useId, useRef, useState, useSyncExternalStore, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CreationDialog } from "../create/CreationDialog";
import { Icon } from "../icons";
import { PaneVisibility, usePaneVisible } from "../../state/paneVisibility";
import { Stack, type StackProps } from "../../ui/Stack";
import { Heading, Text } from "../../ui/Text";
import { Button, type ButtonProps } from "../../design/Button";
import { isNarrow, subscribeNarrow } from "../../state/device";
import { Popover } from "../../ui/Popover";
import { Drawer } from "../../ui/Modal";
import { TabList, Tab } from "../../ui/Tabs";
import { Badge } from "../../ui/Badge";
import { Card, type CardVariant } from "../../ui/Card";
import { SidePanel } from "./SidePanel";
import { controlStyles } from "./controls.stylex";
import { chatLayout } from "../chat-layout.stylex";
import { CONTEXT_TRIGGER } from "../../state/contextMenu";

// 제목은 제목으로만 쓰고, 보조 정보는 명시적인 버튼으로 연다.
export function Panel({ title, children, ...props }: Omit<HTMLAttributes<HTMLElement>, "title"> & { title: ReactNode }) {
    return <Stack as="section" gap={4} {...props}>
        <Heading level={2} type="panel">{title}</Heading>
        {children}
    </Stack>;
}

export function DetailDialog({ title, label, trigger, children, inline = false, showExpand = true, onOpenChange, surface, appearance = "disclosure", ...props }: {
    title: ReactNode; label: string; children: ReactNode; inline?: boolean;
    trigger?: ReactNode;
    showExpand?: boolean;
    onOpenChange?: (open: boolean) => void;
    surface?: CardVariant;
    /** plain: 일반 보조 버튼(행 안의 짧은 진입점). */
    appearance?: ButtonProps["appearance"] | "plain";
} & Omit<HTMLAttributes<HTMLDivElement>, "title">) {
    const [open, setOpen] = useState(false);
    const change = (value: boolean) => { setOpen(value); onOpenChange?.(value); };
    const body = <>
        {inline ? <Text display="block" type="supporting" color="secondary">{title}</Text> : <Button type="button" variant="secondary"
            appearance={appearance === "plain" ? undefined : appearance} density={appearance === "plain" ? "compact" : undefined}
            aria-label={trigger === undefined ? undefined : label}
            aria-haspopup="dialog" onClick={() => change(true)}>{trigger ?? title}{showExpand && <Icon name="expand" size={14} />}</Button>}
        {inline && children}
        {open && <CreationDialog label={label} onClose={() => change(false)}>
            <Stack as="header" direction="horizontal" align="center" justify="between" gap={3}><Heading level={2}>{title}</Heading>
                <Button type="button" variant="secondary" appearance="icon" aria-label="닫기" onClick={() => change(false)}><Icon name="close" /></Button>
            </Stack>
            <Stack gap={2} maxWidth="100%" onClick={(event) => {
                if ((event.target as HTMLElement).closest("[data-dialog-close]")) change(false);
            }}>{children}</Stack>
        </CreationDialog>}
    </>;
    return surface ? <Card variant={surface} padding={2} {...props}><Stack gap={1} align="start">{body}</Stack></Card>
        : <Stack gap={1} align="start" {...props}>{body}</Stack>;
}

// 위치·바깥 클릭·Escape·중첩 레이어와 초점 복귀는 ui/Popover가 소유한다.
export function ActionMenu({ label, trigger, children, xstyle, ...props }: {
    label: string; trigger?: ReactNode; children: ReactNode; xstyle?: StackProps["xstyle"];
} & Omit<HTMLAttributes<HTMLDivElement>, "children">) {
    const [open, setOpen] = useState(false);
    return <Stack direction="horizontal" gap={0} xstyle={xstyle} {...props}>
    <Popover label={label} isOpen={open} onOpenChange={setOpen} placement="below" alignment="end"
        width={240} padding={2} isModal={false}
        content={<Stack gap={1} role="group" aria-label={label} onClick={(event) => {
                const target = event.target as HTMLElement;
                const action = target.closest("button");
                // 공용 버튼은 기본 submit 유형을 명시하므로 실제 폼 소속 여부로 구분한다.
                if (action && !action.hasAttribute("aria-haspopup") && !(action.type === "submit" && action.form)
                    && target.closest("dialog") === event.currentTarget.closest("dialog") && !event.defaultPrevented) setOpen(false);
            }}>
            {children}
        </Stack>}>
        <Button {...CONTEXT_TRIGGER} type="button" variant="secondary" appearance={trigger ? "menu" : "icon"} width={trigger ? "auto" : undefined} aria-label={label} title={label}>{trigger ?? "⋯"}</Button>
    </Popover>
    </Stack>;
}

export type DockTool = { id: string; label: string; activity?: number; lazy?: boolean; content: ReactNode | ((close: () => void) => ReactNode) };

type WorkbenchState = { open: boolean; toggle: () => void; activity: number };
const WorkbenchContext = createContext<WorkbenchState | null>(null);
export const PaneToolsTarget = createContext<HTMLElement | null | false>(null);

// 넓은 화면은 pane의 탭 줄, 좁은 화면은 상단 바에서 같은 패널을 연다.
export function ToolsTrigger() {
    const state = useContext(WorkbenchContext);
    const target = useContext(PaneToolsTarget);
    if (!state || target === false) return null;
    const button = <Button type="button" variant="secondary" appearance="icon" xstyle={controlStyles.toolTrigger} aria-label="도구 패널" title="도구 패널"
        aria-expanded={state.open} onClick={state.toggle}>
        {/* 모바일 상단 바에는 열린 세션 버튼이 나란히 있어 다른 그림으로 구분한다. */}
        <Icon name="sliders" />
        {state.activity > 0 && <Badge label={String(state.activity)} xstyle={controlStyles.toolActivity} aria-label={`진행 중 ${state.activity}개`} />}
    </Button>;
    return target ? createPortal(button, target) : button;
}

// 각 패널을 숨긴 채 유지해 탭 전환으로 미저장 입력·결과 불명 요청을 잃지 않는다.
export function Workbench({ children, tools, label, menu }: { children: ReactNode; tools: DockTool[]; label: string;
    /** 탭 옆의 더보기 메뉴. 누르면 패널을 닫는 동작은 close를 부른다. */
    menu?: (close: () => void) => ReactNode }) {
    const visible = usePaneVisible();
    const compact = useSyncExternalStore(subscribeNarrow, isNarrow, () => false);
    const [active, setActive] = useState<string | null>(null);
    const [visited, setVisited] = useState<Set<string>>(() => new Set());
    const last = useRef<string | null>(null);
    const select = (tool: string) => {
        last.current = tool;
        setActive(tool);
        setVisited((previous) => new Set(previous).add(tool));
    };
    const id = useId();
    const activity = tools.reduce((sum, tool) => sum + (tool.activity ?? 0), 0);
    const close = () => setActive(null);
    const toggle = () => {
        if (active) close();
        else if (tools[0]) select(last.current ?? tools[0].id);
    };
    // 판(옆 패널·전체 화면 서랍)이 바뀌어도 내용을 내리지 않도록, 내용은 고정된 요소에 그리고 그 요소만 옮긴다.
    const [holder] = useState(() => {
        const node = document.createElement("div");
        node.className = stylex.props(controlStyles.toolHolder).className ?? "";
        return node;
    });
    const place = useCallback((node: HTMLElement | null) => { node?.append(holder); }, [holder]);
    // 휴대폰에서 탭이 많으면 숨는 탭이 없도록 줄을 나눈다.
    const rows = compact && tools.length > 4;
    const body = <Stack gap={0} ref={place} xstyle={controlStyles.toolBody} />;
    return <WorkbenchContext.Provider value={tools.length ? { open: !!active, toggle, activity } : null}>
    <Stack xstyle={chatLayout.workbench} data-ui="workbench">
        <Stack gap={3} xstyle={chatLayout.main} data-ui="workbench-main">{children}</Stack>
        {!tools.length ? null : compact
            ? <Drawer aria-label={label} isOpen={!!active && visible} onClose={close} width="100%" padding={0} isFullWidthOnMobile data-testid="tool-dock">{body}</Drawer>
            : <SidePanel label={label} isOpen={!!active} isVisible={visible} onClose={close} data-testid="tool-dock">{body}</SidePanel>}
        {!!tools.length && createPortal(<>
            <Stack direction="horizontal" align="center" gap={0} xstyle={[controlStyles.toolHead, compact && controlStyles.toolHeadTouch]}>
                <TabList value={active ?? last.current ?? tools[0]!.id} onChange={select} aria-label={label} size={compact ? "lg" : "md"}
                    isScrollable={!rows} data-tool-tabs={rows ? "rows" : "row"} xstyle={controlStyles.toolTabs}>
                    {tools.map((tool) => <Tab key={tool.id} value={tool.id} id={`${id}-${tool.id}-tab`}
                        onFocus={() => select(tool.id)}
                        panelId={`${id}-${tool.id}`} label={tool.label} xstyle={compact ? controlStyles.toolTabTouch : undefined}
                        endContent={!!tool.activity && <Text type="supporting" weight="bold" xstyle={controlStyles.toolCount} aria-label={`진행 중 ${tool.activity}개`}>{tool.activity}</Text>} />)}
                </TabList>
                {active && menu?.(close)}
                {active && <Button type="button" variant="secondary" appearance="icon" density={compact ? "touch" : undefined} width={compact ? 44 : undefined}
                    aria-label="도구 패널 닫기" title="닫기 (Esc)" onClick={close}><Icon name="close" size={16} /></Button>}
            </Stack>
            <Stack gap={0} isScrollable xstyle={controlStyles.toolScroll}>
                {tools.map((tool) => <Stack gap={0} key={tool.id} id={`${id}-${tool.id}`} role="tabpanel" aria-labelledby={`${id}-${tool.id}-tab`}
                    hidden={(active ?? last.current) !== tool.id} maxWidth="100%">
                    <PaneVisibility.Provider value={visible && active === tool.id}>
                        {(tool.lazy === false || visited.has(tool.id)) && (typeof tool.content === "function" ? tool.content(close) : tool.content)}
                    </PaneVisibility.Provider>
                </Stack>)}
            </Stack>
        </>, holder)}
    </Stack>
    </WorkbenchContext.Provider>;
}
