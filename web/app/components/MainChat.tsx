import { Suspense, useState } from "react";
import { ChatMessage } from "@astryxdesign/core/Chat";
import { api } from "../api/client";
import type { MainJob, Project, ToolCallRow } from "../api/generated";
import { Button } from "../design/Button";
import { MAIN_PROJECT, MAIN_TITLE, targetLabel, useMainChat, waitingLabel, type MainAnswer, type MainTarget } from "../state/mainChat";
import { readConversation } from "../state/workspaceStartup";
import { useLive, useQuery } from "../state/store";
import { Spinner } from "../ui/Spinner";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { ApprovalCard, currentApprovalContract } from "./approvals";
import { splitResponse, type ResponseContent } from "./AssistantResponse";
import { AttachmentList } from "./Attachments";
import { MessageCopyButton } from "./capabilities/MessageCopyButton";
import { CHAT_COLUMN_WIDTH, chatLayout } from "./chat-layout.stylex";
import { Icon } from "./icons";
import { FileLinkContext, FileRefContext, Markdown } from "./Markdown";
import { useServerBlockReason } from "./pwa/lifecycle";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { QuestionCard } from "./QuestionCard";
import { When } from "./When";
import type { Opener } from "./Workspace";

const ENDED: Record<string, string> = { failed: "실패", cancelled: "중지함", interrupted: "중단됨" };

/// 어느 프로젝트의 어느 대화가 한 답인지 보이는 머리줄.
function Origin({ project, title, status, error }: { project: string; title: string; status?: string; error?: boolean }) {
    return <Stack as="span" direction="horizontal" align="center" gap={1} wrap="wrap" data-testid="main-origin">
        <Text weight="semibold">{project}</Text>
        <Text color="secondary">{title}</Text>
        {status && <Text type="supporting" color={error ? "error" : "secondary"}>· {status}</Text>}
    </Stack>;
}

function openTarget(open: Opener, target: MainTarget) {
    open({ kind: "session", project_id: target.project_id, resource_id: target.session_id, title: target.title });
}

/// 맡긴 일의 답변 전체. 이어서 말하기는 메인 모델을 거치지 않고 이 대화로 바로 보낸다.
export function MainAnswerMessage({ answer, at, open, onReply }: { answer: MainAnswer; at: string; open: Opener; onReply: (target: MainTarget) => void }) {
    const project = useQuery<Project>(`project:${answer.project_id}`, () => api.get(`/projects/${answer.project_id}`));
    const root = project.data?.root_path;
    const target = answer.session_id ? { ...answer, session_id: answer.session_id } : null;
    return <ChatMessage sender="assistant" density="compact" data-testid="main-answer" data-job={answer.job_id}
        name={<Origin project={answer.project_name} title={answer.title} status={ENDED[answer.status]} error={answer.status === "failed"} />}>
        {answer.text && <FileRefContext.Provider value={root ? (path, line) => open({ kind: "file", project_id: answer.project_id, resource_id: path, filePath: path, fileLine: line,
            title: line ? `${path}:${line}` : path }, "right") : null}>
            <FileLinkContext.Provider value={root ? { projectId: answer.project_id, rootPath: root } : null}>
                <Suspense fallback={null}><Markdown text={answer.text} /></Suspense>
            </FileLinkContext.Provider>
        </FileRefContext.Provider>}
        {answer.error && answer.status !== "cancelled" && <Text as="p" display="block" color="secondary">{answer.error}</Text>}
        {!!answer.attachments?.length && <AttachmentList attachments={answer.attachments} gallery />}
        <Stack direction="horizontal" align="center" gap={2} wrap="wrap" paddingBlock={2}>
            {target && <ServerActionButton variant="secondary" density="compact" onClick={() => onReply(target)}>이어서 말하기</ServerActionButton>}
            {target && <Button type="button" appearance="choice" density="compact" onClick={() => openTarget(open, target)}>작업 과정 보기</Button>}
            {answer.text && <MessageCopyButton text={answer.text} />}
            <Text type="supporting" color="secondary"><When at={at} absolute part="minute" titlePart="datetime" /></Text>
        </Stack>
    </ChatMessage>;
}

/// 기다리거나 실행 중인 일. 끝나면 사라지고 같은 자리에 답변이 남는다.
export function MainJobs({ copyId, open, act }: { copyId: string; open: Opener; act: (f: () => Promise<unknown>) => Promise<void> }) {
    const jobs = useMainChat().data?.jobs ?? [];
    return <>{jobs.map((job) => <LiveJob key={job.id} job={job} waiting={job.status === "queued" ? waitingLabel(job, jobs) : null}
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
    const status = waiting ?? (approvals.length ? "승인을 기다리는 중" : questions.length ? "답변을 기다리는 중" : "진행 중");
    return <ChatMessage sender="assistant" density="compact" data-testid="main-job" data-job={job.id}
        name={<Stack as="span" direction="horizontal" align="center" gap={2}>
            {waiting || questions.length || approvals.length ? <Icon name="clock" size={16} /> : <Spinner />}
            <Origin project={job.project_name} title={job.title} status={status} />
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
        <Stack direction="horizontal" align="center" gap={2} paddingBlock={2}>
            {session && <Button type="button" appearance="choice" density="compact"
                onClick={() => openTarget(open, { ...job, session_id: session })}>작업 과정 보기</Button>}
            <ServerActionButton appearance="choice" density="compact" disabled={stopping} onClick={() => {
                if (!waiting && !confirm("진행 중인 일을 중지할까요?\n이미 변경된 파일은 되돌리지 않아요.")) return;
                setStopping(true);
                void act(() => api.post(`/main/jobs/${job.id}/cancel`)).finally(() => setStopping(false));
            }}>{stopping ? "중지하는 중…" : "중지"}</ServerActionButton>
        </Stack>
    </ChatMessage>;
}

/// 입력창 위에 보이는 이어서 말하기 대상. 지우면 다시 메인에 말한다.
export function ReplyTarget({ target, onClear }: { target: MainTarget; onClear: () => void }) {
    return <Stack direction="horizontal" align="center" gap={1} width="100%" maxWidth={CHAT_COLUMN_WIDTH} xstyle={chatLayout.centered} data-testid="reply-target">
        <Icon name="chat" size={14} color="secondary" />
        <Text type="supporting" maxLines={1}>{targetLabel(target)}</Text>
        <Button type="button" appearance="icon" density="compact" aria-label="이어서 말하기 취소" title="이어서 말하기 취소" onClick={onClear}><Icon name="close" size={12} /></Button>
    </Stack>;
}

/// 사이드바의 메인 대화 입구. compact는 접은 사이드바의 아이콘이다.
export function MainChatEntry({ open, selected, compact = false }: { open: Opener; selected: boolean; compact?: boolean }) {
    const main = useMainChat().data;
    if (!main) return null;
    const working = main.jobs.length;
    const label = working ? `${MAIN_TITLE} 대화, 진행 중 ${working}개` : `${MAIN_TITLE} 대화`;
    return <Button type="button" appearance={compact ? "icon" : "navigation"} data-testid="main-chat-entry" aria-label={label} title="모든 프로젝트를 맡는 대화"
        aria-current={selected ? "page" : undefined}
        onClick={() => open({ kind: "session", project_id: MAIN_PROJECT, resource_id: main.session_id, title: MAIN_TITLE })}>
        <Icon name="chat" size={compact ? 18 : 16} />
        {!compact && <Text type="inherit" color="inherit" maxLines={1}>{MAIN_TITLE}</Text>}
        {!compact && working > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{working}</Text>}
    </Button>;
}
