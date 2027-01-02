import { type ReactNode, Suspense, useState } from "react";
import { ChatMessage } from "../ui/Chat";
import { api } from "../api/client";
import type { HeldWork, MainJob, ModelProfile, ModelSelection, Project, ToolCallRow } from "../api/generated";
import { Button } from "../design/Button";
import { isActivityAnimated, usePrefs } from "../state/device";
import { MAIN_PROJECT, MAIN_TITLE, targetLabel, useMainChat, useMainJobs, waitingLabel, type MainAnswer, type MainTarget } from "../state/mainChat";
import { usePageVisible, usePaneVisible } from "../state/paneVisibility";
import { readConversation } from "../state/workspaceStartup";
import { useLive, useQuery } from "../state/store";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { VisuallyHidden } from "../ui/VisuallyHidden";
import { ApprovalCard, currentApprovalContract } from "./approvals";
import { splitResponse, type ResponseContent } from "./AssistantResponse";
import { AttachmentList } from "./Attachments";
import { MessageCopyButton } from "./capabilities/MessageCopyButton";
import { CHAT_COLUMN_WIDTH, chatLayout } from "./chat-layout.stylex";
import { Icon } from "./icons";
import { JobIcon } from "./JobIcon";
import { mainStyles } from "./main-chat.stylex";
import { sidePanelStyles } from "./ui/side-panel.stylex";
import { useMainPeek } from "./MainPeek";
import { FileLinkContext, FileRefContext, Markdown } from "./Markdown";
import { catalogModel, effortLabel } from "./model-catalog";
import { useModelCatalog } from "./ModelSelect";
import { useServerBlockReason } from "./pwa/lifecycle";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { QuestionCard } from "./QuestionCard";
import { When } from "./When";
import type { Opener } from "./Workspace";
import { workspaceStyles } from "./workspace.stylex";

const ENDED: Record<string, string> = { failed: "실패", cancelled: "중지함", interrupted: "중단됨" };

function openTarget(open: Opener, target: MainTarget) {
    open({ kind: "session", project_id: target.project_id, resource_id: target.session_id, title: target.title });
}

/// 어느 프로젝트의 어느 대화가 하는 일인지 보이는 카드 머리줄. 누르면 작업 과정을 연다.
function JobHead({ target, sessionId, state, tone, open }: {
    target: Omit<MainTarget, "session_id">; sessionId: string | null; state: ReactNode; tone?: "running" | "waiting" | "failed"; open: Opener;
}) {
    const peek = useMainPeek();
    const content = <>
        <JobIcon id={target.project_id} name={target.project_name} size={20} />
        <Text type="inherit" color="inherit" weight="bold" maxLines={1} xstyle={mainStyles.project}>{target.project_name}</Text>
        <Text type="inherit" color="secondary" maxLines={1} xstyle={mainStyles.title}>{target.title}</Text>
        <Text type="inherit" color={tone ? "inherit" : "secondary"} xstyle={[mainStyles.state, tone && mainStyles[tone]]}>{state}</Text>
    </>;
    if (!sessionId) return <Stack as="span" direction="horizontal" align="center" gap={2} xstyle={mainStyles.head} data-testid="main-origin">{content}</Stack>;
    const shown = peek?.shown === sessionId;
    return <Button type="button" appearance="disclosure" xstyle={mainStyles.head} data-testid="main-origin" title="작업 과정 보기"
        aria-description="작업 과정 보기" aria-expanded={peek ? shown : undefined}
        onClick={() => peek ? peek.toggle({ ...target, session_id: sessionId }) : openTarget(open, { ...target, session_id: sessionId })}>
        {content}<Icon name="chevronRight" size={12} color="secondary" />
    </Button>;
}

/// 맡긴 일을 한 모델. 입력창의 Canopy 모델과 다를 수 있어 일마다 적는다.
function JobModel({ model }: { model: ModelSelection }) {
    const profiles = useQuery<ModelProfile[]>("profiles", () => api.get("/model-profiles"));
    const profile = profiles.data?.find((item) => item.id === model.profile_id);
    const catalog = useModelCatalog(profile);
    const id = model.model ?? profile?.model;
    const name = catalogModel(catalog.data?.models, profile, id === "default" ? null : id)?.name ?? (id === "default" ? profile?.name : id);
    if (!name) return null;
    return <Text type="supporting" color="secondary" maxLines={1} xstyle={mainStyles.model} data-testid="main-job-model">{name}{model.effort && model.effort !== "auto" && ` ${effortLabel(model.effort)}`}</Text>;
}

/// 맡긴 일의 답변 전체. 이어서 말하기는 메인 모델을 거치지 않고 이 대화로 바로 보낸다.
export function MainAnswerMessage({ answer, at, open, onReply, act }: {
    answer: MainAnswer; at: string; open: Opener; onReply: (target: MainTarget) => void; act: (f: () => Promise<unknown>) => Promise<void>;
}) {
    const held = useMainChat().data?.held?.find((item) => item.job_id === answer.job_id);
    const project = useQuery<Project>(`project:${answer.project_id}`, () => api.get(`/projects/${answer.project_id}`));
    const root = project.data?.root_path;
    const target = answer.session_id ? { ...answer, session_id: answer.session_id } : null;
    const shown = useMainPeek()?.shown;
    const ended = ENDED[answer.status];
    return <ChatMessage sender="assistant" data-testid="main-answer" data-job={answer.job_id} xstyle={[mainStyles.card, !!shown && shown === answer.session_id && mainStyles.shown]}
        name={<JobHead target={{ project_id: answer.project_id, project_name: answer.project_name, title: answer.title }} sessionId={answer.session_id} open={open}
            tone={answer.status === "failed" ? "failed" : undefined} state={<>{ended && `${ended} · `}<When at={at} part="minute" titlePart="datetime" /></>} />}>
        {answer.text && <FileRefContext.Provider value={root ? (path, line) => open({ kind: "file", project_id: answer.project_id, resource_id: path, filePath: path, fileLine: line,
            title: line ? `${path}:${line}` : path }, "right") : null}>
            <FileLinkContext.Provider value={root ? { projectId: answer.project_id, rootPath: root } : null}>
                <Suspense fallback={null}><Markdown text={answer.text} /></Suspense>
            </FileLinkContext.Provider>
        </FileRefContext.Provider>}
        {answer.error && answer.status !== "cancelled" && <Text as="p" display="block" color="secondary">{answer.error}</Text>}
        {answer.notice && <Text as="p" display="block" color="secondary">{answer.notice}</Text>}
        {!!answer.attachments?.length && <AttachmentList attachments={answer.attachments} gallery />}
        {held && <HeldChoice held={held} act={act} />}
        {(target || answer.text || answer.model) && <Stack direction="horizontal" align="center" gap={1} xstyle={mainStyles.actions}>
            {target && <ServerActionButton appearance="choice" xstyle={mainStyles.action} onClick={() => onReply(target)}><Icon name="reply" size={16} />이어서 말하기</ServerActionButton>}
            {answer.text && <MessageCopyButton text={answer.text} />}
            {answer.model && <JobModel model={answer.model} />}
        </Stack>}
    </ChatMessage>;
}

/// 동시에 한 일을 합치지 못했을 때의 선택. 원래 폴더는 고르기 전까지 그대로다.
function HeldChoice({ held, act }: { held: HeldWork; act: (f: () => Promise<unknown>) => Promise<void> }) {
    const [busy, setBusy] = useState(false);
    const run = (f: () => Promise<unknown>) => { setBusy(true); void act(f).finally(() => setBusy(false)); };
    const conflict = held.state === "conflict";
    const files = held.files.slice(0, 3).join(", ") + (held.files.length > 3 ? ` 외 ${held.files.length - 3}개` : "");
    return <Stack gap={2} xstyle={mainStyles.held} role="group" aria-label="합치지 않은 변경" data-testid="main-held">
        <Text as="p" display="block">{conflict ? "다른 일과 같은 곳을 고쳐서 아직 합치지 않았어요." : "끝내지 못해서 고친 내용을 아직 합치지 않았어요."}</Text>
        {files && <Text as="p" display="block" type="supporting" color="secondary" xstyle={mainStyles.heldFiles}>{files}</Text>}
        <Stack direction="horizontal" gap={2}>
            {conflict && <ServerActionButton density="compact" disabled={busy} onClick={() => run(() => api.post(`/main/held/${held.id}/resolve`))}>정리해서 합치기</ServerActionButton>}
            <ServerActionButton variant="secondary" density="compact" disabled={busy} onClick={() => {
                if (confirm("이 일이 고친 내용을 버릴까요?\n되돌릴 수 없어요.")) run(() => api.post(`/main/held/${held.id}/discard`));
            }}>변경 버리기</ServerActionButton>
        </Stack>
    </Stack>;
}

/// 기다리거나 실행 중인 일. 끝나면 사라지고 답변이 남는다.
export function MainJobs({ copyId, open, act }: { copyId: string; open: Opener; act: (f: () => Promise<unknown>) => Promise<void> }) {
    const states = useMainJobs();
    const jobs = states.map(({ job }) => job);
    // 답변이 필요한 일을 입력창 가까이에 모은다.
    const shown = [...states.filter(({ state }) => state !== "asking"), ...states.filter(({ state }) => state === "asking")];
    return <>{shown.map(({ job }) => <LiveJob key={job.id} job={job} waiting={job.status === "queued" ? waitingLabel(job, jobs) : null}
        copyId={copyId} open={open} act={act} />)}</>;
}

function LiveJob({ job, waiting, copyId, open, act }: {
    job: MainJob; waiting: string | null; copyId: string; open: Opener; act: (f: () => Promise<unknown>) => Promise<void>;
}) {
    const blocked = useServerBlockReason();
    const [stopping, setStopping] = useState(false);
    const session = waiting ? null : job.session_id;
    const calls = useQuery<ToolCallRow[]>(session ? `calls:${session}` : null, () => readConversation.calls(session!));
    const own = (calls.data ?? []).filter((call) => call.turn_id === job.turn_id);
    const questions = own.filter((call) => (call.status as string) === "awaiting_input");
    const approvals = own.filter((call) => call.status === "pending_approval");
    const partial = useLive((live) => {
        const snapshot = session ? live.partials[session] as (ResponseContent & { turn_id: string }) | null | undefined : undefined;
        return snapshot?.turn_id === job.turn_id ? snapshot : undefined;
    });
    // 진행 중에는 지금 쓰고 있는 글 한 단락만 보인다. 명령과 파일 변경은 작업 과정에서 본다.
    const writing = partial ? splitResponse(partial).answer.trim() || partial.response_parts?.at(-1)?.trim() || "" : "";
    const asking = approvals.length > 0 || questions.length > 0;
    const status = waiting ?? (approvals.length ? "승인 필요" : questions.length ? "답변 필요" : job.merging ? "합치는 중" : "진행 중");
    const shown = useMainPeek()?.shown;
    const moving = [usePaneVisible(), usePageVisible(), isActivityAnimated(usePrefs("activityDisplay").activityDisplay)].every(Boolean);
    return <ChatMessage sender="assistant" data-testid="main-job" data-job={job.id}
        xstyle={[mainStyles.card, asking && mainStyles.asking, !!shown && shown === session && mainStyles.shown,
            !waiting && !asking && workspaceStyles.recentRunning, !waiting && !asking && moving && workspaceStyles.recentRunningMotion]}
        name={<Stack as="span" direction="horizontal" align="center" gap={1}>
            <JobHead target={{ project_id: job.project_id, project_name: job.project_name, title: job.title }} sessionId={session} state={status}
                tone={asking ? "waiting" : waiting ? undefined : "running"} open={open} />
            {!job.merging && <ServerActionButton type="button" appearance="icon" xstyle={mainStyles.stop} aria-label={stopping ? "중지하는 중" : "중지"} title={stopping ? "중지하는 중…" : "중지"} aria-busy={stopping} disabled={stopping} onClick={() => {
                if (!waiting && !confirm("진행 중인 일을 중지할까요?\n이미 변경된 파일은 되돌리지 않아요.")) return;
                setStopping(true);
                void act(() => api.post(`/main/jobs/${job.id}/cancel`)).finally(() => setStopping(false));
            }}><Icon name="stop" size={12} /></ServerActionButton>}
        </Stack>}>
        {writing && <Suspense fallback={null}><Markdown text={writing} /></Suspense>}
        {questions.map((call) => <QuestionCard key={call.id} copyId={copyId} call={call} act={act} onAnswered={calls.reload} />)}
        {approvals.length > 0 && <Stack gap={2} width="100%" maxWidth={CHAT_COLUMN_WIDTH} xstyle={chatLayout.centered}>
            {approvals.map((call) => <ApprovalCard key={call.id} call={call} {...currentApprovalContract(call.name)} blockedReason={blocked}
                onDecision={async (row) => {
                    const result = await api.post<ToolCallRow>(`/tool-calls/${row.id}/decision`, { decision: row.decision, expected_revision: row.revision });
                    calls.reload();
                    return result;
                }}
                onRefresh={async (row) => { await api.get<ToolCallRow>(`/tool-calls/${row.id}`); calls.reload(); }} />)}
        </Stack>}
        {job.model && <JobModel model={job.model} />}
    </ChatMessage>;
}

/// merged: 새로 맡기지 않고 진행 중인 일에 합친 말.
export type HandedJob = Pick<MainTarget, "project_name" | "title"> & { merged?: boolean };

/// Canopy가 일을 맡기며 남긴 한마디. 맡은 곳은 바로 아래 카드가 보이므로 반복하지 않고, 새 카드가 생기지 않는 합치기만 대상을 적는다.
export function HandedOver({ children, at, jobs }: { children: ReactNode; at: string; jobs: readonly HandedJob[] }) {
    return <ChatMessage sender="assistant" data-testid="msg-assistant" name={<VisuallyHidden>{MAIN_TITLE} · <When at={at} part="minute" /></VisuallyHidden>}>
        <Stack direction="horizontal" gap={2} xstyle={mainStyles.handed} data-testid="main-handed">
            <Stack as="span" gap={0} xstyle={mainStyles.handedIcon}><Icon name="canopy" size={18} /></Stack>
            <Stack gap={0} xstyle={sidePanelStyles.main}>
                {children}
                {jobs.filter((job) => job.merged).map((job, index) => <Text key={index} type="supporting" color="secondary" data-testid="main-merged">진행 중인 일에 합침 · {targetLabel(job)}</Text>)}
            </Stack>
        </Stack>
    </ChatMessage>;
}

/// 입력창 안에 보이는 이어서 말하기 대상. 지우면 다시 Canopy에 말한다.
export function ReplyTarget({ target, onClear }: { target: MainTarget; onClear: () => void }) {
    return <Stack direction="horizontal" align="center" gap={2} xstyle={mainStyles.reply} data-testid="reply-target">
        <Icon name="reply" size={16} />
        <JobIcon id={target.project_id} name={target.project_name} size={16} />
        <Text type="supporting" color="inherit" maxLines={1} xstyle={mainStyles.title}>{targetLabel(target)}</Text>
        <Button type="button" appearance="icon" aria-label="이어서 말하기 취소" title="이어서 말하기 취소" xstyle={mainStyles.stop} onClick={onClear}><Icon name="close" size={12} /></Button>
    </Stack>;
}

const JOB_STATE = { asking: "답변 필요", running: "진행 중", queued: "대기" } as const;
const ENTRY_ROWS = 4;

/// 사이드바 맨 위의 Canopy 입구. 끝나지 않은 일을 바로 아래에 두고 답변이 필요한 일부터 보인다. compact는 접은 사이드바의 아이콘이다.
export function MainChatEntry({ open, selected, compact = false }: { open: Opener; selected: boolean; compact?: boolean }) {
    const main = useMainChat().data;
    const states = useMainJobs();
    if (!main) return null;
    const label = states.length ? `${MAIN_TITLE}, 진행 중 ${states.length}개` : MAIN_TITLE;
    const go = () => open({ kind: "session", project_id: MAIN_PROJECT, resource_id: main.session_id, title: MAIN_TITLE });
    const entry = <Button type="button" appearance={compact ? "icon" : "navigation"} data-testid="main-chat-entry" aria-label={label} title="모든 프로젝트를 맡는 대화"
        aria-current={selected ? "page" : undefined} xstyle={!compact && mainStyles.entryMain} onClick={go}>
        <Icon name="canopy" size={18} />
        {!compact && <Text type="inherit" color="inherit" weight="bold" maxLines={1}>{MAIN_TITLE}</Text>}
    </Button>;
    if (compact) return entry;
    const order = { asking: 0, running: 1, queued: 2 };
    const rows = [...states].sort((a, b) => order[a.state] - order[b.state]);
    return <Stack gap={0} xstyle={mainStyles.entry}>
        {entry}
        {rows.length > 0 && <Stack gap={0} xstyle={mainStyles.entryJobs} role="group" aria-label={`${MAIN_TITLE}에서 맡긴 일`}>
            {rows.slice(0, ENTRY_ROWS).map(({ job, state }) => <Button key={job.id} type="button" appearance="navigation" xstyle={mainStyles.entryJob} data-testid="main-entry-job"
                title={`${job.project_name} · ${job.title}`} onClick={go}>
                <JobIcon id={job.project_id} name={job.project_name} size={12} />
                <Text type="inherit" color="inherit" maxLines={1} xstyle={mainStyles.title}>{job.title}</Text>
                <Text type="inherit" color={state === "queued" ? "secondary" : "inherit"} xstyle={[mainStyles.state, state === "asking" && mainStyles.waiting, state === "running" && mainStyles.running]}>{JOB_STATE[state]}</Text>
            </Button>)}
            {rows.length > ENTRY_ROWS && <Button type="button" appearance="navigation" xstyle={mainStyles.entryJob} onClick={go}>
                <Text type="inherit" color="secondary">외 {rows.length - ENTRY_ROWS}개</Text>
            </Button>}
        </Stack>}
    </Stack>;
}
