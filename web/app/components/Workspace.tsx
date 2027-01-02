import { SidebarLoading } from "./sidebar/SidebarLoading";
import { HintText } from "../design/HintText";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { LayoutPanel, LayoutHeader } from "@astryxdesign/core/Layout";
import { useResizable } from "@astryxdesign/core/Resizable";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Popover } from "@astryxdesign/core/Popover";
import { Banner } from "@astryxdesign/core/Banner";
import { Center } from "@astryxdesign/core/Center";
import { dockStyles } from "./sidebar/dock.stylex";
import { workspaceStyles } from "./workspace.stylex";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { Suspense, lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { ApiError, api, isTransportError } from "../api/client";
import { EventStream } from "../api/events";
import type { Project, RecentPage } from "../api/generated";
import { notifyAttention, onOpenAgentAuth, onOpenSession, watchReadNotifications } from "../state/attention";
import { AccountNotices } from "./AccountNotices";
import { watchDeviceActivity } from "../state/deviceActivity";
import { applyPrefs, isNarrow, layoutKey, loadPrefs, usePrefs } from "../state/device";
import { applyTabShortcut } from "../state/shortcuts";
import { useWorkspaceShortcuts } from "./shortcuts/useWorkspaceShortcuts";
import * as L from "../state/layout";
import { useProjectLayouts } from "../state/useProjectLayouts";
import { useProjectSplits } from "../state/useProjectSplits";
import { activeProjectSplits, placeProject, projectGeometry } from "../state/projectSplits";
import { projectLayoutKey } from "../state/projectLayout";
import { readStoredLayout } from "../state/layoutPersistence";
import { DRAG_PROJECT, PROJECT_ORDER, PROJECT_SORT, loadProjectOrder, moveProject, orderProjects, parseProjectDrag, projectDropFraction, projectFolderDropAt, readProjectSort, type ProjectDrop, type ProjectSort } from "../state/projectOrder";
import { getWorkspaceProjects } from "../state/workspaceStartup";
import { applyEvent, batchEventQueries, queuePartial, resetStreamPartials, resyncAll, retryWaiting, setLive, useLive, useQuery } from "../state/store";
import { AddProjectDialog } from "./AddProject";
import { ArchivedProjects } from "./ArchivedProjects";
import { ProjectMenu } from "./ProjectMenu";
import { RecentPanel, RecentRail } from "./RecentPanel";
import { SplitView, type RecentPaneReveal } from "./SplitView";
import { ProjectSplitDividers } from "./ProjectSplitDividers";
import { PANE_REVEAL_DURATION, splitStyles } from "./split-layout.stylex";
import { Icon } from "./icons";
import { ActionMenu, PaneToolsTarget } from "./ui/Controls";
import { SidebarProject } from "./sidebar";
import { NavigationDock } from "./sidebar/NavigationDock";
import { NavigationRail } from "./sidebar/NavigationRail";
import { RailUsage, SidebarUsage, useMobileUsagePrefetch } from "./sidebar/SidebarUsage";
import { touchOrderStyles } from "./touchOrder.stylex";
import { useTouchProjectOrder } from "./sidebar/useTouchProjectOrder";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { CreationEntry } from "./create/CreationEntry";
import { ProjectFolderDialog, ProjectFolderTree, useProjectFolders } from "./ProjectFolders";
import { loadRecovery } from "../state/sendRecovery";
import { requestNewConversation } from "../state/newConversation";
import { CreationRequest, createTerminal, projectTarget } from "./create/creation";
import { NavigationContext } from "./navigation/NavigationContext";
import { checkCompatibility, localRecoveryStorage, requireServerAction, useServerBlockReason } from "./pwa/lifecycle";
import { Stack, StackItem } from "@astryxdesign/core/Stack";
import { Select } from "../design/Select";
import { Button } from "../design/Button";
import { ErrorNotice } from "../design/TimedNotice";
import { MobileDrawer, useMobilePanels } from "./MobilePanels";
import { MobileTerminals } from "./MobileTerminals";
import { SettingsDialog } from "./SettingsDialog";
import { PushStatusContext, usePushSync } from "./PushNotifications";
import { ProjectHistoryDialog } from "./ProjectHistoryDialog";
import { acceptProject, ProjectEditDialog } from "./ProjectEditDialog";
import { ProjectIcon } from "./ProjectIcon";
import { ComposerMemoryProvider, useComposerMemoryStore } from "../state/useComposerMemory";
import { createPortal } from "react-dom";
import { useRecentHides } from "../state/useRecentHides";
import { prepareSessionHide } from "../state/recentPatch";
import { LoadingBar } from "./LoadingScreen";
import { dashboardStyles } from "./usage/dashboard.stylex";
import { CreationDialog } from "./create/CreationDialog";
import { useUsageNavigation } from "./usage/useUsageNavigation";
import { PaneVisibility } from "../state/paneVisibility";
import { HeaderUpdates } from "./update/HeaderUpdates";
import { HostSwitcher } from "./Hosts";
import { serverStorage } from "../state/serverStorage";
import { CONTEXT_ROW, CONTEXT_TRIGGER, openContextMenu } from "../state/contextMenu";

export type OpenTarget = Omit<L.Tab, "id">;
export type Opener = (t: OpenTarget, how?: "here" | "right" | "down") => void;

const UsagePanel = lazy(async () => ({ default: (await import("./UsagePanel")).UsagePanel }));

const NO_PROJECTS: Project[] = [];
const SESSION_CLOSE_HINT = "탭을 닫고 최근 목록에서 숨깁니다. 대화와 실행 중인 작업은 유지됩니다.";

type LayoutActions = {
    onUpdate: (id: string, f: (layout: L.Layout) => L.Layout) => void;
    onCloseTab: (id: string, tabId: string) => void;
    closingTabs: ReadonlySet<string>;
    onOpen: (id: string, target: OpenTarget, how?: "here" | "right" | "down") => void;
    onProjectDrop: (id: string, target: OpenTarget, edge: L.DropEdge) => void;
    onCloseProject?: (id: string) => void;
    onNewTerminal: (id: string) => void;
};
/// 아무것도 입력하지 않은 새 대화는 다른 탭이나 프로젝트로 옮겨 가면 닫는다. 화면 폭만 바뀐 것은 이동이 아니다.
function LeftDraftCleanup({ id, layout, visible, update }: {
    id: string; layout: L.Layout; visible: boolean; update: (f: (layout: L.Layout) => L.Layout) => void;
}) {
    const memory = useComposerMemoryStore();
    const wasVisible = useRef(false);
    useLayoutEffect(() => {
        const narrow = id.endsWith("-narrow");
        // 복원 중이라 아직 보이지 않은 배치의 활성 탭은 지우지 않는다.
        const hidden = !visible && wasVisible.current && narrow === isNarrow();
        wasVisible.current = visible;
        // 가려진 배치는 떠나는 순간에만 정리한다. 보이지 않는 동안에는 화면 폭에 따른 표시 탭을 판단하지 않는다.
        if (!visible && !hidden) return;
        const empty = L.leftDrafts(layout, { narrow, hidden }).filter((tab) => {
            const recovery = loadRecovery(localRecoveryStorage(), `project:${tab.project_id}`, tab.id);
            return memory.pristine(tab.id) && !recovery.pending && !recovery.invalid;
        });
        if (empty.length) update((current) => empty.reduce((next, tab) => L.closeTab(next, tab.id), current));
    }, [id, layout, visible, update, memory]);
    return null;
}

const SavedLayout = memo(function SavedLayout({ id, layout, storedLayout, visible, projects, projectId, recentReveal, onUpdate, onCloseTab, closingTabs, onOpen, onProjectDrop, onCloseProject, onNewTerminal }: LayoutActions & {
    id: string; layout: L.Layout; storedLayout: L.Layout; visible: boolean; projects: Project[]; projectId?: string; recentReveal?: RecentPaneReveal;
}) {
    const update = useCallback((f: (layout: L.Layout) => L.Layout) => onUpdate(id, f), [id, onUpdate]);
    const open: Opener = useCallback((target, how) => onOpen(id, target, how), [id, onOpen]);
    const drop = useCallback((target: OpenTarget, edge: L.DropEdge) => onProjectDrop(id, target, edge), [id, onProjectDrop]);
    const close = useCallback(() => onCloseProject?.(id), [id, onCloseProject]);
    const closeTab = useCallback((tabId: string) => onCloseTab(id, tabId), [id, onCloseTab]);
    const newTerminal = useCallback(() => onNewTerminal(id), [id, onNewTerminal]);
    const focusPreview = storedLayout === layout ? undefined : (leaf: L.Leaf) => {
        const original = L.findLeaf(storedLayout, leaf.id);
        if (leaf.active_tab && original?.active_tab !== leaf.active_tab) update(current => L.activate(current, leaf.active_tab!));
    };
    return <ComposerMemoryProvider copies={L.allTabs(storedLayout).map((tab) => tab.id)}>
        <LeftDraftCleanup id={id} layout={layout} visible={visible} update={update} />
        <SplitView layout={layout} focusPreview={focusPreview} update={update} closeTab={closeTab} closingTabs={closingTabs} open={open} narrow={id.endsWith("-narrow")} visible={visible} projects={projects}
            recentReveal={recentReveal} onProjectDrop={drop} onCloseProject={onCloseProject ? close : undefined}
            projectId={projectId} onNewTerminal={newTerminal} />
    </ComposerMemoryProvider>;
});

function useNarrow(): boolean {
    const [n, setN] = useState(isNarrow());
    useEffect(() => {
        const m = window.matchMedia("(max-width: 760px)");
        const f = () => setN(m.matches);
        m.addEventListener("change", f);
        return () => m.removeEventListener("change", f);
    }, []);
    return n;
}

export function Workspace() {
    const narrow = useNarrow();
    const { usageOpen, usageVisited, openUsage, closeUsage, leaveUsage } = useUsageNavigation();
    const serverBlocked = useServerBlockReason();
    const { design, keyboardShortcuts, navigationLayout, notifyPush, notifyVibrate, showSidebarUsage } = usePrefs("design", "keyboardShortcuts", "navigationLayout", "notifyPush", "notifyVibrate", "showSidebarUsage");
    // 세로 모드는 탐색을 하단 패널로 옮긴다. 좁은 화면은 설정과 관계없이 서랍을 쓴다.
    const portrait = !narrow && navigationLayout === "portrait";
    const ink = design === "ink";
    const [headerTools, setHeaderTools] = useState<HTMLElement | null>(null);
    const pushStatus = usePushSync(notifyPush, notifyVibrate, !!serverBlocked);
    const [settingsTarget, setSettingsTarget] = useState<OpenTarget | null>(null);
    const status = useLive((live) => live.status);
    // 첫 연결의 전체 재동기화가 끝난 뒤 선조회해야 서랍을 열 때 다시 읽지 않는다.
    useMobileUsagePrefetch(narrow && showSidebarUsage && !serverBlocked && status === "live");
    const retryAt = useLive((live) => live.retryAt);
    const [wideSidebar, setWideSidebar] = useState(true);
    const sidebarToggle = useRef<HTMLButtonElement | null>(null);
    const focusSidebarToggle = useRef(false);
    useLayoutEffect(() => {
        if (!focusSidebarToggle.current) return;
        focusSidebarToggle.current = false;
        sidebarToggle.current?.focus({ preventScroll: true });
    }, [wideSidebar]);
    const navigation = useResizable({
        defaultSize: 280, minSize: 280, maxSize: 280, collapsible: true,
        isCollapsed: !narrow && !wideSidebar,
        onCollapseChange: (collapsed) => setWideSidebar(!collapsed),
    });
    const mobile = useMobilePanels(narrow);
    const sidebar = narrow ? mobile.panel === "left" : wideSidebar;
    const setSidebar = useCallback((value: SetStateAction<boolean>) => {
        if (narrow) mobile.setPanel((current) => (typeof value === "function" ? value(current === "left") : value) ? "left" : null);
        else setWideSidebar(value);
    }, [narrow, mobile.setPanel]);
    const [notice, setNotice] = useState<string | null>(null);
    const baseKey = useMemo(() => layoutKey(), [narrow]); // eslint-disable-line react-hooks/exhaustive-deps
    const { key, projectId: selectedProjectId, layouts: savedLayouts, updateAt, openAt: openProjectAt, flush, focusAt, projectAt, ensureProject, warmProject } = useProjectLayouts(baseKey, setNotice);
    const recentHides = useRecentHides();
    const pendingTabs = useMemo(() => new Set(recentHides.entries.flatMap(op =>
        op.tabId && (!op.error || op.uncertain) ? [op.tabId] : [])), [recentHides.entries]);
    const layouts = useMemo(() => pendingTabs.size ? Object.fromEntries(Object.entries(savedLayouts).map(
        ([id, saved]) => [id, L.previewClosedTabs(saved, pendingTabs)])) : savedLayouts, [pendingTabs, savedLayouts]);
    const layout = layouts[key];
    const closing = useRef(new Set<string>());
    const [closingTabs, setClosingTabs] = useState<ReadonlySet<string>>(() => new Set());
    const [closeError, setCloseError] = useState<string | null>(null);
    const terminalPending = useRef(false);
    const [openingTerminal, setOpeningTerminal] = useState(false);
    const closeTab = useCallback((id: string, tabId: string) => {
        const current = layouts[id];
        if (!current) return;
        const tab = L.allTabs(current).find((item) => item.id === tabId);
        if (!tab || closing.current.has(tabId)) return;
        const session = tab.kind === "session" && tab.project_id && tab.resource_id
            && !L.allTabs(current).some((other) => other.id !== tabId && other.kind === "session" && other.resource_id === tab.resource_id);
        if ((!session && tab.kind !== "terminal") || !tab.resource_id) {
            updateAt(id, (current) => L.closeTab(current, tabId));
            return;
        }
        if (session) {
            recentHides.hide(tab, prepareSessionHide(tab.project_id!, tab.resource_id!), tab.id, async () => {
                await updateAt(id, current => L.closeTab(current, tabId));
            });
            return;
        }
        closing.current.add(tabId);
        setClosingTabs(new Set(closing.current));
        setCloseError(null);
        void (async () => {
            try {
                try {
                    const result = await api.post<{ status: string }>(`/terminals/${tab.resource_id}/kill`);
                    if (result.status === "running") throw new Error("터미널 종료를 확인하지 못했어요.");
                } catch (error) {
                    if (!(error instanceof ApiError && error.status === 404)) throw error;
                }
                await updateAt(id, (current) => L.closeTab(current, tabId));
            } catch (error) {
                setCloseError(error instanceof ApiError ? error.message : "터미널 종료를 확인하지 못했어요. 탭을 다시 닫아 주세요.");
            } finally {
                closing.current.delete(tabId);
                setClosingTabs(new Set(closing.current));
            }
        })();
    }, [layouts, updateAt, recentHides]);
    const projectSplits = useProjectSplits(baseKey, selectedProjectId, setNotice);
    const projectGroup = useMemo(() => narrow ? activeProjectSplits(null, selectedProjectId) : projectSplits.layout,
        [narrow, selectedProjectId, projectSplits.layout]);
    const geometry = useMemo(() => projectGeometry(projectGroup), [projectGroup]);
    const placements = useMemo(() => new Map(geometry.panes.length
        ? geometry.panes.map(({ projectId, rect }) => [projectLayoutKey(baseKey, projectId), rect] as const)
        : [[baseKey, { x: 0, y: 0, width: 1, height: 1 }]]), [baseKey, geometry]);
    const projectContainer = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        for (const pane of geometry.panes) ensureProject(baseKey, pane.projectId);
    }, [baseKey, geometry, ensureProject]);
    // 프로젝트 목록 정렬은 기기별 선택(PROJECT-002): 이름순 또는 최근 활동순.
    const [projectSort, setProjectSort] = useState<ProjectSort>(() => readProjectSort(serverStorage()));
    const [projectOrder, setProjectOrder] = useState(() => loadProjectOrder(serverStorage()));
    const [draggingProject, setDraggingProject] = useState<string | null>(null);
    const [desktopDrop, setDesktopDrop] = useState<ProjectDrop | null>(null);
    const projects = useQuery<Project[]>(`projects:${projectSort}`, () => getWorkspaceProjects(projectSort),
        { keepPreviousData: true, scope: "projects" });
    const splitGroups = useMemo(() => {
        if (narrow) return [];
        const keys = new Set((projects.data ?? NO_PROJECTS).map((project) => projectLayoutKey(baseKey, project.id)));
        const together = projectSplits.splitProjects.map((id) => projectLayoutKey(baseKey, id)).filter((id) => keys.has(id));
        const panes = (id: string) => {
            // 새로고침 후 열지 않은 프로젝트도 검증된 기기 사본으로 읽는다. 조회 때문에 배치를 열거나 편집하지 않는다.
            const saved = layouts[id] ?? readStoredLayout(serverStorage(), id);
            return saved ? L.leaves(saved.root).map((leaf) => new Set(leaf.tabs.flatMap((tab) =>
                tab.kind === "session" && tab.resource_id ? [tab.resource_id] : []))) : [];
        };
        for (const id of together) keys.delete(id);
        return [together.flatMap(panes), ...[...keys].map(panes)].filter((group) => group.length >= 2);
    }, [baseKey, layouts, narrow, projectSplits.splitProjects, projects.data]);
    const folders = useProjectFolders();
    const [folderMoveRequest] = useState(() => new CreationRequest<Project, `/projects/${string}`>("patch"));
    const [folderMoveBusy, setFolderMoveBusy] = useState(false);
    const [folderMoveError, setFolderMoveError] = useState<string | null>(null);
    const [menuFor, setMenuFor] = useState<string | null>(null);
    const [historyProject, setHistoryProject] = useState<Project | null>(null);
    const [editingProject, setEditingProject] = useState<{ project: Project; field: "name" | "icon" } | null>(null);
    const projectMenuTrigger = useRef<HTMLButtonElement | null>(null);
    const closeHistory = () => {
        setHistoryProject(null);
        requestAnimationFrame(() => projectMenuTrigger.current?.focus({ preventScroll: true }));
    };
    const closeProjectEdit = () => {
        setEditingProject(null);
        requestAnimationFrame(() => projectMenuTrigger.current?.focus({ preventScroll: true }));
    };
    const [showArchived, setShowArchived] = useState(false);
    const [folderPreview, setFolderPreview] = useState<{ id: string; folder: string | null } | null>(null);
    const ordered = projectSort === "manual" ? orderProjects(projects.data ?? NO_PROJECTS, projectOrder) : projects.data ?? NO_PROJECTS;
    const shown = folderPreview ? ordered.map((p) => p.id === folderPreview.id ? { ...p, folder_id: folderPreview.folder ?? undefined } : p) : ordered;
    const reorder = (sourceId: string, targetId: string, after: boolean) => {
        const all = projects.data ?? NO_PROJECTS;
        const source = all.find((p) => p.id === sourceId), target = all.find((p) => p.id === targetId);
        if (!source || !target || sourceId === targetId || (source.folder_id ?? null) !== (target.folder_id ?? null)) return;
        const next = moveProject(all, projectSort === "manual" ? projectOrder : [], sourceId, targetId, after);
        setProjectOrder(next);
        setProjectSort("manual");
        try {
            serverStorage().setItem(PROJECT_ORDER, JSON.stringify(next));
            serverStorage().setItem(PROJECT_SORT, "manual");
        } catch { setNotice("이 기기에 프로젝트 순서를 보존하지 못했습니다. 저장 공간을 확인하세요."); }
    };
    const saveFolderMove = async (path: `/projects/${string}`, body: Record<string, unknown>) => {
        if (folderMoveRequest.busy) return;
        setFolderMoveBusy(true);
        setFolderMoveError(null);
        try {
            requireServerAction();
            setFolderPreview({ id: path.slice("/projects/".length), folder: body.folder_id as string | null });
            const saved = await folderMoveRequest.run(path, body);
            if (saved) acceptProject(saved);
        } catch (error) {
            if (folderMoveRequest.pending) setFolderMoveError("프로젝트 이동 결과를 확인하지 못했어요.");
            else if (!isTransportError(error)) setFolderMoveError(error instanceof Error ? error.message : "프로젝트를 옮기지 못했어요.");
        } finally {
            setFolderPreview(null);
            projects.reload();
            folders.reload();
            setFolderMoveBusy(false);
        }
    };
    const canMoveToFolder = (sourceId: string, folderId: string | null) => {
        if (serverBlocked || folders.supported === false || folderMoveRequest.busy || folderMoveRequest.pending) return false;
        const source = shown.find((p) => p.id === sourceId);
        return !!source && (source.folder_id ?? null) !== folderId
            && (folderId === null || !!folders.data?.some((folder) => folder.id === folderId));
    };
    const applySidebarDrop = (sourceId: string, target: ProjectDrop) => {
        if (target.kind === "order") { reorder(sourceId, target.id, target.after); return; }
        const source = shown.find((p) => p.id === sourceId);
        if (source && canMoveToFolder(sourceId, target.folderId)) {
            void saveFolderMove(`/projects/${source.id}`, { expected_revision: source.revision, folder_id: target.folderId });
        }
    };
    const touchOrder = useTouchProjectOrder(sidebar, shown, canMoveToFolder, applySidebarDrop, portrait);
    const drop = touchOrder ? touchOrder.target : desktopDrop;
    const projectDrop = drop?.kind === "order" ? drop : null;
    const dropFolderId = drop?.kind === "folder" ? drop.folderId : undefined;
    const draggedId = touchOrder?.id ?? draggingProject;
    const showUnfiledDrop = !!draggedId && canMoveToFolder(draggedId, null);
    const pendingFolderMove = folderMoveRequest.pending;

    useEffect(() => applyPrefs(loadPrefs()), []);

    // 이벤트 stream
    const stream = useRef<EventStream | null>(null);
    useEffect(() => {
        const s = new EventStream({
            onEvents: (events) => batchEventQueries(() => {
                for (const event of events) {
                    applyEvent(event);
                    notifyAttention(event);
                }
            }),
            onPartial: queuePartial,
            onServerTimeZone: (serverTimeZone) => setLive((l) => l.serverTimeZone === serverTimeZone ? l : { ...l, serverTimeZone }),
            onResync: (kind) => {
                if (kind === "subscription") { resetStreamPartials(); retryWaiting(); }
                else resyncAll(kind !== "reset");
            },
            onStatus: (status, retryAt) => setLive((l) => ({ ...l, status, retryAt })),
        });
        stream.current = s;
        s.start(null);
        return () => s.stop();
    }, []);

    // 숨긴 배치도 확정 상태를 계속 받는다. 서버 작업의 수명은 화면 크기와 무관하다.
    useEffect(() => {
        const visible = Object.values(layouts).flatMap((l) => L.leaves(l.root))
            .map((leaf) => leaf.tabs.find((t) => t.id === leaf.active_tab))
            .filter((t): t is L.Tab => !!t && t.kind === "session" && !!t.resource_id)
            .map((t) => t.resource_id!);
        stream.current?.setSessions(visible);
    }, [layouts]);

    const openRequest = useRef(0);
    const [recentReveal, setRecentReveal] = useState<(RecentPaneReveal & { layoutId: string }) | null>(null);
    useEffect(() => {
        if (!recentReveal) return;
        const timeout = window.setTimeout(() => setRecentReveal(null), PANE_REVEAL_DURATION);
        return () => window.clearTimeout(timeout);
    }, [recentReveal]);
    const openAt = useCallback(
        (id: string, t: OpenTarget, how: "here" | "right" | "down" = "here", fromRecent = false) => {
            const request = ++openRequest.current;
            setRecentReveal(null);
            const small = id.endsWith("-narrow");
            if (t.kind === "settings") {
                setSettingsTarget(t);
                if (small) setSidebar(false);
                return;
            }
            leaveUsage();
            const opened = openProjectAt(id, t, how);
            if (fromRecent && !small && t.kind === "session" && how === "here") {
                void opened.then((result) => {
                    if (!result || request !== openRequest.current) return;
                    // 세션 ID 대신 실제로 활성화된 탭 사본을 가리킨다.
                    const leaf = L.focusedLeaf(result.layout);
                    const tab = leaf.tabs.find((item) => item.id === leaf.active_tab);
                    if (tab?.kind === "session" && tab.project_id === t.project_id && tab.resource_id === t.resource_id) {
                        setRecentReveal({ layoutId: result.id, leafId: leaf.id, tabId: tab.id, request });
                    }
                });
            }
            // 최근 패널은 클릭한 완료 ID와 함께 자체적으로 접근을 기록한다.
            if (!fromRecent && t.kind === "session" && t.project_id && t.resource_id && !serverBlocked) {
                void recentHides.reopen(t, () => api.post<void>("/recent/touch", { kind: "session", project_id: t.project_id, resource_id: t.resource_id }))
                    .catch((error) => {
                        if (isTransportError(error, true)) void checkCompatibility();
                        else setCloseError(error instanceof ApiError ? error.message : "최근 목록을 갱신하지 못했어요.");
                    });
            }
            if (small) setSidebar(false);
        },
        [openProjectAt, serverBlocked, setSidebar, leaveUsage, recentHides],
    );
    const open: Opener = useCallback((t, how) => openAt(baseKey, t, how), [baseKey, openAt]);
    const openRecent: Opener = useCallback((t, how) => openAt(baseKey, t, how, true), [baseKey, openAt]);
    const dropProject = useCallback((source: string, target: OpenTarget, edge: L.DropEdge) => {
        if (!projects.data?.some((project) => project.id === target.project_id)) return;
        const sourceId = projectAt(source) ?? selectedProjectId;
        const project = target.kind === "project";
        if (!narrow && sourceId) {
            // 프로젝트 분할에는 프로젝트 항목만 둔다. 대화·파일은 분할된 프로젝트 영역 안에서 연다.
            const next = placeProject(projectGroup, sourceId, project ? target
                : { kind: "project", project_id: target.project_id, resource_id: target.project_id, title: target.project_id! }, edge);
            if (next === projectGroup && project) return;
            if (next !== projectGroup) projectSplits.update(() => next);
        }
        if (project) openProjectAt(baseKey, target, "here", true);
        else openAt(baseKey, target);
    }, [baseKey, narrow, openAt, openProjectAt, projectAt, projectGroup, projectSplits.update, projects.data, selectedProjectId]);
    const closeProject = useCallback((id: string) => {
        const leaf = L.leaves(projectGroup.root).find((item) => item.tabs[0]?.project_id === projectAt(id));
        if (!leaf || geometry.panes.length < 2) return;
        const next = L.closeTab(projectGroup, leaf.tabs[0]!.id);
        projectSplits.update(() => next);
        const remaining = L.focusedLeaf(next).tabs[0]?.project_id;
        if (remaining) focusAt(projectLayoutKey(baseKey, remaining));
    }, [baseKey, focusAt, geometry.panes.length, projectAt, projectGroup, projectSplits.update]);
    // OS 알림을 누르면 해당 대화를 현재 배치에 연다(SETTINGS-014).
    useEffect(() => onOpenSession((projectId, sessionId) => open({ kind: "session", project_id: projectId, resource_id: sessionId, title: "대화" })), [open]);
    // 기기 알림은 계정 로그인 창만 열고, 로그인은 사용자가 그 창에서 시작한다.
    useEffect(() => onOpenAgentAuth((protocol) => open({ kind: "settings", resource_id: `agent-auth:${protocol}`, title: "설정" })), [open]);
    useEffect(() => watchReadNotifications(async () => (await api.get<RecentPage>("/recent?filter=all&limit=200")).items), []);
    // 이 기기를 쓰는 동안 다른 기기의 Push 알림을 생략하도록 서버에 알린다.
    useEffect(() => watchDeviceActivity(), []);

    const [adding, setAdding] = useState<"project" | "folder" | null>(null);
    const creationTrigger = useRef<HTMLButtonElement | null>(null);
    const closeCreation = () => {
        setAdding(null);
        // 추가 메뉴에서 연 창을 닫으면 최초 + 버튼으로 돌아간다.
        requestAnimationFrame(() => creationTrigger.current?.focus({ preventScroll: true }));
    };
    const projectAdded = (p: Project) => {
        setAdding(null);
        projects.reload();
        open(projectTarget(p));
    };

    // 전역 +는 펼친 탐색 패널에만 둔다. 모바일에서도 대화 생성과 섞지 않는다.
    const create = () => (
        <CreationEntry foldersSupported={folders.supported !== false}
            onTrigger={(button) => { creationTrigger.current = button; }}
            onAddProject={() => setAdding("project")} onAddFolder={() => setAdding("folder")} />
    );
    const brand = (
        <Stack as="span" direction="horizontal" align="center" gap={1}>
            <GroveText type="inherit" color="brand" aria-hidden="true"><Icon name="sprout" size={20} /></GroveText>
            {!narrow && !portrait && wideSidebar && <GroveText weight="semibold">Grove</GroveText>}
        </Stack>
    );
    const inkBrand = <Stack as="span" direction="horizontal" align="center" gap={2} data-ui="brand">
        <GroveText type="inherit" color="brand" aria-hidden="true"><Icon name="sprout" size={20} /></GroveText>
        <GroveText type="inherit" color="inherit">Grove</GroveText>
    </Stack>;
    const sidebarName = portrait ? "하단 패널" : "사이드바";
    const sidebarControl = (
        <Button ref={sidebarToggle} variant="secondary" appearance="icon" aria-label={sidebarName}
            title={`${sidebarName} ${sidebar ? "접기" : "펼치기"}`} aria-expanded={sidebar}
            onClick={(event) => {
                if (narrow) event.currentTarget.focus({ preventScroll: true });
                else focusSidebarToggle.current = true;
                setSidebar((s) => !s);
            }}>
            <Icon name={portrait ? "panelBottom" : "sidebar"} />
        </Button>
    );
    const settingsControl = (
        <Button variant="secondary" appearance="icon" aria-label="설정" title="설정" onClick={() => open({ kind: "settings", title: "설정" })}>
            <Icon name="settings" />
        </Button>
    );
    const startConversation = () => {
        if (!selectedProject) return;
        open(projectTarget(selectedProject));
        requestNewConversation(selectedProject.id);
        if (narrow) mobile.setPanel(null);
    };
    const showUsage = () => { openUsage(); if (narrow) mobile.setPanel(null); };
    const usageControl = (
        <Button type="button" appearance="icon"
            aria-label="사용량" title="사용량" aria-haspopup="dialog" aria-expanded={usageOpen}
            onClick={showUsage}>
            <Icon name="usage" size={16} />
        </Button>
    );
    const authenticateUsage = (protocol: string) => open({ kind: "settings", resource_id: `agent-auth:${protocol}`, title: "설정" });
    // 하단 패널을 접으면 같은 조작을 상단 바로 옮겨 본문 높이를 모두 돌려준다.
    const dockControls = <>{usageControl}{settingsControl}{sidebarControl}</>;
    // 빈 영역의 버튼은 그 영역이 속한 프로젝트 배치에 연다. 단축키는 현재 프로젝트에 연다.
    const newTerminal = async (id = key) => {
        const projectId = projectAt(id) ?? (id === key ? selectedProjectId : undefined);
        const target = layouts[id];
        if (!projectId || !target || terminalPending.current || serverBlocked) return;
        if (L.allTabs(target).length >= L.MAX_TABS) {
            setCloseError("열린 탭이 많아요. 탭을 닫고 다시 시도해 주세요.");
            return;
        }
        terminalPending.current = true;
        setOpeningTerminal(true);
        setCloseError(null);
        try {
            const terminal = await createTerminal(projectId);
            if (terminal) openAt(id, { kind: "terminal", project_id: projectId, resource_id: terminal.id, title: terminal.name });
        } catch (error) {
            setCloseError(error instanceof Error ? error.message : "터미널을 열지 못했어요.");
        } finally {
            terminalPending.current = false;
            setOpeningTerminal(false);
        }
    };
    const latestNewTerminal = useRef(newTerminal);
    latestNewTerminal.current = newTerminal;
    const newTerminalAt = useCallback((id: string) => { void latestNewTerminal.current(id); }, []);
    useWorkspaceShortcuts(keyboardShortcuts, (action) => {
        if (action === "settings") {
            open({ kind: "settings", title: "설정" });
        } else if (action === "newTerminal") {
            void newTerminal();
        } else if (action === "toggleSidebar") {
            if (!narrow) focusSidebarToggle.current = true;
            setSidebar((current) => !current);
        } else if (action === "closeTab") {
            if (usageOpen) { closeUsage(); return; }
            const tabId = layout && L.focusedLeaf(layout).active_tab;
            if (tabId) closeTab(key, tabId);
        } else {
            if (usageOpen) return;
            updateAt(key, current => {
                if (!pendingTabs.size || action === "newSession") return applyTabShortcut(current, action, selectedProjectId ?? undefined);
                const shown = L.previewClosedTabs(current, pendingTabs);
                const next = applyTabShortcut(shown, action, selectedProjectId ?? undefined);
                const tabId = L.focusedLeaf(next).active_tab;
                return tabId ? L.activate(current, tabId) : current;
            });
        }
    });
    const selectedProject = projects.data?.find((p) => p.id === selectedProjectId);
    const mobileTabs = narrow && layout ? L.allTabs(layout).filter((tab) => tab.project_id === selectedProjectId) : [];
    // 좁은 화면의 상단 바에서는 대화 탭만 바로 닫는다. 빈 새 대화 화면은 조작 예산을 지키고, 터미널은 종료를 겸하므로 서랍에서 닫는다.
    const mobileSession = narrow && layout ? L.mobileView(layout).tab : undefined;
    const mobileSessionId = mobileSession?.kind === "session" ? mobileSession.id : undefined;
    const renderMobileTab = (tab: L.Tab) => <Stack direction="horizontal" align="center" gap={0} key={tab.id} data-testid="mobile-open-tab"
        onContextMenu={(event) => openContextMenu(event, `${L.tabTitle(tab)} 탭 메뉴`, [
            { label: "탭 닫기", isDisabled: closingTabs.has(tab.id), onClick: () => closeTab(key, tab.id) },
        ])}>
        <Button type="button" appearance="navigation" aria-current={layout && L.focusedLeaf(layout).active_tab === tab.id ? "page" : undefined}
            onClick={() => { leaveUsage(); updateAt(key, (current) => L.activate(current, tab.id)); mobile.setPanel(null); }}>
            {L.tabTitle(tab)}
        </Button>
        <Button type="button" variant="secondary" appearance="icon" aria-label={`${L.tabTitle(tab)} 탭 닫기`}
            title={closingTabs.has(tab.id) ? "탭 닫는 중…" : tab.kind === "session" ? SESSION_CLOSE_HINT : tab.kind === "terminal" ? "터미널을 종료하고 탭을 닫습니다." : "화면만 닫습니다. 실행은 계속되며 작성 중인 입력은 저장되지 않습니다."}
            disabled={closingTabs.has(tab.id)} aria-busy={closingTabs.has(tab.id)}
            onClick={() => closeTab(key, tab.id)}>{closingTabs.has(tab.id) ? "…" : "×"}</Button>
    </Stack>;
    const orderKeys = portrait ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    const renderProject = (p: Project) => (
        <SidebarProject key={p.id} project={p} open={open} narrow={narrow}>
            <Stack direction="horizontal" align="center" gap={0} minHeight={portrait ? undefined : 32} {...CONTEXT_ROW} data-testid="project-row" data-project={p.name} data-project-order-id={p.id}
                data-order-drop={projectDrop?.id === p.id ? projectDrop.after ? "after" : "before" : undefined}
                data-order-dragging={touchOrder?.id === p.id ? "true" : undefined}
                xstyle={[portrait ? dockStyles.projectCell : workspaceStyles.projectRow, touchOrderStyles.handle, touchOrder?.id === p.id && touchOrderStyles.lift(touchOrder.dx, touchOrder.dy)]}
                onDragOver={(event) => {
                    const source = projects.data?.find((item) => item.id === draggingProject);
                    if (!event.dataTransfer.types.includes(DRAG_PROJECT) || !source || source.id === p.id
                        || (source.folder_id ?? null) !== (p.folder_id ?? null)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    const box = event.currentTarget.getBoundingClientRect();
                    setDesktopDrop({ kind: "order", id: p.id, after: projectDropFraction(box, event.clientX, event.clientY, portrait) > 0.5 });
                }}
                onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setDesktopDrop((current) => current?.kind === "order" && current.id === p.id ? null : current);
                    }
                }}
                onDrop={(event) => {
                    const target = parseProjectDrag(event.dataTransfer.getData(DRAG_PROJECT));
                    if (!target?.project_id) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const box = event.currentTarget.getBoundingClientRect();
                    reorder(target.project_id, p.id, projectDropFraction(box, event.clientX, event.clientY, portrait) > 0.5);
                    setDraggingProject(null);
                    setDesktopDrop(null);
                }}>
                <Button appearance="navigation" aria-current={selectedProjectId === p.id ? "page" : undefined} xstyle={portrait && dockStyles.projectControl}
                    onPointerDown={() => warmProject(p.id)} onFocus={() => warmProject(p.id)}
                    data-project-drag={p.id}
                    draggable={!narrow} onDragStart={(event) => {
                        setDraggingProject(p.id);
                        event.dataTransfer.setData(DRAG_PROJECT, JSON.stringify(projectTarget(p)));
                        event.dataTransfer.effectAllowed = "copyMove";
                    }}
                    onDragEnd={() => { setDraggingProject(null); setDesktopDrop(null); }}
                    onKeyDown={(event) => {
                        if (!event.altKey || !event.shiftKey || !orderKeys.includes(event.key)) return;
                        event.preventDefault();
                        const siblings = shown.filter((item) => (item.folder_id ?? null) === (p.folder_id ?? null));
                        const next = siblings[siblings.findIndex((item) => item.id === p.id) + (event.key === orderKeys[0] ? -1 : 1)];
                        if (next) reorder(p.id, next.id, event.key === orderKeys[1]);
                    }}
                    onClick={() => { openProjectAt(baseKey, projectTarget(p), "here", true); if (narrow) setSidebar(false); }}
                    title={`${p.root_path} · ${narrow ? "길게 눌러 끌기" : "끌어서 순서 변경, 폴더 이동 또는 프로젝트 분할"} (Alt+Shift+${portrait ? "←/→" : "↑/↓"} 순서 변경)`}>
                    {p.pinned_at && <HintText aria-label="고정됨" hint="고정됨">📌</HintText>}
                    <ProjectIcon project={p} /> <GroveText type="inherit" color="inherit" maxLines={1}>{p.name}</GroveText> {!p.available && <GroveText type="supporting" color="warning">(경로 없음)</GroveText>}
                </Button>
                <StackItem size="static">
                    <Popover label={`${p.name} 메뉴`} isOpen={menuFor === p.id}
                        onOpenChange={(value) => setMenuFor(value ? p.id : null)}
                        placement="below" alignment="end" width={240} padding={2} isModal={false} hasCloseButton={false}
                        content={menuFor === p.id ? <ProjectMenu project={p} onClose={() => setMenuFor(null)} onHistory={() => setHistoryProject(p)}
                            onEdit={(field) => setEditingProject({ project: p, field })} /> : null}>
                        <Button type="button" variant="secondary" appearance="icon" width={portrait ? "auto" : 32} xstyle={portrait && dockStyles.projectMenu}
                            {...CONTEXT_TRIGGER} aria-label="프로젝트 메뉴" title={`${p.name} 메뉴`} onClick={(event) => { projectMenuTrigger.current = event.currentTarget; }}>⋯</Button>
                    </Popover>
                </StackItem>
            </Stack>
        </SidebarProject>
    );

    // 가로 모드의 사이드바와 세로 모드의 하단 패널이 같은 목록을 쓴다.
    const projectPanel = (
        <ScrollableArea axis="block" label="프로젝트 목록" height="100%" data-testid="sidebar-scroll">
        <Stack gap={1} paddingInline={2}>
            <Stack as="section" gap={portrait ? 1 : 0} data-testid="projects" xstyle={portrait && dockStyles.projectSection}
                onDragOver={(event) => {
                    if (event.defaultPrevented || !draggingProject || !event.dataTransfer.types.includes(DRAG_PROJECT)) return;
                    const folderId = projectFolderDropAt(event.target);
                    if (folderId === undefined || !canMoveToFolder(draggingProject, folderId)) { setDesktopDrop(null); return; }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDesktopDrop((current) => current?.kind === "folder" && current.folderId === folderId
                        ? current : { kind: "folder", folderId });
                }}
                onDragLeave={(event) => {
                    const folderId = projectFolderDropAt(event.target);
                    if (folderId === projectFolderDropAt(event.relatedTarget)) return;
                    setDesktopDrop((current) => current?.kind === "folder" && current.folderId === folderId ? null : current);
                }}
                onDrop={(event) => {
                    const folderId = projectFolderDropAt(event.target);
                    if (folderId === undefined || !draggingProject
                        || parseProjectDrag(event.dataTransfer.getData(DRAG_PROJECT))?.project_id !== draggingProject) return;
                    event.preventDefault();
                    setDraggingProject(null);
                    setDesktopDrop(null);
                    applySidebarDrop(draggingProject, { kind: "folder", folderId });
                }}>
                <Stack direction="horizontal" align="center" justify="between" gap={0} minHeight={portrait ? undefined : 28} paddingInlineStart={portrait ? undefined : 2} xstyle={portrait && dockStyles.projectHeading}>
                    <StackItem size="fill" data-testid="project-list-heading" data-project-folder-drop={showUnfiledDrop ? "" : undefined}
                        data-folder-drop={dropFolderId === null || undefined} xstyle={[workspaceStyles.projectListHeading, portrait && dockStyles.projectTitle, dropFolderId === null && workspaceStyles.folderDrop]}>
                        <Heading level={2} type="navigation" color={portrait ? undefined : "secondary"} xstyle={portrait && dockStyles.title}>{showUnfiledDrop ? "폴더 밖으로 이동" : "프로젝트"}</Heading>
                    </StackItem>
                    {(!narrow || ink) && create()}
                    <ActionMenu label="프로젝트 목록 옵션">
                        <Stack gap={1}>
                    <Select
                        label="프로젝트 정렬" hideLabel
                        value={projectSort}
                        onChange={(value) => {
                            const v = value === "manual" || value === "recent" ? value : "name";
                            serverStorage().setItem(PROJECT_SORT, v);
                            setProjectSort(v);
                        }}
                        options={[{ value: "name", label: "이름순" }, { value: "recent", label: "최근 활동순" }, { value: "manual", label: "직접 정렬" }]}
                    />
                    <Button type="button" variant="secondary" density="compact" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>보관됨</Button>
                        </Stack>
                    </ActionMenu>
                    {portrait && wideSidebar && <HostSwitcher compact />}
                </Stack>
                <Stack gap={portrait ? 1 : 0} xstyle={portrait && dockStyles.projectBody}>
                {showArchived && <ArchivedProjects />}
                {Boolean(folders.error) && <GroveText type="supporting" color="error" role="alert">폴더를 불러오지 못했어요. <Button type="button" appearance="link" onClick={folders.reload}>다시 확인</Button></GroveText>}
                {folderMoveBusy && <GroveText type="supporting" role="status">프로젝트 이동 중…</GroveText>}
                {folderMoveError && <GroveText type="supporting" color="error" role="alert">{folderMoveError}{pendingFolderMove && <>{" "}
                    <ServerActionButton type="button" appearance="link" onClick={() => void saveFolderMove(pendingFolderMove.path, pendingFolderMove.body)}>같은 요청 결과 확인</ServerActionButton>
                </>}</GroveText>}
                <VisuallyHidden role="status">{touchOrder ? `${shown.find((p) => p.id === touchOrder.id)?.name ?? ""} 이동 중` : ""}</VisuallyHidden>
                {!projects.data && projects.loading && <SidebarLoading label="프로젝트 불러오는 중" />}
                <ProjectFolderTree projects={shown} folders={folders.data ?? []} dropFolderId={dropFolderId} grid={portrait} renderProject={renderProject} />
                </Stack>
            </Stack>
        </Stack>
        </ScrollableArea>
    );
    const closeNotices = recentHides.entries.filter(op => op.tabId && op.error && !op.noticeDismissed).map(op =>
        <ErrorNotice key={op.key} title={op.error!} data-testid="tab-close-error"
            isDismissable dismissLabel="탭 닫기 오류 알림 닫기" onDismiss={() => recentHides.dismiss(op)}
            endContent={op.uncertain && <ServerActionButton variant="secondary" onClick={() => recentHides.retry(op)}>같은 요청 결과 확인</ServerActionButton>} />);
    const connection = <ConnStatus status={status} retryAt={retryAt} onRetry={() => stream.current?.retryNow()} />;
    // 먹의 넓은 화면은 상단 바를 없애 본문에 높이를 준다. 하단 패널과 프로젝트 분할은 상단 바의 조작·현재 위치가 필요하다.
    const header = !ink || narrow || portrait || geometry.panes.length > 1;
    const drawer = narrow ? mobile.panel : null;
    const noticeHost = closeNotices.length && !drawer ? document.getElementById("app-notices") : null;
    // 서랍을 연 동안에는 가려지므로 닫은 뒤 띄운다.
    const accountHost = drawer ? null : document.getElementById("app-notices");
    return (
        <Stack direction={portrait ? "vertical" : "horizontal"} gap={0} height="100%" data-testid="workspace" data-viewport-mode={narrow ? "narrow" : "wide"}
            xstyle={portrait && workspaceStyles.portraitRoot}>
            {!narrow && !portrait && !wideSidebar && <NavigationRail toggle={sidebarControl}
                projects={shown} folders={folders.data ?? []} selectedProjectId={selectedProjectId} warmProject={warmProject}
                onOpenProject={(project) => openProjectAt(baseKey, projectTarget(project), "here", true)}
                onEditProject={(project, field, trigger) => { projectMenuTrigger.current = trigger; setEditingProject({ project, field }); }}
                onProjectHistory={(project, trigger) => { projectMenuTrigger.current = trigger; setHistoryProject(project); }}
                recent={<RecentRail warmProject={warmProject} hides={recentHides} open={openRecent} />}
                usage={showSidebarUsage ? <RailUsage expanded={usageOpen} onOpen={showUsage} fallback={usageControl} /> : usageControl}
                controls={<>{!header && connection}{settingsControl}<HostSwitcher compact /></>} />}
            {!portrait && <MobileDrawer enabled={narrow} side="left" open={mobile.panel === "left"} drag={mobile.drag}
                label="탐색 메뉴" title={ink ? inkBrand : undefined}
                headerActions={ink ? undefined : <>{create()}{usageControl}{settingsControl}</>} onClose={() => mobile.setPanel(null)}>
                <LayoutPanel width={narrow ? "100%" : undefined} resizable={narrow ? undefined : navigation}
                    hasDivider={!narrow} padding={0} isScrollable={false}
                    role="complementary" label="탐색" data-testid="sidebar" xstyle={workspaceStyles.navigation}>
                    <Stack gap={0} height="100%" data-ui={ink ? "ink-navigation" : undefined}>
                    {drawer === "left" && closeNotices}
                    {!narrow && <Stack direction="horizontal" align="center" justify="between" gap={0} minHeight={40} paddingInline={4}>
                        {ink ? inkBrand : brand}{wideSidebar && <Stack direction="horizontal" align="center" gap={0}>
                            {ink ? !header && connection : <>{usageControl}{settingsControl}</>}{sidebarControl}
                        </Stack>}
                    </Stack>}
                    <Stack gap={0} paddingInline={2}><HostSwitcher /></Stack>
                    {ink && <>
                        <Stack paddingInline={3} paddingBlock={2}>
                            <Button type="button" data-ui="new-chat" disabled={!selectedProject?.available} onClick={startConversation}>
                                <Icon name="plus" />새 대화
                            </Button>
                        </Stack>
                        <Stack gap={0} paddingInline={2} data-ui="recent-dock">
                            <RecentPanel warmProject={warmProject} hides={recentHides} open={openRecent} splitGroups={splitGroups} shown={sidebar}
                                currentSession={layout && currentSession(layout)} />
                        </Stack>
                    </>}
                    <StackItem size="fill" xstyle={workspaceStyles.projects}>
                    {projectPanel}
                    </StackItem>
                    {ink && <Stack gap={0} paddingInline={2} xstyle={workspaceStyles.recentDock}>
                        {showSidebarUsage && <PaneVisibility value={sidebar}>
                            <SidebarUsage onOpen={showUsage} onAuthenticate={authenticateUsage} />
                        </PaneVisibility>}
                        <Stack direction="horizontal" gap={1} data-ui="navigation-footer">
                            <Button type="button" appearance="navigation" width="auto" aria-haspopup="dialog" aria-expanded={usageOpen} onClick={showUsage}>
                                <Icon name="usage" />사용량
                            </Button>
                            <Button type="button" appearance="navigation" width="auto" onClick={() => open({ kind: "settings", title: "설정" })}>
                                <Icon name="settings" />설정
                            </Button>
                        </Stack>
                    </Stack>}
                    {!ink && <Stack gap={0} paddingInline={2} xstyle={workspaceStyles.recentDock}>
                        <RecentPanel warmProject={warmProject} hides={recentHides} open={openRecent} splitGroups={splitGroups} shown={sidebar} />
                        {showSidebarUsage && <PaneVisibility value={sidebar}>
                            <SidebarUsage onOpen={showUsage} onAuthenticate={authenticateUsage} />
                        </PaneVisibility>}
                    </Stack>}
                    </Stack>
                </LayoutPanel>
            </MobileDrawer>}
            {/* 배치를 바꿔도 본문은 같은 자리에 남아 작성 중인 입력과 터미널을 유지한다. */}
            <StackItem size="fill" xstyle={workspaceStyles.mainArea}><Stack gap={0} height="100%" xstyle={workspaceStyles.main}>
            {header && <LayoutHeader height={40} padding={0} hasDivider role="banner" data-ui="workspace-header">
            <Stack direction="horizontal" align="center" height="100%" gap={narrow ? 1 : 2} paddingInline={narrow ? 2 : 4}>
                {narrow && sidebarControl}
                {(narrow ? !ink : portrait || !wideSidebar) && brand}
                {/* 현재 위치는 별도 줄 대신 상단 바 안에 둔다. */}
                <NavigationContext layout={layout} projects={projects.data ?? NO_PROJECTS}
                    splitProject={geometry.panes.length > 1 ? selectedProject : undefined}
                    open={open} onBrowseProjects={() => setSidebar(true)} sidebarOpen={sidebar} narrow={narrow} />
                {portrait && !wideSidebar && <Stack direction="horizontal" align="center" gap={0} role="group" aria-label="빠른 탐색" data-testid="dock-controls"><HostSwitcher compact />{dockControls}</Stack>}
                {connection}
                {ink && narrow && <Stack as="div" ref={setHeaderTools} direction="horizontal" gap={0} data-testid="header-tools" />}
                {narrow && !ink && <Button variant="secondary" appearance="icon" aria-label="새 대화" title="새 대화"
                    disabled={!selectedProject || !selectedProject.available} onClick={startConversation}><Icon name="plus" /></Button>}
                {mobileSessionId && !ink && <Button variant="secondary" appearance="icon" aria-label="현재 탭 닫기" title={SESSION_CLOSE_HINT}
                    onClick={() => closeTab(key, mobileSessionId)}><Icon name="close" /></Button>}
                {narrow && <Button variant="secondary" appearance="icon" aria-label="열린 세션" title="열린 세션"
                    aria-expanded={mobile.panel === "right"} onClick={() => mobile.setPanel("right")}>
                    <Icon name="panel" />
                </Button>}
            </Stack>
            </LayoutHeader>}
            {historyProject && <ProjectHistoryDialog key={historyProject.id} project={historyProject} narrow={narrow} onClose={closeHistory}
                open={(target, how) => { setHistoryProject(null); open(target, how); }} />}
            {editingProject && <ProjectEditDialog key={editingProject.project.id} {...editingProject} onClose={closeProjectEdit} />}
            {settingsTarget && <PushStatusContext.Provider value={pushStatus}><SettingsDialog key={`${settingsTarget.project_id ?? ""}:${settingsTarget.resource_id ?? ""}`}
                target={settingsTarget} projectName={projects.data?.find((p) => p.id === settingsTarget.project_id)?.name}
                onClose={() => setSettingsTarget(null)} /></PushStatusContext.Provider>}
            {adding === "project" && <AddProjectDialog blockedReason={serverBlocked} beforeMutation={requireServerAction} onDone={projectAdded} onClose={closeCreation} />}
            {adding === "folder" && <ProjectFolderDialog onDone={() => { setAdding(null); folders.reload(); }} onClose={closeCreation} />}
            {notice && (
                <Banner status="warning" role="status" title={notice} endContent={<Stack direction="horizontal" gap={2}>
                    <ServerActionButton variant="secondary" onClick={() => { setNotice(null); flush(); }}>배치 다시 저장</ServerActionButton>
                    <Button variant="secondary" onClick={() => setNotice(null)}>닫기</Button>
                </Stack>} />
            )}
            {closeError && <ErrorNotice key={closeError} title={closeError} data-testid="tab-close-error" onDismiss={() => setCloseError(null)}
                endContent={<Button variant="secondary" onClick={() => setCloseError(null)}>닫기</Button>} />}
            {noticeHost && createPortal(closeNotices, noticeHost)}
            {accountHost && createPortal(<AccountNotices
                onLogin={(protocol) => open({ kind: "settings", resource_id: `agent-login:${protocol}`, title: "설정" })} />, accountHost)}
            {openingTerminal && <LoadingBar label="터미널 여는 중…" />}
            {usageVisited && <CreationDialog label="사용량" isOpen={usageOpen} onClose={closeUsage} width="88em" xstyle={dashboardStyles.dialog}
                // 모바일은 바깥을 눌러 닫으므로 위아래에 누를 수 있는 여백을 남긴다.
                maxHeight={narrow ? "82dvh" : undefined}>
                <Suspense fallback={<LoadingBar label="사용량 여는 중…" />}>
                    <PaneVisibility value={usageOpen}><UsagePanel onClose={closeUsage}
                        onAuthenticate={(protocol) => { leaveUsage(); open({ kind: "settings", resource_id: `agent-auth:${protocol}`, title: "설정" }); }} /></PaneVisibility>
                </Suspense>
            </CreationDialog>}
            <StackItem size="fill" data-ui="workspace-body">
                <PaneToolsTarget.Provider value={ink && narrow ? headerTools ?? false : null}>
                <Stack as="main" ref={projectContainer} direction="horizontal" gap={0} height="100%" xstyle={splitStyles.projectRoot}>
                    {Object.entries(savedLayouts).map(([id, saved]) => {
                        const rect = placements.get(id);
                        const projectId = projectAt(id);
                        return <Stack key={id} direction="horizontal" gap={0} hidden={!rect} inert={!rect} data-project-pane={projectId}
                            data-project-focused={!!rect && projectId === selectedProjectId}
                            xstyle={splitStyles.projectPane(rect?.x ?? 0, rect?.y ?? 0, rect?.width ?? 1, rect?.height ?? 1)}
                            onPointerDownCapture={() => rect && projectId !== selectedProjectId && focusAt(id)}
                            onFocusCapture={() => rect && projectId !== selectedProjectId && focusAt(id)}>
                            <SavedLayout id={id} layout={layouts[id]!} storedLayout={saved} onUpdate={updateAt} onCloseTab={closeTab} closingTabs={closingTabs} onOpen={openAt} onProjectDrop={dropProject}
                                onCloseProject={geometry.panes.length > 1 ? closeProject : undefined}
                                projectId={projectId} onNewTerminal={newTerminalAt}
                                recentReveal={recentReveal?.layoutId === id && id === key ? recentReveal : undefined}
                                visible={!!rect} projects={projects.data ?? NO_PROJECTS} />
                        </Stack>;
                    })}
                    {[...placements].filter(([id]) => !layouts[id]).map(([id, rect]) =>
                        <Center key={id} padding={8} xstyle={splitStyles.projectPane(rect.x, rect.y, rect.width, rect.height)}>
                            <GroveText type="supporting" color="secondary">배치 불러오는 중…</GroveText>
                        </Center>)}
                    {!narrow && <ProjectSplitDividers layout={projectGroup} container={projectContainer} update={projectSplits.update} />}
                </Stack>
                </PaneToolsTarget.Provider>
            </StackItem>
            </Stack></StackItem>
            <MobileDrawer enabled={narrow} side="right" open={mobile.panel === "right"} drag={mobile.drag}
                label="열린 세션" onClose={() => mobile.setPanel(null)}
                headerActions={<Button type="button" variant="secondary" aria-label="새 대화 시작"
                    disabled={!selectedProject?.available || !layout || L.allTabs(layout).length >= L.MAX_TABS}
                    onClick={() => {
                        if (!selectedProject) return;
                        mobile.setPanel(null);
                        open(L.newConversationTab(selectedProject.id));
                        requestNewConversation(selectedProject.id);
                    }}><Icon name="plus" size={16} />새 대화</Button>}>
                {narrow && <Stack as="nav" gap={0} height="100%" aria-label="현재 프로젝트 열린 탭">
                    {drawer === "right" && closeNotices}
                    <StackItem size="fill" isScrollable aria-label="현재 프로젝트 세션">
                        {/* 새 대화와 방금 연 세션이 위에 오도록 최근에 연 순서로 둔다. */}
                        <Stack gap={1} padding={2}>
                            {mobileTabs.filter((tab) => tab.kind === "project").map(renderMobileTab)}
                            {mobileTabs.filter((tab) => tab.kind === "session").reverse().map(renderMobileTab)}
                        </Stack>
                        {selectedProjectId && <MobileTerminals projectId={selectedProjectId} tabs={mobileTabs.filter((tab) => tab.kind === "terminal")}
                            renderTab={renderMobileTab} open={(target) => { open(target); mobile.setPanel(null); }} />}
                    </StackItem>
                    {selectedProjectId && <Stack gap={0} padding={2} xstyle={workspaceStyles.mobileTerminalDock}>
                        <ServerActionButton type="button" variant="secondary"
                            disabled={!selectedProject?.available || openingTerminal || !layout || L.allTabs(layout).length >= L.MAX_TABS}
                            onClick={() => { mobile.setPanel(null); void newTerminal(); }}>
                            <Icon name="terminal" size={16} />새 터미널
                        </ServerActionButton>
                    </Stack>}
                </Stack>}
            </MobileDrawer>
            {portrait && <NavigationDock open={wideSidebar} projects={projectPanel} controls={wideSidebar && dockControls}
                recent={<RecentPanel presentation="dock" warmProject={warmProject} hides={recentHides} open={openRecent} splitGroups={splitGroups} shown={wideSidebar} />}
                showUsage={showSidebarUsage} onOpenUsage={showUsage} onAuthenticate={authenticateUsage} />}
        </Stack>
    );
}

function currentSession(layout: L.Layout): string | undefined {
    const leaf = L.focusedLeaf(layout);
    const tab = leaf.tabs.find((item) => item.id === leaf.active_tab);
    return tab?.kind === "session" ? tab.resource_id ?? undefined : undefined;
}

/// 서버 연결 상태(UI-027). 끊기면 네트워크 문제인지 서버 문제인지와 다음 재시도까지 남은 시간을 보이고, 바로 재시도할 수 있다.
function ConnStatus({ status, retryAt, onRetry }: { status: string; retryAt?: number; onRetry: () => void }) {
    const [now, setNow] = useState(Date.now());
    const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
    useEffect(() => {
        const on = () => setOnline(navigator.onLine);
        window.addEventListener("online", on);
        window.addEventListener("offline", on);
        return () => {
            window.removeEventListener("online", on);
            window.removeEventListener("offline", on);
        };
    }, []);
    useEffect(() => {
        if (status !== "offline") return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [status]);
    const left = retryAt ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0;
    const label =
        status === "live"
            ? "연결됨"
            : status === "connecting"
              ? "연결 중"
              : status === "reconnecting"
                ? "재연결 중"
                : status === "auth_expired"
                  ? "로그인 만료"
                  : !online
                    ? "오프라인 · 네트워크 없음"
                    : `서버 연결 끊김 · ${left}초 후 재시도`;
    return (
        <>
        <HeaderUpdates connected={status === "live"} online={online} />
        {status !== "live" && <HintText color={status === "offline" || status === "auth_expired" ? "error" : "warning"} hint={`서버 연결 상태: ${label}`} data-testid="conn" role="status">
            <StatusDot variant={status === "offline" || status === "auth_expired" ? "error" : "warning"} label={label} />
            <VisuallyHidden>{label}</VisuallyHidden>
            {status === "offline" && (
                <Button variant="secondary" density="compact" onClick={onRetry}>
                    지금 재연결
                </Button>
            )}
        </HintText>}
        </>
    );
}
