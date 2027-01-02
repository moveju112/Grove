import * as stylex from "@stylexjs/stylex";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, api, authGeneration } from "../api/client";
import { Button } from "../design/Button";
import { CodeBlock } from "../design/CodeBlock";
import { HintText } from "../design/HintText";
import { createContentCache, textBytes } from "../state/contentCache";
import { usePageVisible, usePaneVisible } from "../state/paneVisibility";
import { useQuery } from "../state/store";
import { Stack } from "../ui/Stack";
import { Heading, Text } from "../ui/Text";
import { runLabel, useAgentRuns, type AgentRun } from "./agentRuns";
import { PendingServerActionButton } from "./pwa/ServerActionButton";
import { toolPanelStyles as styles } from "./tool-panel.stylex";
import { formatDuration } from "./turn-timing/model";
import { When } from "./When";
import type { Opener } from "./Workspace";

export type TaskRow = {
    id: string;
    command: string;
    cwd: string;
    status: "running" | "completed" | "failed" | "timeout" | "cancelled" | "unknown";
    exit_code: number | null;
    reason: string | null;
    stdout_bytes: number;
    stderr_bytes: number;
    started_at: string;
    ended_at: string | null;
    script?: { id: string; name: string; revision: number } | null;
};

const LABEL: Record<TaskRow["status"], string> = {
    running: "실행 중",
    completed: "완료",
    failed: "실패",
    timeout: "시간 초과로 종료",
    cancelled: "취소됨",
    unknown: "결과 불명",
};
const TONE: Partial<Record<TaskRow["status"] | AgentRun["status"], stylex.StyleXStyles>> = {
    running: styles.running, completed: styles.success, failed: styles.failure, timeout: styles.failure, unknown: styles.waiting, interrupted: styles.waiting,
};
const PAGE = 20;

type Job = { key: string; at: string; running: boolean; needsUser: boolean } & ({ task: TaskRow; run?: undefined } | { run: AgentRun; task?: undefined });

/// 명령과 맡긴 대화를 한 줄로 세운다. 답변이 필요한 일, 진행 중인 일, 끝난 일 순서이며 각각 최근 것이 먼저다.
export function listJobs(tasks: readonly TaskRow[], runs: readonly AgentRun[]): { now: Job[]; done: Job[] } {
    const jobs: Job[] = [
        ...tasks.map((task) => ({ key: task.id, task, at: task.ended_at ?? task.started_at, running: task.status === "running", needsUser: false })),
        ...runs.map((run) => ({ key: run.id, run, at: run.created_at, running: run.status === "running", needsUser: runLabel(run).needsUser })),
    ].sort((a, b) => Number(b.needsUser) - Number(a.needsUser) || b.at.localeCompare(a.at));
    return { now: jobs.filter((job) => job.running), done: jobs.filter((job) => !job.running) };
}

/// 이 대화에서 돌고 있거나 끝난 일: 백그라운드 명령과 하위 에이전트. 결과는 대화에도 note로 남는다.
export function TasksPanel({ sessionId, projectId, open }: { sessionId: string; projectId: string; open: Opener }) {
    const tasks = useQuery<{ tasks: TaskRow[] }>(`tasks:${sessionId}`, () => api.get(`/sessions/${sessionId}/tasks`));
    const agents = useAgentRuns(sessionId);
    const [err, setErr] = useState<string | null>(null);
    const [count, setCount] = useState(PAGE);
    const { now, done } = listJobs(tasks.data?.tasks ?? [], agents.data?.runs ?? []);
    const parent = agents.data?.parent;
    const act = async (path: string, reload: () => void) => {
        setErr(null);
        try {
            await api.post(path);
        } catch (e) {
            setErr(e instanceof ApiError ? e.message : "응답을 받지 못했습니다. 상태를 다시 확인하세요.");
        }
        reload();
    };
    const openSession = (id: string, title: string) => open({ kind: "session", project_id: projectId, resource_id: id, title });
    const row = (job: Job) => job.task
        ? <TaskJob key={job.key} task={job.task} onCancel={() => act(`/tasks/${job.task.id}/cancel`, tasks.reload)} />
        : <AgentJob key={job.key} run={job.run} onOpen={() => openSession(job.run.child_session_id, job.run.agent_id)}
            onCancel={() => act(`/agent-runs/${job.run.id}/cancel`, agents.reload)} />;
    const failed = tasks.error || agents.error;
    const loading = !failed && (!tasks.data || !agents.data);
    return <Stack gap={0} data-testid="tasks-panel">
        {parent && <Stack direction="horizontal" align="center" gap={2} xstyle={styles.group}>
            <Text type="inherit" color="inherit" maxLines={1} xstyle={[styles.text, styles.name]}>부모 대화가 맡긴 일이에요</Text>
            <Button type="button" variant="secondary" density="compact" xstyle={styles.action} onClick={() => openSession(parent.parent_session_id, "부모 대화")}>부모 대화 열기</Button>
        </Stack>}
        {err && <Text as="p" display="block" color="error" role="alert">{err}</Text>}
        {failed ? <Text type="supporting" color="error" role="alert">작업 목록을 불러오지 못했습니다.</Text>
            : loading ? <Text type="supporting" color="secondary" role="status">불러오는 중…</Text>
            : !now.length && !done.length && <Text type="supporting" color="secondary" role="status">뒤에서 돌고 있는 일이 없어요.</Text>}
        {now.length > 0 && <Heading level={2} color="inherit" xstyle={styles.section}>지금</Heading>}
        {now.map(row)}
        {done.length > 0 && <Heading level={2} color="inherit" xstyle={styles.section}>끝난 일</Heading>}
        {done.slice(0, count).map(row)}
        {done.length > count && <Button type="button" appearance="choice" xstyle={styles.detailAction} onClick={() => setCount(count + PAGE)}>{done.length - count}개 더 보기</Button>}
    </Stack>;
}

function TaskJob({ task: t, onCancel }: { task: TaskRow; onCancel: () => Promise<void> }) {
    // 돌고 있는 일의 출력은 열지 않아도 보인다.
    const [chosen, setChosen] = useState<boolean | null>(null);
    const running = t.status === "running";
    const shown = chosen ?? running;
    const command = t.command.split("\n").find((line) => line.trim())?.trim() ?? t.command;
    return <Stack gap={1} xstyle={styles.group} data-testid="task-row" data-status={t.status}>
        <Stack direction="horizontal" align="center" gap={2}>
            <Button type="button" appearance="navigation" xstyle={styles.head} aria-expanded={shown} onClick={() => setChosen(!shown)}>
                <Stack as="span" gap={0} xstyle={styles.text}>
                    <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.name}>{t.script?.name ?? command}</Text>
                    <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.meta}>
                        <Text type="inherit" color="inherit" xstyle={TONE[t.status]}>{LABEL[t.status]}{t.status === "failed" && t.exit_code !== null ? ` (코드 ${t.exit_code})` : ""}</Text>
                        {t.ended_at && ` · ${formatDuration(Date.parse(t.ended_at) - Date.parse(t.started_at))}`} · <When at={t.ended_at ?? t.started_at} part="minute" titlePart="datetime" />{running && " 시작"}
                    </Text>
                </Stack>
            </Button>
            {running && <PendingServerActionButton type="button" variant="secondary" density="compact" xstyle={styles.action} pendingLabel="취소 중…" action={onCancel}>취소</PendingServerActionButton>}
        </Stack>
        {t.status === "unknown" && <HintText type="supporting" color="warning" hint={t.reason}>프로세스가 남아 있을 수 있습니다</HintText>}
        {shown && <>
            {(t.script || t.command.trim() !== command) && <code {...stylex.props(styles.command)}>{t.command}</code>}
            <TaskOutput id={t.id} live={running} />
            {t.cwd !== "." && <Text type="supporting" color="secondary" maxLines={1} data-testid="task-cwd">실행 위치: {t.cwd}</Text>}
        </>}
    </Stack>;
}

function AgentJob({ run, onOpen, onCancel }: { run: AgentRun; onOpen: () => void; onCancel: () => Promise<void> }) {
    const { text, needsUser } = runLabel(run);
    return <Stack direction="horizontal" align="center" gap={2} xstyle={styles.group} data-testid="agent-run" data-status={run.status} data-turn-status={run.turn_status ?? ""}>
        <Button type="button" appearance="navigation" xstyle={styles.head} aria-label={`${run.agent_id} 대화 열기`} onClick={onOpen}>
            <Stack as="span" gap={0} xstyle={styles.text}>
                <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.name}>{run.agent_id}</Text>
                <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.meta}>
                    <Text type="inherit" color="inherit" xstyle={needsUser ? styles.waiting : TONE[run.status]}>{text}</Text> · 하위 에이전트 · <When at={run.created_at} part="minute" titlePart="datetime" />
                </Text>
            </Stack>
        </Button>
        {run.status === "running" && <PendingServerActionButton type="button" variant="secondary" density="compact" xstyle={styles.action} pendingLabel="취소 중…" action={onCancel}>취소</PendingServerActionButton>}
        {needsUser && <Button type="button" density="compact" xstyle={styles.action} onClick={onOpen}>답변하기</Button>}
    </Stack>;
}

type Chunk = { data: string; next_offset: number; eof: boolean; stored_bytes: number; dropped_bytes: number };
type OutputView = { text: string; next: number; info: Chunk };

/// 최근 본 작업 출력. 로그는 offset 뒤에만 덧붙으므로, 다시 열면 보관한 출력을 바로 보여 주고 끝 offset부터 이어 읽는다.
const taskOutputs = createContentCache<OutputView>({ maxBytes: 4 * 1024 * 1024, maxEntries: 30, size: (v) => textBytes(v.text) });

type Stream = "stdout" | "stderr";
const LIVE_INTERVAL = 3000;

function TaskOutput({ id, live }: { id: string; live: boolean }) {
    const [stream, setStream] = useState<Stream>("stdout");
    // 직접 고르기 전에는 내용이 있는 쪽을 보인다. 빌드 도구는 진행 상황을 stderr에만 쓰기도 한다.
    const picked = useRef(false);
    const box = useRef<HTMLDivElement>(null);
    const follow = useRef(true);
    const paneVisible = usePaneVisible(), pageVisible = usePageVisible();
    const watching = live && paneVisible && pageVisible;
    const [view, setView] = useState<OutputView | null>(() => taskOutputs.get(`${id}\n${"stdout"}`) ?? null);
    const [error, setError] = useState<string | null>(null);
    const request = useRef(0);
    const shown = useRef(view);
    shown.current = view;
    // reload: 처음부터 다시 읽기, more: 다음 조각 이어 읽기, resume: 보관한 출력을 먼저 보여 주고 서버에서 이어서 확인.
    const load = async (s: Stream, mode: "reload" | "more" | "resume") => {
        const current = ++request.current;
        const owner = authGeneration();
        const key = `${id}\n${s}`;
        setError(null);
        const base = mode === "reload" ? null : mode === "resume" ? taskOutputs.get(key) ?? null : shown.current;
        shown.current = base;
        setView(base);
        // 끝까지 읽어 둔 출력은 새로 덧붙은 부분을 읽고, 중간까지 본 출력은 범위를 늘리지 않고 로그 상태만 다시 확인한다.
        const limit = mode === "resume" && base && base.next < base.info.stored_bytes ? 0 : 65536;
        try {
            const c = await api.get<Chunk>(`/tasks/${id}/output?stream=${s}&offset=${base?.next ?? 0}&limit=${limit}`);
            if (current !== request.current) return;
            const next = { text: (base?.text ?? "") + c.data, next: c.next_offset, info: c };
            shown.current = next;
            setView(next);
            taskOutputs.set(key, next, owner);
        } catch (e) {
            if (current !== request.current) return;
            const state = e instanceof ApiError ? (e.details as { state?: string } | undefined)?.state : undefined;
            // 보관한 출력을 다시 확인하지 못하면 이전 출력을 최신처럼 남기지 않는다.
            if (mode === "resume" && base) { setView(null); shown.current = null; }
            if (mode !== "more" || state) taskOutputs.delete(key);
            setError(state === "expired" ? "보존 기간이 지나 로그가 삭제됐습니다."
                : state === "missing" ? "로그 원문이 없습니다."
                : e instanceof ApiError ? e.message : "작업 출력을 불러오지 못했습니다.");
        }
    };
    useEffect(() => {
        void (async () => {
            await load("stdout", "resume");
            if (!picked.current && shown.current && !shown.current.text) { setStream("stderr"); await load("stderr", "resume"); }
        })();
        return () => { request.current++; };
        // 끝난 순간에도 마지막 출력을 이어 읽는다.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id, live]);
    useEffect(() => {
        if (!watching) return;
        const timer = setInterval(() => {
            if (picked.current || shown.current?.text) return void load(stream, "more");
            const other = stream === "stdout" ? "stderr" : "stdout";
            setStream(other);
            void load(other, "resume");
        }, LIVE_INTERVAL);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [watching, stream]);
    const text = view?.text ?? "";
    const info = view?.info ?? null;
    // 끝을 보고 있을 때만 새 출력을 따라간다.
    useLayoutEffect(() => { if (live && follow.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [live, text]);
    return <Stack gap={1}>
        <Stack direction="horizontal" align="center" gap={1}>
            {(["stdout", "stderr"] as const).map((s) => <Button type="button" key={s} appearance="choice" aria-pressed={stream === s}
                onClick={() => { picked.current = true; setStream(s); void load(s, "resume"); }}>{s}</Button>)}
        </Stack>
        {error && <Stack direction="horizontal" align="center" gap={2}>
            <Text type="inherit" color="error" role="alert">{error}</Text>
            <Button type="button" variant="secondary" density="compact" onClick={() => void load(stream, "reload")}>다시 불러오기</Button>
        </Stack>}
        {!(error && !text) && <Stack gap={0} ref={box} xstyle={styles.output} onScroll={(event) => {
            const node = event.currentTarget;
            follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
        }}><CodeBlock data-testid="task-output" code={text || (view ? "(출력 없음)" : "불러오는 중…")} /></Stack>}
        {!live && info && !info.eof && <Button type="button" variant="secondary" density="compact" onClick={() => void load(stream, "more")}>더 보기</Button>}
        {info && info.dropped_bytes > 0 && <Text as="p" display="block" type="supporting" color="secondary">출력이 커서 앞부분 {info.stored_bytes}바이트만 보관했습니다({info.dropped_bytes}바이트 생략).</Text>}
    </Stack>;
}
