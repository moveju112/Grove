import { useEffect, useRef, useState } from "react";
import { ApiError, api, authGeneration, newKey } from "../api/client";
import type { FileChange, FileChangeGroup, FileChangePage } from "../api/generated";
import { Button } from "../design/Button";
import { CodeBlock } from "../design/CodeBlock";
import { createContentCache, textBytes } from "../state/contentCache";
import { useQuery } from "../state/store";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { HelpTip, SentenceText } from "./HelpTip";
import { Icon } from "./icons";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { toolPanelStyles as styles } from "./tool-panel.stylex";
import { When } from "./When";
import type { Opener } from "./Workspace";

const TAG: Record<string, string> = { created: "새 파일", deleted: "삭제" };
const CLI_SNAPSHOT = "턴 실행 중 작업 폴더가 바뀐 내용입니다. 다른 프로그램의 수정도 포함될 수 있습니다. 변경 내용을 확인했나요?";
const UNAVAILABLE: Record<string, string> = { binary: "텍스트가 아닌 파일이에요." };
const unavailable = (reason?: string) => UNAVAILABLE[reason ?? ""] ?? "내용을 보관하지 않은 파일이에요.";

type Attempt = { op: "undo" | "redo"; ids: string[]; key: string };
type Diff = { diff: string | null; unavailable?: string };
type Review = { files: { path: string; diff?: string; unavailable?: string; current_sha: string | null; unchanged: boolean }[] };

/// 최근 연 파일 변경 patch(변경 ID별).
const changeDiffs = createContentCache<Diff>({ maxBytes: 2 * 1024 * 1024, maxEntries: 100, size: (value) => textBytes(value.diff ?? "") });

/// 요청 줄의 제목. 사용자가 쓴 글의 첫 줄이며, 글이 없는 요청은 무엇이었는지로 부른다.
export function requestTitle(turn: string | null, group?: Pick<FileChangeGroup, "prompt" | "requested_at">): string {
    if (turn === null) return "직접 실행한 도구";
    const line = group?.prompt?.split("\n").map((text) => text.trim()).find(Boolean);
    if (line) return line;
    return group?.prompt === undefined && group?.requested_at ? "이어서 진행한 요청" : "글 없이 보낸 요청";
}

/// 이 대화가 바꾼 파일(GIT-011~014). 대화 되감기(rewind)와는 별개로, 파일만 되돌리거나 다시 적용한다.
/// 되돌리기는 파일이 기록 뒤 바뀌지 않았을 때만 하고, 충돌이면 아무 파일도 바꾸지 않는다.
export function ChangesPanel({ sessionId, projectId, open, disabled }: { sessionId: string; projectId: string; open: Opener; disabled: boolean }) {
    const [all, setAll] = useState(false);
    const [cursors, setCursors] = useState<(number | null)[]>([null]);
    const cursor = cursors.at(-1);
    const scope = `changes:${sessionId}`;
    const q = useQuery<FileChangePage>(`${scope}:page:${cursor ?? "latest"}`,
        () => api.getContract("FileChangePage", `/sessions/${sessionId}/file-changes/page?limit=50${cursor ? `&before_seq=${cursor}` : ""}`, { requires: ["paged_reads_v1"] }),
        { keepPreviousData: true, scope });
    const [err, setErr] = useState<string | null>(null);
    // 펼침은 직접 바꾼 요청만 기억한다. 나머지는 가장 최근 요청만 펼친다.
    const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(() => new Map());
    const [attempt, setAttempt] = useState<Attempt | null>(null);
    const [busy, setBusy] = useState(false);
    const active = useRef(false);
    const locked = disabled || busy || attempt !== null;
    const list = q.data?.items ?? [];
    if (list.length === 0 && cursors.length === 1) return <Stack data-testid="changes-panel" gap={0}>
        <Text type="supporting" color={q.error ? "error" : "secondary"} role={q.error ? "alert" : "status"}>
            {q.loading ? "불러오는 중…" : q.error ? "바꾼 파일을 읽지 못했습니다." : "아직 바꾼 파일이 없어요."}
        </Text>
    </Stack>;
    // 사용자가 직접 만든 도구 요청은 turn_id가 없다. 마지막 변경이 최근인 요청부터 보인다.
    const byTurn = new Map<string | null, FileChange[]>();
    for (const change of list) byTurn.set(change.turn_id, [...byTurn.get(change.turn_id) ?? [], change]);
    const groups = [...byTurn].sort(([, a], [, b]) => b.at(-1)!.seq - a.at(-1)!.seq);
    const totals = new Map(q.data?.groups.map((group) => [group.turn_id, group]));
    const act = async (request: Attempt | { op: "undo" | "redo"; turn: string | null; through: number }) => {
        if (active.current || disabled) return;
        active.current = true;
        setBusy(true);
        setErr(null);
        try {
            const a: Attempt = "ids" in request ? request : {
                op: request.op, key: newKey(),
                ids: await api.get<string[]>(`/sessions/${sessionId}/file-changes/ids?through_seq=${request.through}&undone=${request.op === "redo"}${request.turn === null ? "" : `&turn_id=${encodeURIComponent(request.turn)}`}`, { requires: ["paged_reads_v1"] }),
            };
            if (a.ids.length === 0) return;
            setAttempt(a);
            await api.post(`/sessions/${sessionId}/file-changes/${a.op}`, { change_ids: a.ids }, { key: a.key });
            setAttempt(null);
        } catch (e) {
            if (e instanceof ApiError && e.code === "conflict") {
                const files = ((e.details as { files?: { path: string }[] })?.files ?? []).map((f) => f.path).join(", ");
                setErr(`${e.message}${files ? ` (${files})` : ""}`);
            } else setErr(e instanceof ApiError ? e.message : "응답을 받지 못했습니다. 같은 요청의 결과를 다시 확인하세요.");
            if (e instanceof ApiError && e.status < 500 && e.code !== "result_unknown" && !e.retryable) setAttempt(null);
        } finally {
            active.current = false;
            setBusy(false);
            q.reload();
        }
    };
    const openFile = (path: string) => open({ kind: "file", project_id: projectId, resource_id: path, filePath: path, title: path });
    return <Stack data-testid="changes-panel" gap={1}>
        <Stack direction="horizontal" align="center" justify="between" gap={2}>
            <Stack direction="horizontal" gap={0.5} xstyle={styles.segments} role="group" aria-label="변경 보기">
                <Button type="button" appearance="choice" xstyle={styles.segment} aria-pressed={!all} onClick={() => setAll(false)}>요청별</Button>
                <Button type="button" appearance="choice" xstyle={styles.segment} aria-pressed={all} onClick={() => setAll(true)}>전체 비교</Button>
            </Stack>
            <HelpTip label="파일 변경 도움말"><SentenceText text="대화 되감기와 별개로 파일만 되돌립니다. 기록 뒤 파일이 바뀌었으면 되돌리지 않고 알려 줍니다. 무시된 파일과 너무 큰 파일은 기록하지 않습니다. 전체 비교는 이 대화가 처음 건드리기 전과 지금 파일을 비교합니다." /></HelpTip>
        </Stack>
        {err && <Text as="p" display="block" color="error" role="alert">{err}</Text>}
        {q.error instanceof Error && <Text type="supporting" color="error" role="alert">{q.error.message}</Text>}
        {attempt && !busy && <Stack direction="horizontal" align="center" wrap="wrap" gap={1.5}>
            <ServerActionButton variant="secondary" density="compact" disabled={disabled} onClick={() => void act(attempt)}>같은 요청 결과 확인</ServerActionButton>
            <Button type="button" variant="secondary" density="compact" onClick={() => { setAttempt(null); setErr(null); }}>파일 확인 후 닫기</Button>
        </Stack>}
        {all ? <ReviewList sessionId={sessionId} openFile={openFile} /> : groups.map(([turn, items], index) => {
            const key = turn ?? "manual";
            const total = totals.get(turn);
            const expanded = toggled.get(key) ?? index === 0;
            const undone = !total?.applied && !!total?.undone;
            const cliSnapshot = total?.has_cli_snapshot || items.some((item) => !item.call_id);
            const run = (op: "undo" | "redo") => {
                if (cliSnapshot && !confirm(CLI_SNAPSHOT)) return;
                void act({ op, turn, through: q.data!.through_seq });
            };
            const at = total?.requested_at ?? items[0]!.created_at;
            return <Stack gap={0.5} xstyle={styles.group} key={key} data-testid="change-group" data-state={undone ? "undone" : "applied"}>
                <Stack direction="horizontal" align="center" gap={2}>
                    <Button type="button" appearance="navigation" xstyle={styles.head} aria-expanded={expanded}
                        onClick={() => setToggled((current) => new Map(current).set(key, !expanded))}>
                        <Stack as="span" gap={0} xstyle={styles.chevron}><Icon name={expanded ? "chevronDown" : "chevronRight"} size={12} /></Stack>
                        <Stack as="span" gap={0} xstyle={styles.text}>
                            <Text type="inherit" color="inherit" maxLines={1} xstyle={[styles.name, undone && styles.undone]}>{requestTitle(turn, total)}</Text>
                            <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.meta}>
                                <When at={at} part="minute" titlePart="datetime" /> · {undone ? "되돌림" : `파일 ${total?.files ?? new Set(items.map((item) => item.path)).size}개`}
                            </Text>
                        </Stack>
                    </Button>
                    {(expanded || undone) && (!!total?.applied || !!total?.undone) && <ServerActionButton type="button" variant="secondary" density="compact" xstyle={styles.action}
                        aria-label={undone ? "이 요청 다시 적용" : "이 요청 되돌리기"} disabled={locked} onClick={() => run(undone ? "redo" : "undo")}>
                        {undone ? "다시 적용" : "되돌리기"}
                    </ServerActionButton>}
                </Stack>
                {expanded && <Stack gap={0} role="list">{items.map((change) => <ChangeRow key={change.id} change={change} locked={locked} openFile={openFile}
                    onAct={() => {
                        if (!change.call_id && !confirm(CLI_SNAPSHOT)) return;
                        void act({ op: change.undone_at ? "redo" : "undo", ids: [change.id], key: newKey() });
                    }} />)}</Stack>}
            </Stack>;
        })}
        {!all && (!!q.data?.next_before_seq || cursors.length > 1) && <Stack direction="horizontal" align="center" justify="end" gap={2}>
            <Button type="button" variant="secondary" density="compact" xstyle={styles.action} disabled={cursors.length === 1 || q.loading}
                onClick={() => setCursors((c) => c.slice(0, -1))}>더 최근</Button>
            <Button type="button" variant="secondary" density="compact" xstyle={styles.action} disabled={!q.data?.next_before_seq || q.loading}
                onClick={() => setCursors((c) => [...c, q.data!.next_before_seq!])}>더 이전</Button>
        </Stack>}
    </Stack>;
}

/// 파일 한 줄. 이름을 먼저, 폴더는 흐리게 두고 누르면 그 자리에서 내용을 편다.
function FileRow({ path, tag, expanded, onToggle }: { path: string; tag?: string; expanded: boolean; onToggle: () => void }) {
    const cut = path.lastIndexOf("/");
    return <Button type="button" appearance="navigation" xstyle={styles.file} aria-expanded={expanded} aria-label={`${path}${tag ? ` ${tag}` : ""}`} title={path} onClick={onToggle}>
        <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.fileName}>{path.slice(cut + 1)}</Text>
        <Text type="inherit" color="inherit" maxLines={1} xstyle={styles.fileDir}>{cut > 0 ? path.slice(0, cut) : ""}</Text>
        {tag && <Text type="inherit" color="inherit" xstyle={styles.fileTag}>{tag}</Text>}
    </Button>;
}

const DiffBody = ({ value }: { value: Diff }) => value.diff
    ? <CodeBlock data-testid="change-diff" code={value.diff} language="plaintext" isDiff isWrapped={false} />
    : <Text as="p" display="block" type="supporting" color="secondary" xstyle={styles.note}>{value.diff === "" ? "내용은 같아요." : unavailable(value.unavailable)}</Text>;

function ChangeRow({ change, locked, openFile, onAct }: { change: FileChange; locked: boolean; openFile: (path: string) => void; onAct: () => void }) {
    const [expanded, setExpanded] = useState(false);
    const [value, setValue] = useState<Diff | null>(null);
    const [failed, setFailed] = useState(false);
    const request = useRef(0);
    const toggle = async () => {
        const current = ++request.current;
        setExpanded(!expanded);
        if (expanded) return;
        // 최근 연 patch는 바로 보여 주고, 같은 시점에 서버에서 다시 받아 교체한다.
        setValue(changeDiffs.get(change.id) ?? null);
        setFailed(false);
        const owner = authGeneration();
        try {
            const next = await api.get<Diff>(`/file-changes/${change.id}/diff`);
            changeDiffs.set(change.id, next, owner);
            if (current === request.current) setValue(next);
        } catch {
            // 다시 확인하지 못한 patch는 보관본을 최신처럼 남기지 않는다.
            changeDiffs.delete(change.id);
            if (current === request.current) { setValue(null); setFailed(true); }
        }
    };
    const undone = !!change.undone_at;
    return <Stack gap={0} role="listitem" data-testid="change-row" data-state={undone ? "undone" : "applied"}>
        <FileRow path={change.path} tag={[TAG[change.op], undone && "되돌림"].filter(Boolean).join(" · ") || undefined} expanded={expanded} onToggle={() => void toggle()} />
        {expanded && <Stack gap={0} xstyle={styles.detail}>
            {value ? <DiffBody value={value} /> : <Text as="p" display="block" type="supporting" color={failed ? "error" : "secondary"} role={failed ? "alert" : "status"} xstyle={styles.note}>
                {failed ? "변경 내용을 불러오지 못했습니다." : "불러오는 중…"}</Text>}
            {!change.stored && <Text as="p" display="block" type="supporting" color="secondary" xstyle={styles.note}>파일이 커서 되돌릴 수 없어요.</Text>}
            <Stack direction="horizontal" gap={0}>
                {/* 기록한 시점이 아니라 지금 파일을 연다. */}
                {(change.op === "deleted") === undone && <Button type="button" appearance="choice" xstyle={styles.detailAction} onClick={() => openFile(change.path)}><Icon name="file" size={16} />파일 열기</Button>}
                {change.stored && <ServerActionButton type="button" appearance="choice" xstyle={styles.detailAction} disabled={locked} onClick={onAct}>
                    <Icon name="restore" size={16} />{undone ? "이 파일만 다시 적용" : "이 파일만 되돌리기"}
                </ServerActionButton>}
            </Stack>
        </Stack>}
    </Stack>;
}

/// 이 대화가 처음 건드리기 전과 지금 파일을 비교한다.
function ReviewList({ sessionId, openFile }: { sessionId: string; openFile: (path: string) => void }) {
    const q = useQuery<Review>(`changes:${sessionId}:review`, () => api.get(`/sessions/${sessionId}/review`));
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    // 파일은 대화 밖에서도 바뀌므로 펼칠 때마다 다시 비교한다.
    useEffect(() => { if (q.data) q.reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    if (q.error) return <Stack direction="horizontal" align="center" gap={2}>
        <Text type="supporting" color="error" role="alert">{q.error instanceof ApiError ? q.error.message : "전체 비교를 불러오지 못했습니다."}</Text>
        <Button type="button" variant="secondary" density="compact" xstyle={styles.action} onClick={q.reload}>다시 비교</Button>
    </Stack>;
    if (!q.data) return <Text type="supporting" color="secondary" role="status">비교하는 중…</Text>;
    if (!q.data.files.length) return <Text type="supporting" color="secondary" role="status">적용된 변경이 없어요.</Text>;
    return <Stack gap={0} role="list" data-testid="review">{q.data.files.map((file) => {
        const shown = expanded.has(file.path);
        return <Stack gap={0} role="listitem" key={file.path} data-testid="review-row">
            <FileRow path={file.path} tag={file.unchanged ? "처음과 같음" : undefined} expanded={shown} onToggle={() => setExpanded((current) => {
                const next = new Set(current);
                if (!next.delete(file.path)) next.add(file.path);
                return next;
            })} />
            {shown && <Stack gap={0} xstyle={styles.detail}>
                <DiffBody value={{ diff: file.unchanged ? "" : file.diff ?? null, unavailable: file.unavailable }} />
                {file.current_sha && <Stack direction="horizontal" gap={0}>
                    <Button type="button" appearance="choice" xstyle={styles.detailAction} onClick={() => openFile(file.path)}><Icon name="file" size={16} />파일 열기</Button>
                </Stack>}
            </Stack>}
        </Stack>;
    })}</Stack>;
}
