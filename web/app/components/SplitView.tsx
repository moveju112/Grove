import { MAIN_PROJECT, MAIN_TITLE } from "../state/mainChat";
import { MainPeekHost } from "./MainPeek";
import { mainStyles } from "./main-chat.stylex";
import { Stack, StackItem } from "../ui/Stack";
import { SPLIT_DIVIDER_SIZE, splitStyles } from "./split-layout.stylex";
import { Divider } from "../ui/Divider";
import { Text as GroveText } from "../ui/Text";
import { Button as GroveButton } from "../design/Button";
import * as stylex from "@stylexjs/stylex";
import { Suspense, lazy, useCallback, useContext, useEffect, useRef, useState, type ComponentType } from "react";
import type { Project, RecentPage } from "../api/generated";
import { api } from "../api/client";
import { useQuery } from "../state/store";
import { startupTab } from "../state/workspaceStartup";
import * as L from "../state/layout";
import { requestNewConversation } from "../state/newConversation";
import { PaneVisibility, usePageVisible } from "../state/paneVisibility";
import type { Opener } from "./Workspace";
import { LoadingBar } from "./LoadingScreen";
import { Icon } from "./icons";
import { DRAG_PROJECT, parseProjectDrag } from "../state/projectOrder";
import { SessionActivityIndicator } from "./session-activity/SessionActivityIndicator";
import { SidePanelHost } from "./ui/SidePanel";
import { PaneToolsTarget } from "./ui/Controls";
import { Kbd } from "../ui/Kbd";
import { isActivityAnimated, usePrefs, type Prefs } from "../state/device";
import { kbdKeys, macShortcuts, shortcutBinding } from "../state/shortcuts";
import { shortcutWindow } from "./shortcuts/useWorkspaceShortcuts";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { openContextMenu } from "../state/contextMenu";

/// 미리 받아 둔 화면은 바로 그린다. 불러오는 중 화면을 잠깐이라도 거치면 React가 다음 전환을 300ms 늦춘다.
function pane<P extends object>(load: () => Promise<ComponentType<P>>) {
    let ready: ComponentType<P> | undefined;
    const get = () => load().then((view) => ready = view);
    const Later = lazy(async () => ({ default: await get() })) as unknown as ComponentType<P>;
    function View(props: P) {
        // 그리는 중에 코드가 도착해도 같은 화면을 유지한다.
        const [Current] = useState<ComponentType<P>>(() => ready ?? Later);
        return <Current {...props} />;
    }
    return Object.assign(View, { preload: () => void get().catch(() => undefined) });
}

const TerminalView = pane(async () => (await import("./TerminalView")).TerminalView);
const SessionView = pane(async () => (await import("./SessionView")).SessionView);
const ProjectView = pane(async () => (await import("./ProjectView")).ProjectView);
const FilesView = pane(async () => (await import("./FilesView")).FilesView);
const views = { terminal: TerminalView, session: SessionView, project: ProjectView, file: FilesView };

// 로그인을 확인하는 동안 처음 열릴 화면의 코드를 받아 둔다.
if (typeof window !== "undefined") {
    const kind = startupTab()?.kind;
    if (kind && kind in views) views[kind as keyof typeof views].preload();
}

const ignoreTitle = () => undefined;

export type RecentPaneReveal = { leafId: string; tabId: string; request: number };
type Props = { layout: L.Layout; update: (f: (l: L.Layout) => L.Layout) => void; open: Opener; narrow: boolean; visible: boolean; projects: Project[];
    closeTab: (tabId: string) => void; closingTabs: ReadonlySet<string>;
    recentReveal?: RecentPaneReveal; focusPreview?: (leaf: L.Leaf) => void;
    /** 이 배치의 프로젝트. 탭을 모두 닫은 빈 pane에서 새 탭을 열 때 쓴다. */
    projectId?: string; onNewTerminal?: () => void;
    onProjectDrop?: (target: Omit<L.Tab, "id">, edge: L.DropEdge) => void; onCloseProject?: () => void };
type ViewProps = Props & { maximized: string | null; toolLeaf?: string; toggleMaximize: (leafId: string) => void; activityDisplay: Prefs["activityDisplay"]; pageVisible: boolean };

export function SplitView(p: Props) {
    const { activityDisplay } = usePrefs("activityDisplay");
    const pageVisible = usePageVisible();
    const [maximized, setMaximized] = useState<string | null>(null);
    useEffect(() => {
        setMaximized((id) => p.narrow || id !== p.layout.focused_leaf ? null : id);
    }, [p.narrow, p.layout.focused_leaf]);
    // 전체 보기는 배치를 바꾸지 않는다. 다른 자원으로 이동하면 숨겨진 pane에 갇히지 않도록 해제한다.
    const zoom = !p.narrow && maximized === p.layout.focused_leaf && L.leaves(p.layout.root).length > 1 ? maximized : null;
    // 프로젝트별로 하나만 표시한다. 파일·터미널에는 도구가 없으므로 보이는 다른 대화 영역을 사용한다.
    const toolPanes = L.leaves(p.layout.root).filter((leaf) => (!zoom || leaf.id === zoom) && leaf.tabs.some((tab) =>
        tab.id === leaf.active_tab && (tab.kind === "project" || tab.kind === "session")));
    const toolLeaf = toolPanes.find((leaf) => leaf.id === p.layout.focused_leaf)?.id ?? toolPanes[0]?.id;
    const view: ViewProps = { ...p, maximized: zoom, toolLeaf, activityDisplay, pageVisible, toggleMaximize: (id) => {
        p.update((l) => L.focus(l, id));
        setMaximized(zoom === id ? null : id);
    } };
    return (
        <Stack gap={0} xstyle={splitStyles.fill} data-layout-mode={p.narrow ? "narrow" : "wide"} hidden={!p.visible} inert={!p.visible} onKeyDownCapture={(e) => {
            if (zoom && e.key === "Escape") {
                // 열린 모달의 Escape는 그 모달이 처리한다.
                if (e.currentTarget.ownerDocument.querySelector("dialog:modal")) return;
                e.preventDefault();
                e.stopPropagation();
                setMaximized(null);
            }
        }}>
            <NodeView {...view} node={p.layout.root} path={[]} />
        </Stack>
    );
}

function NodeView(p: ViewProps & { node: L.Node; path: number[] }) {
    const ref = useRef<HTMLDivElement>(null);
    if (p.node.type === "leaf") {
        const view = <PaneView {...p} leaf={p.node} />;
        return p.projectId === MAIN_PROJECT && !p.narrow ? <MainPeekHost open={p.open} visible={p.visible}
            session={(target) => <Suspense fallback={<LoadingBar label="작업 과정 여는 중…" />}>
                <SessionView peek tabId={`peek:${target.session_id}`} sessionId={target.session_id} projectId={target.project_id} open={p.open} onTitleChange={ignoreTitle} />
            </Suspense>}>{view}</MainPeekHost> : view;
    }
    const n = p.node;
    const single = p.narrow ? p.layout.focused_leaf : p.maximized;
    const shown = (node: L.Node) => !single || L.leaves(node).some((leaf) => leaf.id === single);
    const firstDividers = (L.splitRegionCount(n.children[0], n.direction) - 1) * SPLIT_DIVIDER_SIZE;
    const secondDividers = (L.splitRegionCount(n.children[1], n.direction) - 1) * SPLIT_DIVIDER_SIZE;
    const dividers = firstDividers + secondDividers + SPLIT_DIVIDER_SIZE;
    // 내용 영역에 비율을 적용한 뒤 각 하위 영역의 구분선 폭을 더한다.
    const basis = (share: number, inside: number) => single ? "100%" : `calc(${share * 100}% + ${inside}px - ${share * dividers}px)`;
    const onDrag = (e: React.PointerEvent) => {
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => {
            const offset = n.direction === "row" ? ev.clientX - rect.left : ev.clientY - rect.top;
            const size = (n.direction === "row" ? rect.width : rect.height) - dividers;
            if (size > 0) p.update((l) => L.setRatio(l, p.path, (offset - firstDividers - SPLIT_DIVIDER_SIZE / 2) / size));
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    };
    const onKey = (e: React.KeyboardEvent) => {
        const d = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -0.05 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 0.05 : 0;
        if (d) {
            e.preventDefault();
            p.update((l) => L.setRatio(l, p.path, n.ratio + d));
        }
    };
    return (
        <Stack ref={ref} gap={0} direction={n.direction === "row" ? "horizontal" : "vertical"} xstyle={splitStyles.fill} data-testid={`split-${n.direction}`}>
            <Stack direction="horizontal" gap={0} xstyle={splitStyles.child(basis(n.ratio, firstDividers))} hidden={!shown(n.children[0])}>
                <NodeView {...p} node={n.children[0]} path={[...p.path, 0]} />
            </Stack>
            <Divider
                xstyle={[splitStyles.divider, n.direction === "row" ? splitStyles.horizontal : splitStyles.vertical]}
                hidden={!!single}
                role="separator"
                orientation={n.direction === "row" ? "vertical" : "horizontal"}
                aria-valuenow={Math.round(n.ratio * 100)}
                aria-label="영역 크기 조절"
                tabIndex={0}
                onPointerDown={onDrag}
                onKeyDown={onKey}
                onDoubleClick={() => p.update((l) => L.setDirection(l, p.path, n.direction === "row" ? "column" : "row"))}
                aria-description="끌어서 크기 조절 · 더블클릭으로 방향 전환"
            />
            <Stack direction="horizontal" gap={0} xstyle={splitStyles.child(basis(1 - n.ratio, secondDividers))} hidden={!shown(n.children[1])}>
                <NodeView {...p} node={n.children[1]} path={[...p.path, 1]} />
            </Stack>
        </Stack>
    );
}

const { DRAG_TAB, DRAG_OPEN, DRAG_NEW_CONVERSATION } = L;
// dragover에서는 전송 데이터를 읽을 수 없으므로 끌고 있는 +의 프로젝트를 기억한다.
let newConversationDrag: string | null = null;

// pane 가장자리 25% 안이면 그 방향 분할, 아니면 그 pane에 넣는다. 좁은 화면은 분할하지 않는다.
function dropZone(e: React.DragEvent<HTMLElement>, narrow: boolean): L.DropEdge {
    if (narrow) return "center";
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const near = [["left", x], ["right", 1 - x], ["top", y], ["bottom", 1 - y]] as const;
    const [edge, dist] = near.reduce((a, b) => (b[1] < a[1] ? b : a));
    return dist < 0.25 ? edge : "center";
}

const draggable = (e: React.DragEvent) => [DRAG_TAB, DRAG_OPEN, DRAG_PROJECT, DRAG_NEW_CONVERSATION].some((kind) => e.dataTransfer.types.includes(kind));

function PaneView(p: ViewProps & { leaf: L.Leaf }) {
    const { leaf } = p;
    const focused = p.layout.focused_leaf === leaf.id;
    const active = leaf.tabs.find((t) => t.id === leaf.active_tab);
    const syncTitle = useCallback((title: string) => p.update((layout) => {
        const tab = L.allTabs(layout).find((item) => item.id === leaf.active_tab);
        return tab?.kind === "session" && tab.title !== title ? L.replaceTab(layout, tab.id, { ...tab, title }) : layout;
    }), [p.update, leaf.active_tab]);
    const others = L.leaves(p.layout.root).filter((x) => x.id !== leaf.id);
    const maximized = p.maximized === leaf.id;
    const maximizeLabel = maximized ? "분할 복원" : "영역 전체 보기";
    const projectName = (id?: string) => p.projects.find((x) => x.id === id)?.name;
    const visible = p.visible && (!p.narrow || focused) && (!p.maximized || p.maximized === leaf.id);
    const animateTabRing = visible && !p.narrow && p.pageVisible && isActivityAnimated(p.activityDisplay);
    const reveal = visible && focused && !p.narrow && (p.onCloseProject || (!p.maximized && others.length > 0))
        && p.recentReveal?.leafId === leaf.id && p.recentReveal.tabId === leaf.active_tab ? p.recentReveal : undefined;
    // 대화 탭의 진행·완료 확인 상태는 최근 목록의 서버 상태를 그대로 쓴다. 같은 key라 pane끼리 한 요청을 공유한다.
    const hasSessionTab = leaf.tabs.some((t) => t.kind === "session" && t.resource_id);
    const recent = useQuery<RecentPage>(hasSessionTab ? "recent:tabs" : null, () => api.get("/recent?filter=all&limit=200"));
    const tabStatus = (t: L.Tab): "running" | "completed" | null => {
        if (t.kind !== "session" || !t.resource_id) return null;
        const item = recent.data?.items.find((it) => it.kind === "session" && it.resource_id === t.resource_id);
        if (item?.status === "running") return "running";
        // 보고 있는 탭은 곧바로 확인한 것으로 보고 표시하지 않는다. 서버 확인 기록은 SessionView가 남긴다.
        if (item?.completion_unread && !(visible && t.id === leaf.active_tab)) return "completed";
        return null;
    };
    const [zone, setZone] = useState<L.DropEdge | null>(null);
    const [toolsTarget, setToolsTarget] = useState<HTMLElement | null>(null);
    // 먹의 모바일은 보이는 화면의 도구 버튼을 상단 바에 둔다. 가려진 화면은 버튼을 내보내지 않는다.
    const headerTools = useContext(PaneToolsTarget);
    const narrowTools = headerTools === null ? null : visible && headerTools;
    const tabRow = useRef<HTMLDivElement>(null);
    const tabList = useRef<HTMLDivElement>(null);
    const viewport = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const row = tabRow.current, list = tabList.current;
        if (!row || !list || p.narrow || !visible) return;
        const reveal = () => {
            const tab = list.querySelector('[aria-selected="true"]');
            if (!tab) return;
            // scrollIntoView는 상위 작업 공간까지 스크롤할 수 있으므로 탭 줄만 움직인다.
            const scroller = getComputedStyle(row).overflowX === "auto" ? row : list;
            const { left } = scroller.getBoundingClientRect();
            const { left: start, right: end } = tab.getBoundingClientRect();
            const delta = start < left ? start - left : Math.min(start - left, end - left - scroller.clientWidth);
            if (delta > 0 || start < left) scroller.scrollBy({ left: delta });
        };
        reveal();
        const observer = new ResizeObserver(reveal);
        observer.observe(row);
        observer.observe(list);
        return () => observer.disconnect();
    }, [leaf.active_tab, p.narrow, visible]);
    // Canopy는 대화가 하나뿐이라 탭 대신 이름과 맡는 범위를 둔다.
    const soleMain = leaf.tabs.length === 1 && active?.kind === "session" && active.project_id === MAIN_PROJECT;
    const splittable = L.canSplit(p.layout, leaf.id);
    const projectId = active?.project_id ?? leaf.tabs.find((tab) => tab.project_id)?.project_id;
    const layoutProject = L.allTabs(p.layout).find((tab) => tab.project_id)?.project_id ?? p.projectId;
    const accepts = (e: React.DragEvent) => draggable(e)
        && (!e.dataTransfer.types.includes(DRAG_NEW_CONVERSATION) || (!!newConversationDrag && newConversationDrag === layoutProject));
    const newConversation = () => {
        if (!projectId) return;
        p.update((l) => L.openAtEdge(l, leaf.id, "center", L.newConversationTab(projectId)));
        // 이미 열린 새 대화로 돌아온 때에도 바로 입력할 수 있게 한다.
        requestNewConversation(projectId);
    };
    const drop = (e: React.DragEvent, edge: L.DropEdge, index?: number) => {
        e.preventDefault();
        e.stopPropagation();
        setZone(null);
        if (e.dataTransfer.types.includes(DRAG_NEW_CONVERSATION)) {
            const source = e.dataTransfer.getData(DRAG_NEW_CONVERSATION);
            if (source && source === layoutProject) p.update((l) => L.openAtEdge(l, leaf.id, edge, L.newConversationTab(source)));
            return;
        }
        if (e.dataTransfer.types.includes(DRAG_PROJECT)) {
            const target = parseProjectDrag(e.dataTransfer.getData(DRAG_PROJECT));
            if (target) p.onProjectDrop?.(target, edge);
            return;
        }
        const tabId = e.dataTransfer.getData(DRAG_TAB);
        if (tabId) {
            p.update((l) => L.placeTab(l, tabId, leaf.id, edge, index));
            return;
        }
        const target = L.parseOpenTarget(e.dataTransfer.getData(DRAG_OPEN));
        if (target) {
            const projectId = L.allTabs(p.layout).find((tab) => tab.project_id)?.project_id;
            // 다른 프로젝트의 항목은 놓은 가장자리에 그 프로젝트 영역을 만들고 거기서 연다.
            if (projectId === target.project_id) p.update((l) => L.openAtEdge(l, leaf.id, edge, target));
            else if (p.onProjectDrop) p.onProjectDrop(target, edge);
            else p.open(target);
        }
    };
    return (
        <PaneVisibility.Provider value={visible}>
        <PaneToolsTarget.Provider value={p.narrow ? narrowTools : p.toolLeaf === leaf.id && (toolsTarget ?? false)}>
        <SidePanelHost>
        <Stack as="section" gap={0} xstyle={splitStyles.pane} data-focused={focused} data-testid="pane" data-leaf={leaf.id}
            // pointer뿐 아니라 키보드(Tab) 포커스 진입도 현재 pane으로 삼아, 사이드바에서 여는 항목이 입력 중인 pane에 열리게 한다(PANE-006).
            onPointerDownCapture={() => {
                if (!focused) p.update(l => L.focus(l, leaf.id));
                p.focusPreview?.(leaf);
            }}
            onFocusCapture={() => {
                if (!visible) return;
                if (!focused) p.update(l => L.focus(l, leaf.id));
                p.focusPreview?.(leaf);
            }}
            onDragOver={(e) => {
                if (!accepts(e)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_TAB) ? "move" : "copy";
                const next = dropZone(e, p.narrow);
                setZone(next !== "center" && !splittable && !e.dataTransfer.types.includes(DRAG_PROJECT) ? "center" : next);
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setZone(null)}
            onDrop={(e) => accepts(e) && drop(e, zone ?? "center")}
        >
            {reveal && <Stack key={reveal.request} xstyle={splitStyles.recentReveal} data-testid="recent-pane-reveal" aria-hidden="true" />}
            {zone && <Stack xstyle={splitStyles.drop} data-testid="drop-zone" data-zone={zone} aria-hidden="true" />}
            {/* 모바일의 열린 탭은 오른쪽 서랍에서 전환한다. */}
            <Stack ref={tabRow} direction="horizontal" align="start" gap={0} xstyle={splitStyles.tabs} hidden={p.narrow}
                // 스크롤바가 없으므로 세로 휠로도 넘친 탭을 옮겨 본다.
                onWheel={(e) => {
                    if (e.deltaX || e.shiftKey || e.ctrlKey) return;
                    const list = tabList.current, scroller = !list || getComputedStyle(e.currentTarget).overflowX === "auto" ? e.currentTarget : list;
                    scroller.scrollLeft += e.deltaMode ? e.deltaY * 16 : e.deltaY;
                }}
                // 탭 줄은 pane의 위쪽 가장자리여도 분할하지 않고 탭을 합친다.
                onDragOver={(e) => {
                    if (!accepts(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_TAB) ? "move" : "copy";
                    setZone(null);
                }}
                onDrop={(e) => accepts(e) && drop(e, "center")}
            >
                {soleMain ? <Stack direction="horizontal" align="center" gap={2} xstyle={mainStyles.heading} data-ui="main-title">
                    <GroveText weight="bold">{MAIN_TITLE}</GroveText><GroveText type="supporting">모든 프로젝트</GroveText>
                </Stack> : <Stack ref={tabList} direction="horizontal" align="center" gap={0} xstyle={splitStyles.tabList} role="tablist" aria-label="열린 대화와 화면">
                {leaf.tabs.map((t, i) => { const status = tabStatus(t); return (
                    <Stack direction="horizontal" align="center" gap={0.5} key={t.id} xstyle={splitStyles.tab} role="tab" aria-selected={t.id === leaf.active_tab}
                        onContextMenu={(e) => openContextMenu(e, `${L.tabTitle(t)} 탭 메뉴`, [
                            { label: "탭 닫기", isDisabled: p.closingTabs.has(t.id), onClick: () => p.closeTab(t.id) },
                        ])}
                        onDragOver={(e) => {
                            if (!accepts(e)) return;
                            e.preventDefault();
                            e.stopPropagation();
                            setZone(null);
                        }}
                        onDrop={(e) => accepts(e) && drop(e, "center", i)}
                    >
                        <GroveButton type="button" appearance="disclosure" density="compact" xstyle={splitStyles.title} data-testid="tab-title"
                            aria-description={status === "running" ? "실행 중" : status === "completed" ? "완료 · 확인 안 함" : undefined} onClick={() => p.update((l) => L.activate(l, t.id))} title={`${projectName(t.project_id) ?? ""} · ${L.tabTitle(t)} · 끌어서 다른 영역이나 가장자리로 이동(Alt+Shift+←/→ 순서 변경)`}
                            draggable
                            onDragStart={(e) => {
                                e.dataTransfer.setData(DRAG_TAB, t.id);
                                e.dataTransfer.effectAllowed = "move";
                            }}
                            onKeyDown={(e) => {
                                if (!e.altKey || !e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
                                e.preventDefault();
                                const index = i + (e.key === "ArrowLeft" ? -1 : 1);
                                if (index >= 0 && index < leaf.tabs.length) p.update((l) => L.placeTab(l, t.id, leaf.id, "center", index));
                            }}
                        >
                            <GroveText type="inherit" color="inherit" maxLines={1} hasTruncateTooltip={false} xstyle={splitStyles.titleText}>
                                {L.tabTitle(t)}
                            </GroveText>
                            {status === "running" && p.activityDisplay !== "hidden" && <svg role="img" aria-label="실행 중" data-testid="tab-running" viewBox="0 0 12 12" {...stylex.props(splitStyles.tabStatus, animateTabRing && splitStyles.tabRingSpin)}>
                                <circle {...stylex.props(splitStyles.tabRing, animateTabRing && splitStyles.tabRingTrack)} cx="6" cy="6" r="4.5" />
                                {animateTabRing && <circle {...stylex.props(splitStyles.tabRing, splitStyles.tabRingSweep)} cx="6" cy="6" r="4.5" pathLength="100" />}
                            </svg>}
                            {status === "completed" && <Stack as="span" role="img" aria-label="완료 · 확인 안 함" data-testid="tab-completed" xstyle={splitStyles.tabStatus}>
                                <Icon name="check" size={12} />
                            </Stack>}
                        </GroveButton>
                        <GroveButton appearance="icon" density="compact" xstyle={splitStyles.close} aria-label="탭 닫기"
                            title={p.closingTabs.has(t.id) ? "탭 닫는 중…" : t.kind === "terminal" ? "탭을 닫고 터미널 프로세스를 종료합니다" : t.kind === "session" ? "탭을 닫고 최근 목록에서 숨깁니다(대화·작업은 유지)" : "화면만 닫습니다(작업은 계속)"}
                            disabled={p.closingTabs.has(t.id)} aria-busy={p.closingTabs.has(t.id)} onClick={() => p.closeTab(t.id)}>
                            {p.closingTabs.has(t.id) ? "…" : <Icon name="close" size={12} />}
                        </GroveButton>
                    </Stack>
                ); })}
                </Stack>}
                {projectId && projectId !== MAIN_PROJECT && <GroveButton variant="secondary" appearance="icon" density="compact" xstyle={splitStyles.newConversation}
                    aria-label="새 대화 탭" title="새 대화 · 끌어서 영역 가장자리에 놓으면 분할" disabled={L.allTabs(p.layout).length >= L.MAX_TABS}
                    onClick={newConversation} draggable
                    onDragStart={(e) => {
                        newConversationDrag = projectId;
                        e.dataTransfer.setData(DRAG_NEW_CONVERSATION, projectId);
                        e.dataTransfer.effectAllowed = "copy";
                    }}
                    onDragEnd={() => { newConversationDrag = null; }}><Icon name="plus" size={16} /></GroveButton>}
                <Stack direction="horizontal" align="center" gap={1} xstyle={splitStyles.tabActions} data-testid="pane-tab-actions">
                {p.onCloseProject && <GroveButton variant="secondary" appearance="icon" density="compact" aria-label="프로젝트 분할 닫기"
                    title="프로젝트 화면만 닫습니다. 실행과 쓰던 글은 그대로 남습니다." onClick={p.onCloseProject}><Icon name="close" size={12} /></GroveButton>}
                {others.length > 0 && !p.narrow && <GroveButton appearance="icon" density="compact" aria-label={maximizeLabel}
                            aria-pressed={maximized} title={`${maximizeLabel} · 화면 배치만 변경합니다(작업은 계속)`}
                            onClick={() => p.toggleMaximize(leaf.id)}>
                            <Icon name={maximized ? "minimize" : "maximize"} size={16} />
                        </GroveButton>}
                {!p.narrow && (p.toolLeaf === leaf.id || others.length > 0) && <Stack as="div" ref={p.toolLeaf === leaf.id ? setToolsTarget : undefined}
                    direction="horizontal" gap={0} width={32} data-testid={p.toolLeaf === leaf.id ? "pane-tools-trigger" : undefined} />}
                </Stack>
            </Stack>
            <Stack gap={0} xstyle={splitStyles.viewport} data-testid="pane-viewport">
            <StackItem ref={viewport} size="fill" isScrollable xstyle={splitStyles.body} data-testid="pane-body">
                <Suspense fallback={<LoadingBar label="화면 여는 중…" />}>
                {!active && p.projectId && <EmptyPane newConversation={() => p.update((l) =>
                    L.openAtEdge(l, leaf.id, "center", { kind: "project", project_id: p.projectId!, title: "새 대화" }))}
                    newTerminal={p.onNewTerminal} openShortcuts={() => p.open({ kind: "settings", resource_id: "shortcuts", title: "설정" })} />}
                {active?.kind === "session" && active.resource_id && active.project_id && (
                    <SessionView key={active.id} tabId={active.id} sessionId={active.resource_id} projectId={active.project_id} open={p.open} onTitleChange={syncTitle} />
                )}
                {active?.kind === "project" && active.project_id && <ProjectView key={active.id} tabId={active.id} projectId={active.project_id}
                    openCreated={(target) => p.update((layout) => L.replaceTab(layout, active.id, target))}
                    open={!active.resource_id ? (target, how) => {
                        if (how && how !== "here") p.open(target, how);
                        else if (target.kind === "session" && target.project_id === active.project_id) p.update((l) => L.replaceTab(l, active.id, target));
                        else p.open(target, how);
                    } : p.open} />}
                {active?.kind === "file" && active.project_id && <FilesView key={active.id} tabId={active.id} projectId={active.project_id}
                    initial={L.fileTarget(active)} onMissing={() => p.update((l) => L.closeMissingFile(l, active.id))} />}
                {active?.kind === "terminal" && active.project_id && active.resource_id && (
                    <TerminalView key={active.id} projectId={active.project_id} terminalId={active.resource_id} focused={focused && visible} />
                )}
                </Suspense>
            </StackItem>
            {active?.kind === "session" && active.resource_id &&
                <SessionActivityIndicator key={active.id} sessionId={active.resource_id} visible={visible} viewportRef={viewport} />}
            </Stack>
        </Stack>
        </SidePanelHost>
        </PaneToolsTarget.Provider>
        </PaneVisibility.Provider>
    );
}

/// 탭을 모두 닫은 영역. 새 탭 진입점과 현재 단축키를 함께 보인다.
function EmptyPane({ newConversation, newTerminal, openShortcuts }: {
    newConversation: () => void; newTerminal?: () => void; openShortcuts: () => void;
}) {
    const { keyboardShortcuts } = usePrefs("keyboardShortcuts");
    const [keys] = useState(() => shortcutWindow() ? { mac: macShortcuts() } : null);
    const shortcut = (action: "newSession" | "newTerminal") => {
        const binding = keys && shortcutBinding(keyboardShortcuts, action);
        return binding ? <Kbd keys={kbdKeys(binding, keys.mac)} /> : null;
    };
    return <Stack align="center" justify="center" height="100%" padding={6} data-testid="empty-pane">
        <Stack gap={0} width="100%" xstyle={splitStyles.emptyList} role="group" aria-label="새 탭 열기">
            <Stack direction="horizontal" align="center" justify="between" gap={2} xstyle={splitStyles.emptyHeader}>
                <GroveText type="supporting" color="secondary" weight="medium">새 탭 열기</GroveText>
                <GroveButton type="button" appearance="link" onClick={openShortcuts} xstyle={splitStyles.emptySettings}>
                    <Icon name="keyboard" size={14} />키 설정
                </GroveButton>
            </Stack>
            <GroveButton type="button" appearance="navigation" density="touch" xstyle={splitStyles.emptyItem} onClick={newConversation}>
                <Icon name="chat" size={16} /><GroveText type="inherit" color="inherit" weight="medium" xstyle={splitStyles.emptyLabel}>새 대화</GroveText>
                {shortcut("newSession")}
            </GroveButton>
            {newTerminal && <ServerActionButton type="button" appearance="navigation" density="touch" xstyle={splitStyles.emptyItem} onClick={newTerminal}>
                <Icon name="terminal" size={16} /><GroveText type="inherit" color="inherit" weight="medium" xstyle={splitStyles.emptyLabel}>새 터미널</GroveText>
                {shortcut("newTerminal")}
            </ServerActionButton>}
        </Stack>
    </Stack>;
}
