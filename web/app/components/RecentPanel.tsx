import { SidebarLoading } from "./sidebar/SidebarLoading";
import { StatusBadge } from "../design/StatusBadge";
import { Card } from "@astryxdesign/core/Card";
import { List as GroveList, ListItem as GroveListItem } from "@astryxdesign/core/List";
import { Text as GroveText } from "@astryxdesign/core/Text";
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, api, isTransportError } from "../api/client";
import type { RecentItem, RecentPage } from "../api/generated";
import { isActivityAnimated, loadPrefs, savePrefs, usePrefs } from "../state/device";
import type { RecentHides } from "../state/useRecentHides";
import { prepareRecentPatch } from "../state/recentPatch";
import { RECENT_PAGE_SIZE, readRecentRange, recentRangeKey } from "../state/recentQuery";
import { effectiveRecentWindow, groupBySplit, recentWindowLabel, type RecentSplitGroup, type RecentWindow } from "../state/recentWindow";
import { When } from "./When";
import { querySnapshot, revalidateQuery, subscribeQuery, useQuery } from "../state/store";
import { usePageVisible, usePaneVisible } from "../state/paneVisibility";
import { prefetchConversation } from "../state/workspaceStartup";
import { DRAG_OPEN } from "../state/layout";
import type { Opener } from "./Workspace";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { checkCompatibility, useServerBlockReason } from "./pwa/lifecycle";
import { Stack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Text";
import { ProjectIcon } from "./ProjectIcon";
import { Icon } from "./icons";
import { Button } from "../design/Button";
import { dockStyles } from "./sidebar/dock.stylex";
import { RECENT_VISIBLE_ROWS, workspaceStyles } from "./workspace.stylex";
import { railStyles } from "./sidebar/rail.stylex";
import { splitStyles } from "./split-layout.stylex";
import { ErrorNotice } from "../design/TimedNotice";
import { openContextMenu } from "../state/contextMenu";

/// 항목 id로 정해지는 실행 줄의 주기(1.5–2.1초)와 시작 위치. 다시 그려도 같은 행은 같은 값을 받는다.
function runningPhase(id: string): [string, string] {
    let hash = 0;
    for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
    hash = (hash ^ (hash >>> 16)) >>> 0;
    const duration = 1500 + (hash % 7) * 100;
    return [`${duration}ms`, `-${(hash >>> 3) % duration}ms`];
}

const STATUS: Record<string, string> = {
    queued: "실행 대기",
    awaiting_approval: "승인 대기",
    awaiting_input: "답변 대기",
    unknown_result: "결과 확인 필요",
    archived: "보관됨",
    missing: "삭제됨",
    project_unavailable: "프로젝트 없음",
    failed: "오류",
    interrupted: "중단됨",
};

const NO_SPLITS: readonly RecentSplitGroup[] = [];
// 앱 복귀·서랍 열기·첫 화면 선조회가 거의 동시에 일어나면 같은 요청을 쓴다.
const RECENT_REFRESH_COALESCE_MS = 750;

/// 최근 대화의 상태 표시. 목록의 행과 접은 사이드바의 고리가 같은 규칙을 쓴다.
export function recentState(it: RecentItem): "running" | "question" | "completed" | undefined {
    return it.status === "running" ? "running" : it.status === "awaiting_input" ? "question" : it.completion_unread ? "completed" : undefined;
}

// 이전 데몬이 반환한 기록에서도 대화만 표시한다.
const sessionItems = (page: RecentPage | undefined, hides: RecentHides) =>
    page?.items.filter((it) => it.kind === "session" && !hides.isHidden(it));

/// 보이는 최근 목록이 함께 하는 일: 열 가능성이 높은 대화의 본문을 미리 받고, 표시 시작·앱 복귀·60초마다 목록을 다시 읽는다.
function useRecentWatch(key: string, items: readonly RecentItem[] | undefined, visible: boolean) {
    // 목록을 보는 동안 열 가능성이 높은 대화(실행 중·새 완료 우선, 상위 몇 개)의 본문을 미리 받아 둔다. 한 번 받고 구독은 바로 놓는다.
    const likely = visible ? likelySessions(items ?? []).join(" ") : "";
    useEffect(() => {
        for (const id of likely ? likely.split(" ") : []) prefetchConversation(id, ["messages", "turns", "session"])();
    }, [likely]);
    useEffect(() => {
        if (!visible) return;
        const refresh = () => revalidateQuery(key, RECENT_REFRESH_COALESCE_MS);
        // 실시간 이벤트 연결이 복구될 때까지 기다리지 않는다.
        refresh();
        const restore = (event: PageTransitionEvent) => { if (event.persisted && !document.hidden) refresh(); };
        window.addEventListener("pageshow", restore);
        const timer = setInterval(refresh, 60_000);
        return () => { window.removeEventListener("pageshow", restore); clearInterval(timer); };
    }, [key, visible]);
}

function hideRecent(it: RecentItem, hides: RecentHides) {
    const request = prepareRecentPatch(it, { hidden: true });
    hides.hide(it, async () => { await request(); return it.id; });
}

/// 최근 대화를 열고 접근 기록을 남긴다. 열기는 바로 끝나며, 기록 실패만 accessError로 돌려준다.
function useRecentOpen(hides: RecentHides, open: Opener) {
    const [accessError, setAccessError] = useState<string | null>(null);
    const accessAttempt = useRef(0);
    const serverBlocked = useServerBlockReason();
    const openItem = (it: RecentItem) => {
        const attempt = ++accessAttempt.current;
        setAccessError(null);
        open({ kind: "session", project_id: it.project_id, resource_id: it.resource_id, title: it.title });
        if (serverBlocked) return;
        // 접근 기록은 갱신하되 대화의 정렬·시간 표시는 마지막 메시지·확정 답변 시각을 그대로 쓴다.
        // view_state를 보내지 않아 읽던 위치·읽음 정보는 그대로 둔다.
        // 완료 확인은 클릭한 요청 ID만 보낸다. 그 뒤 도착한 다른 완료까지 확인하지 않는다.
        void hides.reopen(it, () => api.post<void>("/recent/touch", {
            kind: "session", project_id: it.project_id, resource_id: it.resource_id, title: it.title,
            ...(it.completion_unread && it.completed_turn_id
                ? { seen_completed_turn_id: it.completed_turn_id } : {}),
        }))
            .catch((e) => {
                // 열기는 이미 처리했다. 백그라운드 접근 기록의 응답 유실을 열린 대화의 실패처럼 남기지 않는다.
                if (isTransportError(e, true)) void checkCompatibility();
                else if (attempt === accessAttempt.current) setAccessError(e instanceof ApiError ? e.message : "최근 접근 기록을 갱신하지 못했습니다.");
            });
    };
    return { openItem, accessError, clearAccessError: () => setAccessError(null) };
}

export function RecentPanel({ hides, open, warmProject, splitGroups = NO_SPLITS, presentation = "sidebar", shown = true, currentSession }: {
    hides: RecentHides; open: Opener; warmProject?: (id: string) => void; splitGroups?: readonly RecentSplitGroup[]; presentation?: "sidebar" | "dock" | "home"; shown?: boolean;
    /** 지금 보고 있는 대화. 먹의 목록에서만 배경으로 표시한다. */
    currentSession?: string;
}) {
    const compact = presentation !== "home";
    const dock = presentation === "dock";
    const ink = usePrefs("design").design === "ink" && presentation === "sidebar";
    const [limits, setLimits] = useState<Partial<Record<RecentWindow, number>>>({});
    const { openItem, accessError, clearAccessError } = useRecentOpen(hides, open);
    const serverBlocked = useServerBlockReason();
    const prefs = usePrefs("recentWindows", "recentWindow", "activityDisplay");
    const range = effectiveRecentWindow(prefs.recentWindow, prefs.recentWindows);
    const limit = limits[range] ?? RECENT_PAGE_SIZE;
    const key = recentRangeKey(range, limit);
    const extension = useRef<{ key: string; page: RecentPage } | null>(null);
    const recent = useQuery<RecentPage>(key, () => {
        const previous = extension.current?.key === key ? extension.current.page : undefined;
        extension.current = null;
        return readRecentRange(range, limit, previous);
    },
        { keepPreviousData: true, scope: "recent:range" });
    const items = sessionItems(recent.data, hides);
    const paneVisible = usePaneVisible();
    const pageVisible = usePageVisible();
    const visible = shown && paneVisible && pageVisible;
    // 실행 줄은 목록이 보이고 진행 표시 애니메이션을 고른 경우에만 움직인다. 그 밖에는 같은 줄을 정지 상태로 둔다.
    const runningMotion = visible && isActivityAnimated(prefs.activityDisplay);
    useRecentWatch(key, items, visible);

    const windows = prefs.recentWindows;
    const ready = recent.data !== undefined;
    useEffect(() => {
        if (!visible || !ready || serverBlocked) return;
        for (const option of windows) {
            if (option !== range) subscribeQuery(recentRangeKey(option, RECENT_PAGE_SIZE),
                () => readRecentRange(option, RECENT_PAGE_SIZE), () => undefined)();
        }
    }, [visible, ready, range, windows, serverBlocked]);

    return (
        <Stack as="section" gap={compact ? 0 : 2} paddingBlock={compact ? 0 : 2}
            xstyle={compact && (dock ? dockStyles.recent : workspaceStyles.recentPanel)} aria-label={presentation === "home" ? "홈 최근" : "최근"}>
            <Stack direction="horizontal" align="center" justify="between" gap={dock ? 0 : 2} paddingInline={dock ? undefined : 2} minHeight={dock ? undefined : 32}
                xstyle={dock && dockStyles.recentHeading}>
                <Heading level={presentation === "home" ? 1 : 2} type={presentation === "home" ? undefined : "navigation"} xstyle={dock && dockStyles.title}>최근</Heading>
                <Stack direction="horizontal" gap={0} role="group" aria-label="시간 범위" xstyle={dock && dockStyles.recentRanges}>
                    {prefs.recentWindows.map((option) => (
                        <Button key={option} appearance="choice" xstyle={dock && dockStyles.recentRange} aria-pressed={range === option}
                            aria-label={`최근 ${recentWindowLabel(option)} 범위`} onClick={() => {
                                if (option === range) return;
                                extension.current = null;
                                savePrefs({ ...loadPrefs(), recentWindow: option });
                            }}>
                            {recentWindowLabel(option)}
                        </Button>
                    ))}
                </Stack>
            </Stack>
            <Stack gap={0} xstyle={compact && (dock ? dockStyles.recentItems : workspaceStyles.recentItems)}
                role={compact ? "region" : undefined} aria-label={compact ? "최근 목록" : undefined}
                tabIndex={compact ? 0 : undefined} data-testid="recent-scroll">
            {hides.entries.filter(op => op.error && (!op.tabId || op.noticeDismissed)).map(op => <Stack key={op.key} direction="horizontal" align="center" gap={1}>
                <GroveText as="p" type="supporting" color="error" role="alert">{op.error}</GroveText>
                {op.uncertain ? <ServerActionButton appearance="link" onClick={() => hides.retry(op)}>같은 요청 결과 확인</ServerActionButton>
                    : <Button appearance="link" onClick={() => hides.dismiss(op)}>닫기</Button>}
            </Stack>)}
            {accessError && <Stack direction="horizontal" align="center" gap={1}>
                <GroveText as="p" type="supporting" color="error" role="alert">{accessError}</GroveText>
                <Button appearance="link" onClick={clearAccessError}>닫기</Button>
            </Stack>}
            {Boolean(recent.error) && <GroveText as="p" display="block" type="inherit" color="error" role="alert">
                {recent.error instanceof ApiError ? recent.error.message : "최근 목록을 불러오지 못했습니다."}
            </GroveText>}
            {!recent.data && recent.loading && <SidebarLoading label="최근 목록 불러오는 중" compact />}
            <GroveList density="compact" edge="flush" xstyle={compact && workspaceStyles.recentList} data-testid="recent-list" aria-busy={recent.loading}>
                {groupBySplit(items ?? [], splitGroups).map(({ item, linked: members }) => members.length === 0 ? row(item) : (
                    <GroveListItem key={item.id} xstyle={[compact && workspaceStyles.recentRow, dock && dockStyles.recentRow]} data-testid="recent-split-group" aria-label="분할로 함께 연 대화" label={
                        <Card variant="muted" padding={0} xstyle={workspaceStyles.recentGroup} data-testid="recent-split-surface">
                        <GroveList density="compact" edge="flush" xstyle={compact && workspaceStyles.recentList}>
                            {row(item, members.map((m) => m.title).join(", "))}
                            {members.map((m) => row(m, [item, ...members].filter((other) => other !== m).map((other) => other.title).join(", ")))}
                        </GroveList>
                        </Card>
                    } />
                ))}
            </GroveList>
            {!recent.loading && items?.length === 0 && <Stack paddingInline={2}><GroveText as="p" display="block" type="supporting" color="secondary">최근 항목 없음</GroveText></Stack>}
            {recent.data?.next_offset != null && (
                <Button variant="secondary" disabled={recent.loading || recent.isPreviousData} onClick={() => {
                    const next = recent.data!.next_offset! + RECENT_PAGE_SIZE;
                    const target = recentRangeKey(range, next);
                    extension.current = querySnapshot(target).data === undefined ? { key: target, page: recent.data! } : null;
                    setLimits(current => ({ ...current, [range]: next }));
                }}>
                    더 보기
                </Button>
            )}
            </Stack>
        </Stack>
    );

    function row(it: RecentItem, linkedTo?: string) {
        const running = it.status === "running";
        const completed = it.completion_unread;
        if (ink) return inkRow(it, linkedTo);
        return (
                    <GroveListItem key={it.id} xstyle={[compact && workspaceStyles.recentRow, dock && dockStyles.recentRow, workspaceStyles.recentState,
                        running && workspaceStyles.recentRunning, running && runningMotion && workspaceStyles.recentRunningMotion,
                        running && runningMotion && workspaceStyles.recentRunningPhase(...runningPhase(it.id))]}
                        data-testid={presentation === "home" ? "home-recent-item" : "recent-item"}
                        data-recent-state={recentState(it)}
                        onContextMenu={(event) => openContextMenu(event, `${it.title} 메뉴`, [
                            { label: "최근에서 숨기기", isDisabled: Boolean(serverBlocked), onClick: () => hideRecent(it, hides) },
                        ])}
                        data-session={it.resource_id} label={
                        <Button type="button" appearance="navigation" density={presentation === "home" ? "touch" : undefined}
                            xstyle={compact && [workspaceStyles.recentRowControl, dock && dockStyles.recentRowControl, workspaceStyles.recentTitle]}
                            aria-description={running ? "실행 중" : completed ? "완료 · 확인 안 함" : undefined}
                            onPointerDown={() => warmProject?.(it.project_id)} onFocus={() => warmProject?.(it.project_id)}
                            onClick={() => openItem(it)} title={`${it.project_name} · ${it.title}${linkedTo ? ` · 분할로 함께 열림: ${linkedTo}` : ""}`}
                            draggable
                            onDragStart={(e) => {
                                const target = { kind: "session", project_id: it.project_id, resource_id: it.resource_id, title: it.title };
                                e.dataTransfer.setData(DRAG_OPEN, JSON.stringify(target));
                                e.dataTransfer.effectAllowed = "copy";
                            }}
                        >
                            <Stack as="span" direction="horizontal" align="center" gap={1} xstyle={workspaceStyles.recentTitleContent} width="100%">
                                <ProjectIcon size={12} project={{ id: it.project_id, name: it.project_name, icon: it.project_icon ?? null,
                                    icon_color: it.icon_color, icon_photo_sha256: it.icon_photo_sha256 }} />
                                <GroveText type="inherit" color="inherit" maxLines={1} hasTruncateTooltip={false} weight={completed ? "bold" : running ? "semibold" : "normal"}>
                                    {it.pinned && <GroveText type="inherit" color="inherit" aria-label="고정됨">★ </GroveText>}
                                    {it.title}
                                    {STATUS[it.status] && <>{" "}<StatusBadge status={it.status}>{STATUS[it.status]}</StatusBadge></>}
                                    {it.unread && it.status !== "running" && !it.completion_unread && <GroveText type="supporting" color="secondary" aria-label="읽지 않음"> ●</GroveText>}
                                    {linkedTo && <GroveText type="supporting" color="secondary" aria-label={`분할로 함께 열림: ${linkedTo}`}> ⧉</GroveText>}
                                </GroveText>
                            </Stack>
                        </Button>
                    } endContent={
                        <Stack direction="horizontal" align="center" gap={0} xstyle={workspaceStyles.recentActions}>
                            <GroveText type="supporting" color="secondary" textWrap="nowrap" xstyle={workspaceStyles.recentTime} data-testid="recent-time">
                                <When at={it.last_activity_at} relative compact />
                            </GroveText>
                            <ServerActionButton appearance="icon" density="compact" width="var(--spacing-8)"
                                xstyle={[workspaceStyles.recentClose, compact && workspaceStyles.recentRowControl, dock && dockStyles.recentRowControl]}
                                aria-label="최근에서 숨기기" title="최근에서 숨기기"
                                onClick={() => hideRecent(it, hides)}>
                                <Icon name="close" size={12} />
                            </ServerActionButton>
                        </Stack>
                    } />
        );
    }

    // 먹의 최근 행: 제목 아래에 상태·프로젝트·시간을 글자로 둔다.
    function inkRow(it: RecentItem, linkedTo?: string) {
        const state = recentState(it);
        const word = state ? INK_STATE[state] : STATUS[it.status];
        return <GroveListItem key={it.id} data-testid="recent-item" data-recent-state={state} data-session={it.resource_id} label={
            <Button type="button" appearance="navigation" aria-current={it.resource_id === currentSession ? "page" : undefined}
                aria-description={[word, it.project_name].filter(Boolean).join(" · ")}
                onPointerDown={() => warmProject?.(it.project_id)} onFocus={() => warmProject?.(it.project_id)}
                onClick={() => openItem(it)} title={`${it.project_name} · ${it.title}${linkedTo ? ` · 분할로 함께 열림: ${linkedTo}` : ""}`}
                draggable
                onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_OPEN, JSON.stringify({ kind: "session", project_id: it.project_id, resource_id: it.resource_id, title: it.title }));
                    e.dataTransfer.effectAllowed = "copy";
                }}>
                <Stack as="span" direction="horizontal" align="center" gap={2} xstyle={workspaceStyles.recentTitleContent} width="100%">
                    <ProjectIcon size={32} project={{ id: it.project_id, name: it.project_name, icon: it.project_icon ?? null,
                        icon_color: it.icon_color, icon_photo_sha256: it.icon_photo_sha256 }} />
                    <Stack as="span" gap={0} xstyle={workspaceStyles.recentTitleContent}>
                        <GroveText type="inherit" color="inherit" maxLines={1} hasTruncateTooltip={false} data-ui="recent-title">
                            {it.pinned && <GroveText type="inherit" color="inherit" aria-label="고정됨">★ </GroveText>}
                            {it.title}
                            {linkedTo && <GroveText type="supporting" color="secondary" aria-label={`분할로 함께 열림: ${linkedTo}`}> ⧉</GroveText>}
                        </GroveText>
                        {/* 상태와 프로젝트는 버튼 설명으로 읽는다. 이름은 제목만 남겨 음성·키보드 탐색을 짧게 유지한다. */}
                        <GroveText type="inherit" color="inherit" maxLines={1} hasTruncateTooltip={false} aria-hidden="true" data-ui="recent-meta">
                            {word && <span data-ui="recent-word" data-status={it.status}>{word}</span>}
                            {it.project_name}{state !== "running" && <> · <span data-testid="recent-time"><When at={it.last_activity_at} relative /></span></>}
                        </GroveText>
                    </Stack>
                </Stack>
            </Button>
        } endContent={
            <ServerActionButton appearance="icon" density="compact" aria-label="최근에서 숨기기" title="최근에서 숨기기"
                onClick={() => {
                    const request = prepareRecentPatch(it, { hidden: true });
                    hides.hide(it, async () => { await request(); return it.id; });
                }}>
                <Icon name="close" size={12} />
            </ServerActionButton>
        } />;
    }
}

const INK_STATE = { running: "작업 중", question: "답변 대기", completed: "완료" } as const;

const RAIL_STATE = {
    running: { ring: railStyles.ringRunning, label: "실행 중" },
    question: { ring: railStyles.ringQuestion, label: "답변 대기" },
    completed: { ring: railStyles.ringCompleted, label: "완료 · 확인 안 함" },
} as const;

/// 접은 사이드바에 둘 대화. 상태(실행 중·답변 대기·미확인 완료)가 있는 대화를 먼저 고르고 남는 자리를 최근 순서로 채운 뒤, 목록과 같은 순서로 돌려준다.
/// 오래 도는 대화는 새 대화에 밀려 목록 아래로 내려가므로, 앞에서부터 자르면 진행 중인 대화가 빠진다.
export function railSessions(items: readonly RecentItem[], limit = RECENT_VISIBLE_ROWS): RecentItem[] {
    const picked = new Set([...new Set([...items.filter(recentState), ...items])].slice(0, limit));
    return items.filter((it) => picked.has(it));
}

/// 접은 사이드바의 최근 대화. 상태가 있는 대화에만 고리를 두르고, 실행 중인 대화의 고리만 돈다.
/// 정지 표시·숨김·모션 줄이기·보이지 않는 화면에서는 같은 고리를 끝까지 채운 채 세운다.
export function RecentRail({ hides, open, warmProject }: { hides: RecentHides; open: Opener; warmProject?: (id: string) => void }) {
    const prefs = usePrefs("recentWindows", "recentWindow", "activityDisplay");
    const range = effectiveRecentWindow(prefs.recentWindow, prefs.recentWindows);
    const key = recentRangeKey(range, RECENT_PAGE_SIZE);
    const recent = useQuery<RecentPage>(key, () => readRecentRange(range, RECENT_PAGE_SIZE), { keepPreviousData: true, scope: "recent:range" });
    const sessions = sessionItems(recent.data, hides);
    const items = sessions && railSessions(sessions);
    const paneVisible = usePaneVisible();
    const pageVisible = usePageVisible();
    const visible = paneVisible && pageVisible;
    const spinning = visible && isActivityAnimated(prefs.activityDisplay);
    useRecentWatch(key, items, visible);
    const { openItem, accessError, clearAccessError } = useRecentOpen(hides, open);
    const serverBlocked = useServerBlockReason();
    const noticeHost = accessError ? document.getElementById("app-notices") : null;
    return <>
        {/* 48px 폭에는 문장을 둘 자리가 없어 접근 기록 실패는 떠 있는 알림으로 알린다. */}
        {noticeHost && createPortal(<ErrorNotice key={accessError} title={accessError!} isDismissable
            dismissLabel="최근 접근 기록 오류 알림 닫기" onDismiss={clearAccessError} />, noticeHost)}
        {Boolean(items?.length) && <>
            <Stack gap={0} align="center" role="group" aria-label="최근 대화" xstyle={railStyles.recent} data-testid="rail-recent">
                {items!.map((it) => {
                    const state = recentState(it);
                    const label = state ? RAIL_STATE[state].label : STATUS[it.status];
                    const spin = state === "running" && spinning;
                    return <Button key={it.id} type="button" appearance="icon" xstyle={railStyles.control}
                        onContextMenu={(event) => openContextMenu(event, `${it.title} 메뉴`, [
                            { label: "최근에서 숨기기", isDisabled: Boolean(serverBlocked), onClick: () => hideRecent(it, hides) },
                        ])}
                        data-testid="rail-recent-item" data-recent-state={state} data-session={it.resource_id}
                        aria-label={`${it.project_name} · ${it.title}`} aria-description={label}
                        title={`${it.project_name} · ${it.title}${label ? ` · ${label}` : ""}`}
                        onPointerDown={() => warmProject?.(it.project_id)} onFocus={() => warmProject?.(it.project_id)}
                        onClick={() => openItem(it)}>
                        <Stack as="span" gap={0} align="center" justify="center" xstyle={railStyles.donut}>
                            {state && <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"
                                {...stylex.props(railStyles.ring, RAIL_STATE[state].ring, spin && splitStyles.tabRingSpin)}>
                                <circle {...stylex.props(splitStyles.tabRing, railStyles.ringStrong, spin && splitStyles.tabRingTrack)} cx="12" cy="12" r="10" />
                                {spin && <circle {...stylex.props(splitStyles.tabRing, railStyles.ringStrong, splitStyles.tabRingSweep)} cx="12" cy="12" r="10" pathLength="100" />}
                            </svg>}
                            <ProjectIcon size={12} project={{ id: it.project_id, name: it.project_name, icon: it.project_icon ?? null,
                                icon_color: it.icon_color, icon_photo_sha256: it.icon_photo_sha256 }} />
                        </Stack>
                    </Button>;
                })}
            </Stack>
            <Stack as="span" gap={0} aria-hidden="true" xstyle={railStyles.separator} />
        </>}
    </>;
}

/// 사전 조회 대상: 실행 중·새 완료가 있는 대화를 먼저, 나머지는 최근 순서대로 최대 3개.
export function likelySessions(items: readonly RecentItem[], limit = 3): string[] {
    const sessions = items.filter((it) => it.kind === "session");
    const urgent = sessions.filter((it) => it.status === "running" || it.completion_unread);
    return [...new Set([...urgent, ...sessions].map((it) => it.resource_id))].slice(0, limit);
}
