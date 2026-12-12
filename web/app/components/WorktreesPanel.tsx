import * as stylex from "@stylexjs/stylex";
import { BranchRow, PanelHeading } from "./PanelOverview";
import { progressStyles as styles } from "./panel-progress.stylex";
import { Icon } from "./icons";
import { List as GroveList, ListItem as GroveListItem } from "@astryxdesign/core/List";
import { Stack as GroveStack } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Button as GroveButton } from "../design/Button";
import { useRef, useState } from "react";
import { ApiError, api, newKey } from "../api/client";
import type { Worktree } from "../api/generated";
import { useCapability } from "../state/capabilities";
import { useQuery } from "../state/store";
import { WT, useProject, useWorkspaceChoices, useWorkspaceMode, type WorkspaceList as List } from "../state/workspaces";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { useServerBlockReason } from "./pwa/lifecycle";
import { Panel } from "./ui/Controls";
import { TextInput } from "../design/Fields";
import { Code } from "@astryxdesign/core/Code";
import { Notice } from "../design/Notice";
import { Select } from "../design/Select";
type Recovery = { kind: "recoverable"; branch: string; path: string } | { kind: "unavailable"; reason: string; message: string };
type Attempt = { label: string; target: string; key: string; run: (key: string) => Promise<unknown>; onSuccess?: () => void; onConflict?: (e: ApiError) => boolean };
type CreateOptions = { carry?: "leave" | "carry"; confirm_large?: boolean };
type Choice = ({ kind: "dirty"; changed: number } | { kind: "large"; files: number }) & { options: CreateOptions; name: string };

/// 워크스페이스 모드 전환. 단일 모드로 돌아갈 때 남은 워크스페이스는 서버가 확인해 거부한다.
function WorkspaceModeSwitch({ projectId }: { projectId: string }) {
    const project = useProject(projectId);
    const [err, setErr] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const p = project.data;
    if (!p) return null;
    const single = p.workspace_mode === "single";
    const change = async () => {
        setErr(null);
        setBusy(true);
        try {
            await api.patch(`/projects/${projectId}`, { expected_revision: p.revision, workspace_mode: single ? "project" : "single" });
        } catch (e) {
            if (e instanceof ApiError && e.code === "workspaces_in_use") {
                const d = e.details as { worktrees: number; sessions: number };
                setErr(`워크스페이스 ${d.worktrees}개와 워크스페이스에서 일하는 대화 ${d.sessions}개가 남아 있어 단일 모드로 바꿀 수 없습니다. 대화를 프로젝트 폴더로 옮기고 워크스페이스를 제거한 뒤 다시 시도하세요.`);
            } else {
                setErr(e instanceof ApiError ? e.message : "모드를 바꾸지 못했습니다");
            }
        } finally {
            setBusy(false);
            project.reload();
        }
    };
    return (
        <GroveStack gap={0} data-testid="workspace-mode" data-mode={p.workspace_mode}>
            <ServerActionButton variant="secondary" density="compact" disabled={busy} onClick={() => void change()}>
                {single ? "프로젝트 모드로 전환" : "단일 모드로 전환"}
            </ServerActionButton>
            {err && <GroveText as="p" display="block" type="supporting" color="error" role="alert">{err}</GroveText>}
        </GroveStack>
    );
}

/// 워크스페이스(Grove worktree, GIT-007~010). Grove가 만든 것만 merge·제거하고, 사용자가 만든 worktree는 표시만 한다.
/// 응답을 받지 못한 요청은 같은 키로 결과를 다시 확인한다(새 요청으로 반복하지 않는다).
/// 단일 모드에서는 모드 전환만 보이고 워크스페이스를 만들 수 없다.
export function WorktreesPanel({ projectId }: { projectId: string }) {
    const mode = useWorkspaceMode(projectId);
    if (useCapability("worktrees_v1") === false || !mode) return null;
    return <WorktreesPanelBody projectId={projectId} mode={mode} />;
}

function WorktreesPanelBody({ projectId, mode }: { projectId: string; mode: "single" | "project" }) {
    const q = useQuery<List>(`worktrees:${projectId}`, () => api.get(`/projects/${projectId}/worktrees`, { requires: WT }));
    const [name, setName] = useState("");
    const [err, setErr] = useState<string | null>(null);
    const [choice, setChoice] = useState<Choice | null>(null);
    const [attempt, setAttempt] = useState<Attempt | null>(null);
    const [busy, setBusy] = useState(false);
    const active = useRef(false);
    const pending = useRef<Attempt | null>(null);
    const data = q.data;

    const act = async (a: Attempt) => {
        if (active.current || (pending.current && pending.current !== a)) return;
        active.current = true;
        pending.current = a;
        setBusy(true);
        setErr(null);
        setAttempt(a);
        try {
            await a.run(a.key);
            pending.current = null;
            setAttempt(null);
            a.onSuccess?.();
            return true;
        } catch (e) {
            const unknown = !(e instanceof ApiError) || e.status >= 500 || e.status === 408 || e.code === "result_unknown"
                || (e.details as { result_unknown?: boolean } | undefined)?.result_unknown === true;
            if (!unknown) { pending.current = null; setAttempt(null); }
            if (e instanceof ApiError && a.onConflict?.(e)) return false;
            setErr(e instanceof ApiError ? e.message : `${a.label}: 응답을 받지 못했습니다. 같은 요청의 결과를 다시 확인할 수 있습니다.`);
            return false;
        } finally {
            active.current = false;
            setBusy(false);
            q.reload();
        }
    };

    const create = (opts: CreateOptions, targetName = name.trim()) => {
        const body = { name: targetName, ...opts };
        void act({
            label: "worktree 만들기", target: `${projectId} · grove/${body.name}`, key: newKey(),
            run: (key) => api.post(`/projects/${projectId}/worktrees`, body, { key, requires: WT }),
            onConflict: (e) => {
                if (e.code === "worktree_dirty_choice") {
                    setChoice({ kind: "dirty", changed: (e.details as { changed: number }).changed, options: opts, name: body.name });
                    return true;
                }
                if (e.code === "worktree_large_repo") {
                    setChoice({ kind: "large", files: (e.details as { files: number }).files, options: opts, name: body.name });
                    return true;
                }
                return false;
            },
            onSuccess: () => {
                setName((current) => current.trim() === body.name ? "" : current);
                setChoice(null);
            },
        });
    };

    if (data && !data.is_repo && !attempt) return <Panel data-testid="worktrees-panel" title="워크스페이스">
        <GroveText as="p" display="block" type="supporting" color="secondary">Git 저장소에서 사용할 수 있습니다.</GroveText>
    </Panel>;
    const rows = data?.worktrees ?? [];
    if (mode === "single") {
        return (
            <Panel data-testid="worktrees-panel" title="워크스페이스 · 단일 모드">
                <WorkspaceModeSwitch projectId={projectId} />
            </Panel>
        );
    }
    return (
        <Panel data-testid="worktrees-panel" title={<PanelHeading title="워크스페이스" count={rows.length} />}>
            <WorkspaceModeSwitch projectId={projectId} />
            {err && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{err}</GroveText>}
            {Boolean(q.error) && <GroveText as="p" display="block" type="inherit" color="error" role="alert">worktree 목록을 불러오지 못했습니다</GroveText>}
            {busy && <GroveText as="p" display="block" type="supporting" color="secondary" role="status">worktree 요청 처리·결과 확인 중…</GroveText>}
            {attempt && !busy && <Notice role="group" aria-label="worktree 결과 재확인">
                <GroveText as="p" display="block" type="inherit" color="inherit">{attempt.label} 결과 미확정 · <code>{attempt.target}</code> · 원래 키로만 확인하며 자동 재실행하지 않습니다.</GroveText>
                <ServerActionButton variant="secondary" density="compact" onClick={() => void act(attempt)}>같은 요청 결과 확인</ServerActionButton>
                <GroveButton variant="secondary" density="compact" onClick={() => {
                    if (!confirm("실제 폴더·브랜치·이력과 이전 작업의 결과를 확인했나요?\n이전 요청을 완료로 확정하거나 되돌리지 않습니다. 생성 미확정 worktree의 파일은 그대로 남습니다.")) return;
                    pending.current = null;
                    setAttempt(null);
                    setErr("이전 요청은 결과 불명 기록으로 남습니다. 다음 작업은 확인한 실제 상태에서 새 키로 시작합니다.");
                }}>상태 확인 후 새 작업 허용</GroveButton>
            </Notice>}
            <GroveStack as="form"
                gap={1.5} direction="horizontal" align="center"
                onSubmit={(e) => {
                    e.preventDefault();
                    setChoice(null);
                    create({});
                }}
            >
                <TextInput label="worktree 이름" isLabelHidden placeholder="이름(브랜치 grove/이름)" value={name} onChange={setName} isRequired pattern="[A-Za-z0-9._\-]{1,60}" />
                <ServerActionButton density="compact" type="submit" disabled={busy || attempt !== null || !name.trim()}>만들기</ServerActionButton>
            </GroveStack>
            {choice?.kind === "dirty" && (
                <Notice role="group" aria-label="커밋하지 않은 변경 처리">
                    <GroveText as="p" display="block" type="inherit" color="inherit"><code>grove/{choice.name}</code> · 프로젝트 폴더의 미커밋 변경 {choice.changed}개는 어느 쪽을 선택해도 그대로 남습니다.</GroveText>
                    <ServerActionButton density="compact" disabled={busy || attempt !== null} onClick={() => create({ ...choice.options, carry: "leave" }, choice.name)}>두고 가기(변경 없이 시작)</ServerActionButton>
                    <ServerActionButton density="compact" disabled={busy || attempt !== null} onClick={() => create({ ...choice.options, carry: "carry" }, choice.name)}>복사해 가기</ServerActionButton>
                    <GroveButton variant="secondary" density="compact" onClick={() => setChoice(null)}>취소</GroveButton>
                </Notice>
            )}
            {choice?.kind === "large" && (
                <Notice role="group" aria-label="큰 저장소 확인">
                    <GroveText as="p" display="block" type="inherit" color="inherit"><code>grove/{choice.name}</code> · 추적 파일 {choice.files.toLocaleString()}개로 체크아웃에 시간·디스크가 많이 듭니다.</GroveText>
                    <ServerActionButton density="compact" disabled={busy || attempt !== null} onClick={() => create({ ...choice.options, confirm_large: true }, choice.name)}>그래도 만들기</ServerActionButton>
                    <GroveButton variant="secondary" density="compact" onClick={() => setChoice(null)}>취소</GroveButton>
                </Notice>
            )}
            {rows.length > 0 && <GroveStack gap={0}>
                <GroveStack direction="horizontal" align="center" gap={2}><Icon name="folder" /><strong>프로젝트 폴더</strong></GroveStack>
                {rows.map((w, i) => (
                    <BranchRow key={w.id} last={i === rows.length - 1}>
                        <GroveStack data-testid="worktree-row" data-status={w.status} gap={3} xstyle={[styles.branchCard, styles.card]}>
                            <GroveStack direction="horizontal" align="center" justify="between" gap={2} wrap="wrap">
                                <strong {...stylex.props(styles.title)}>{w.name}</strong>
                                {w.status === "unknown" ? <GroveText type="supporting" color="error">생성 결과 미확정 · 파일 보존</GroveText>
                                    : w.status === "missing" || !w.exists ? <GroveText type="supporting" color="error">경로 없음</GroveText>
                                    : <strong {...stylex.props(w.dirty_count ? styles.running : w.dirty_count === 0 && styles.success)}>
                                        {w.dirty_count == null ? "변경 미확인" : w.dirty_count ? `변경 ${w.dirty_count}개` : "깨끗함"}
                                    </strong>}
                            </GroveStack>
                            <GroveStack gap={1}>
                                <GroveStack direction="horizontal" gap={2} align="center">
                                    <Icon name="fork" size={16} /><code {...stylex.props(styles.command)}>{w.branch}</code>
                                </GroveStack>
                                <GroveStack direction="horizontal" justify="between" gap={1} wrap="wrap">
                                    {w.base && <GroveText color="secondary" type="supporting">기준 커밋 <code>{w.base.slice(0, 8)}</code></GroveText>}
                                    <GroveText color="secondary" type="supporting">대화 {w.sessions}개</GroveText>
                                </GroveStack>
                                <GroveText type="supporting" color="secondary" wordBreak="break-word">{w.path}</GroveText>
                            </GroveStack>
                            <GroveStack direction="horizontal" gap={2} wrap="wrap">
                                {w.status === "unknown" && w.exists && <ServerActionButton variant="secondary" xstyle={[styles.metric, styles.action]} disabled={busy || attempt !== null} onClick={() => {
                                    if (!confirm("실제 폴더·브랜치와 복사된 파일을 검토했나요? 일부 파일이 복사되지 않았을 수 있습니다.\n이전 요청의 완료로 단정하지 않고, 확인한 현재 상태를 새 작업 위치로 사용합니다. 파일은 변경하지 않습니다.")) return;
                                    void act({ label: "현재 상태 사용", target: w.path, key: newKey(), run: (key) => api.post(`/worktrees/${w.id}/review`, { reviewed: true }, { key, requires: WT }) });
                                }}>확인한 현재 상태 사용</ServerActionButton>}
                                {w.status === "active" && w.exists && (
                                    <ServerActionButton
                                        variant="secondary" xstyle={[styles.metric, styles.action]}
                                        disabled={busy || attempt !== null}
                                        onClick={() => {
                                            if (confirm(`${w.branch}를 프로젝트 폴더의 현재 브랜치에 merge할까요? 충돌하면 merge 전 상태로 되돌립니다.`))
                                                void act({ label: "merge", target: w.branch, key: newKey(), run: (key) => api.post(`/worktrees/${w.id}/merge`, {}, { key, requires: WT }) });
                                        }}
                                    >
                                        merge
                                    </ServerActionButton>
                                )}
                                <ServerActionButton
                                    variant="secondary" xstyle={[styles.metric, styles.action]}
                                    disabled={busy || attempt !== null || w.sessions > 0}
                                    title={w.sessions > 0 ? "대화를 프로젝트 폴더로 돌린 뒤 제거할 수 있습니다" : undefined}
                                    onClick={() => {
                                        if (!confirm(`worktree를 제거할까요? 브랜치 ${w.branch}는 남습니다.`)) return;
                                        // 변경 여부는 화면의 목록이 아니라 서버가 지금 확인한 결과로 판단한다.
                                        const force = () => void act({ label: "강제 제거", target: w.path, key: newKey(), run: (key) => api.del(`/worktrees/${w.id}?force=true`, { key, requires: WT }) });
                                        void act({
                                            label: "제거",
                                            target: w.path,
                                            key: newKey(),
                                            run: (key) => api.del(`/worktrees/${w.id}`, { key, requires: WT }),
                                            onConflict: (e) => {
                                                if (e.code !== "worktree_dirty") return false;
                                                const n = (e.details as { changed?: number } | undefined)?.changed ?? 0;
                                                if (confirm(`커밋하지 않은 변경 ${n}개가 사라집니다. 그래도 제거할까요? 브랜치 ${w.branch}는 남습니다.`)) setTimeout(force, 0);
                                                return true;
                                            },
                                        });
                                    }}
                                >
                                    제거
                                </ServerActionButton>
                            </GroveStack>
                        </GroveStack>
                    </BranchRow>
                ))}
            </GroveStack>}
            {(data?.unowned.length ?? 0) > 0 && (
                <>
                    <GroveText as="p" display="block" type="supporting" color="secondary">Grove가 만들지 않은 worktree(표시만 하고 변경하지 않음)</GroveText>
                    <GroveList density="compact" edge="flush" hasDividers>
                        {data!.unowned.map((u) => (
                            <GroveListItem key={u.path} data-testid="worktree-unowned" label={<><Code>{u.path}</Code> {u.branch && <Code color="secondary">{u.branch}</Code>}</>} />
                        ))}
                    </GroveList>
                </>
            )}
            {(data?.removed?.length ?? 0) > 0 && (
                <>
                    <GroveText as="p" display="block" type="supporting" color="secondary">제거한 worktree(브랜치가 남아 있으면 같은 경로에 다시 만들 수 있음)</GroveText>
                    <GroveList density="compact" edge="flush" hasDividers>
                        {data!.removed!.map((w) => <RemovedRow key={w.id} w={w} disabled={busy || attempt !== null}
                            restore={() => void act({ label: "복원", target: w.path, key: newKey(), run: (key) => api.post(`/worktrees/${w.id}/restore`, {}, { key, requires: WT }) })} />)}
                    </GroveList>
                </>
            )}
            {rows.some((w) => !w.exists) && (
                <ServerActionButton variant="secondary" density="compact" disabled={busy || attempt !== null} onClick={() => void act({ label: "정리", target: projectId, key: newKey(), run: (key) => api.post(`/projects/${projectId}/worktrees/prune`, {}, { key, requires: WT }) })}>
                    사라진 worktree 기록 정리
                </ServerActionButton>
            )}
        </Panel>
    );
}

/// 제거한 worktree 한 줄(PROJECT-009). 복원은 서버 검사 결과를 먼저 보이고, 실행 때 서버가 다시 검사한다.
function RemovedRow({ w, disabled, restore }: { w: Worktree; disabled: boolean; restore: () => void }) {
    const [state, setState] = useState<Recovery | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const check = async () => {
        setErr(null);
        try { setState(await api.get<Recovery>(`/worktrees/${w.id}/recovery`, { requires: WT })); } catch (e) { setErr(e instanceof Error ? e.message : "복원 검사 실패"); }
    };
    return <GroveListItem data-testid="worktree-removed" label={<>
        <strong>{w.name}</strong> <Code>{w.branch}</Code>
        {!state && <GroveButton variant="secondary" density="compact" disabled={disabled} onClick={() => void check()}>복원 검사</GroveButton>}
        {state?.kind === "recoverable" && <>
            <GroveText type="supporting" color="secondary"> 브랜치로 <code>{state.path}</code>에 다시 만듭니다.</GroveText>
            <ServerActionButton density="compact" disabled={disabled} onClick={restore}>복원</ServerActionButton>
        </>}
        {state?.kind === "unavailable" && <GroveText type="supporting" color="warning" role="status"> 복원 불가: {state.message}</GroveText>}
        {err && <GroveText type="supporting" color="error" role="alert"> {err}</GroveText>}
    </>} />;
}

/// 대화의 워크스페이스 선택(GIT-008): 프로젝트 폴더 또는 이 프로젝트의 Grove worktree. 실행 중이면 서버가 거절한다.
/// 단일 모드에서는 보이지 않는다(서버도 연결을 거부한다).
export function WorktreeSelect(props: { projectId: string; sessionId: string; current: string | null; disabled: boolean; onError: (m: string) => void }) {
    const mode = useWorkspaceMode(props.projectId);
    if (useCapability("worktrees_v1") === false || mode !== "project") return null;
    return <WorktreeSelectBody {...props} />;
}

function WorktreeSelectBody({ projectId, sessionId, current, disabled, onError }: { projectId: string; sessionId: string; current: string | null; disabled: boolean; onError: (m: string) => void }) {
    const serverBlocked = useServerBlockReason();
    // 선택에는 이름·상태만 필요하므로 worktree별 Git 변경 개수를 계산하지 않는 가벼운 목록을 쓴다.
    const q = useWorkspaceChoices(projectId);
    const rows = (q.data?.worktrees ?? []).filter((w) => w.status === "active" || w.id === current);
    if (!q.data?.is_repo || (rows.length === 0 && !current)) return null;
    return (
        <Select
            label="워크스페이스" hideLabel
            value={current ?? ""}
            disabled={disabled || !!serverBlocked}
            disabledMessage={serverBlocked ?? undefined}
            onChange={(value) => {
                const worktree_id = value || null;
                api.post(`/sessions/${sessionId}/worktree`, { worktree_id }, { requires: WT }).catch((err: Error) => onError(`작업 위치를 바꾸지 못했습니다: ${err.message}`));
            }}
            options={[{ value: "", label: "워크스페이스: 프로젝트 폴더" },
                ...rows.map((w) => ({ value: w.id, label: `워크스페이스: ${w.name}${w.status !== "active" ? " (경로 없음)" : ""}` }))]}
        />
    );
}
