import { HintText } from "../design/HintText";
import * as stylex from "@stylexjs/stylex";
import { PanelCounts, PanelHeading } from "./PanelOverview";
import { progressStyles as styles } from "./panel-progress.stylex";
import { When } from "./When";
import { CodeBlock } from "../design/CodeBlock";
import { Stack as GroveStack } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Button as GroveButton } from "../design/Button";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, authGeneration, newKey } from "../api/client";
import { Panel } from "./ui/Controls";
import { useQuery } from "../state/store";
import { createContentCache, textBytes } from "../state/contentCache";
import { PendingServerActionButton, ServerActionButton } from "./pwa/ServerActionButton";
import { TextInput } from "../design/Fields";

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

/// 세션의 백그라운드 작업: 시작·취소·출력 보기. 결과는 대화에도 note로 남는다.
export function TasksPanel({ sessionId, disabled }: { sessionId: string; disabled: boolean }) {
    const tasks = useQuery<{ tasks: TaskRow[] }>(`tasks:${sessionId}`, () => api.get(`/sessions/${sessionId}/tasks`));
    const [cmd, setCmd] = useState("");
    const [err, setErr] = useState<string | null>(null);
    const [view, setView] = useState<string | null>(null);
    const [attempt, setAttempt] = useState<{ command: string; key: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const starting = useRef(false);
    const list = tasks.data?.tasks ?? [];
    const count = (status: TaskRow["status"]) => list.filter((t) => t.status === status).length;
    const start = async () => {
        if (starting.current || disabled || !cmd.trim()) return;
        starting.current = true;
        setBusy(true);
        setErr(null);
        const a = attempt ?? { command: cmd, key: newKey() };
        setAttempt(a);
        try {
            await api.post(`/sessions/${sessionId}/tasks`, { command: a.command }, { key: a.key });
            setAttempt(null);
            setCmd("");
        } catch (e) {
            setErr(e instanceof ApiError ? e.message : "응답을 받지 못했습니다. 같은 요청의 결과를 다시 확인하세요.");
            // 응답 유실·서버 오류·영속 결과 불명은 새 키로 실행하지 않는다.
            if (e instanceof ApiError && e.status < 500 && e.code !== "result_unknown" && !e.retryable) setAttempt(null);
        } finally {
            starting.current = false;
            setBusy(false);
            tasks.reload();
        }
    };
    const act = async (f: () => Promise<unknown>) => {
        setErr(null);
        try {
            await f();
        } catch (e) {
            setErr(e instanceof ApiError ? e.message : "작업 요청 실패");
        }
        tasks.reload();
    };
    return (
        <Panel data-testid="tasks-panel" title={<PanelHeading title="백그라운드 작업" count={list.length} />}>
            {list.length > 0 && <PanelCounts testId="task-counts" metrics={[
                { label: LABEL.running, count: count("running"), tone: "running" },
                { label: LABEL.completed, count: count("completed"), tone: "success" },
                { label: LABEL.failed, count: count("failed"), tone: "failure" },
                { label: "시간 초과", count: count("timeout"), tone: "failure" },
                { label: LABEL.unknown, count: count("unknown"), tone: "warning" },
                { label: LABEL.cancelled, count: count("cancelled") },
            ]} />}
            <GroveStack as="form"
                gap={1.5} direction="horizontal" align="center"
                onSubmit={(e) => {
                    e.preventDefault();
                    void start();
                }}
            >
                <TextInput label="백그라운드 명령" isLabelHidden placeholder="명령을 입력하세요" value={cmd} isDisabled={disabled || busy || attempt !== null} onChange={setCmd} />
                <ServerActionButton type="submit" disabled={disabled || busy || attempt !== null || !cmd.trim()}>실행</ServerActionButton>
            </GroveStack>
            {err && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{err}</GroveText>}
            {attempt && !busy && <GroveStack direction="horizontal" align="center" gap={1.5} wrap="wrap">
                <ServerActionButton variant="secondary" density="compact" disabled={disabled} onClick={() => void start()}>같은 요청 결과 확인</ServerActionButton>
                <GroveButton variant="secondary" density="compact" onClick={() => { setAttempt(null); setCmd(""); setErr(null); }}>다른 명령 입력</GroveButton>
                <GroveText type="supporting" color="secondary">기존 작업 상태는 아래 목록에서 확인하세요.</GroveText>
            </GroveStack>}
            {!tasks.data && <GroveText type="supporting" role="status" color={tasks.error ? "error" : "secondary"}>
                {tasks.error ? "작업 목록을 불러오지 못했습니다." : "작업 불러오는 중…"}
            </GroveText>}
            {list.length > 20 && <GroveText type="supporting" color="secondary">최근 20개 작업</GroveText>}
            {list.slice(0, 20).map((t) => (
                <GroveStack key={t.id} gap={3} xstyle={styles.card} data-testid="task-row" data-status={t.status}>
                    <GroveStack direction="horizontal" justify="between" align="center" gap={1} wrap="wrap">
                        <strong {...stylex.props(t.status === "running" && styles.running, t.status === "completed" && styles.success,
                            (t.status === "failed" || t.status === "timeout") && styles.failure, t.status === "unknown" && styles.warning)}>
                            {LABEL[t.status]}{t.exit_code !== null && t.status !== "completed" ? ` (코드 ${t.exit_code})` : ""}
                        </strong>
                        <GroveText type="supporting" color="secondary">시작 <When at={t.started_at} absolute /></GroveText>
                    </GroveStack>
                    <GroveStack gap={1}>
                        {t.script && <strong>script · {t.script.name} · r{t.script.revision}</strong>}
                        <code {...stylex.props(styles.command)}>{t.command}</code>
                        <GroveText type="supporting" color="secondary" data-testid="task-cwd">실행 위치: <code>{t.cwd}</code></GroveText>
                        {t.status === "unknown" && <HintText type="supporting" color="warning" hint={t.reason}>프로세스가 남아 있을 수 있습니다</HintText>}
                    </GroveStack>
                    <GroveStack direction="horizontal" gap={2}>
                        <GroveButton variant="secondary" xstyle={[styles.metric, styles.action]} aria-expanded={view === t.id}
                            onClick={() => setView(view === t.id ? null : t.id)}>출력</GroveButton>
                        {t.status === "running" && <PendingServerActionButton variant="secondary" xstyle={[styles.metric, styles.action]}
                            pendingLabel="취소 요청 중…" action={() => act(() => api.post(`/tasks/${t.id}/cancel`))}>취소</PendingServerActionButton>}
                    </GroveStack>
                    {view === t.id && <TaskOutput id={t.id} />}
                </GroveStack>
            ))}
        </Panel>
    );
}

type Chunk = { data: string; next_offset: number; eof: boolean; stored_bytes: number; dropped_bytes: number };
type OutputView = { text: string; next: number; info: Chunk };

/// 최근 본 작업 출력. 로그는 offset 뒤에만 덧붙으므로, 다시 열면 보관한 출력을 바로 보여 주고 끝 offset부터 이어 읽는다.
const taskOutputs = createContentCache<OutputView>({ maxBytes: 4 * 1024 * 1024, maxEntries: 30, size: (v) => textBytes(v.text) });

function TaskOutput({ id }: { id: string }) {
    const [stream, setStream] = useState<"stdout" | "stderr">("stdout");
    const [view, setView] = useState<OutputView | null>(() => taskOutputs.get(`${id}\n${"stdout"}`) ?? null);
    const [error, setError] = useState<string | null>(null);
    const request = useRef(0);
    const shown = useRef(view);
    shown.current = view;
    // reload: 처음부터 다시 읽기, more: 다음 조각 이어 읽기, resume: 보관한 출력을 먼저 보여 주고 서버에서 이어서 확인.
    const load = async (s: "stdout" | "stderr", mode: "reload" | "more" | "resume") => {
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
        void load("stdout", "resume");
        return () => { request.current++; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);
    const text = view?.text ?? "";
    const info = view?.info ?? null;
    return (
        <GroveStack gap={0}>
            <GroveStack direction="horizontal" align="center" gap={1.5} wrap="wrap">
                {(["stdout", "stderr"] as const).map((s) => (
                    <GroveButton key={s} appearance="choice" aria-pressed={stream === s} onClick={() => { setStream(s); void load(s, "resume"); }}>{s}</GroveButton>
                ))}
                <GroveButton variant="secondary" density="compact" onClick={() => void load(stream, "reload")}>새로고침</GroveButton>
            </GroveStack>
            {error && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{error}</GroveText>}
            <CodeBlock data-testid="task-output" code={text || (error ? "" : "(출력 없음)")} />
            {info && !info.eof && <GroveButton variant="secondary" density="compact" onClick={() => void load(stream, "more")}>더 보기</GroveButton>}
            {info && info.dropped_bytes > 0 && <GroveText as="p" display="block" type="supporting" color="secondary">출력이 커서 앞부분 {info.stored_bytes}바이트만 보관했습니다({info.dropped_bytes}바이트 생략).</GroveText>}
        </GroveStack>
    );
}
