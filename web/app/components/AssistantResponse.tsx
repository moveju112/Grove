import { Stack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { List, ListItem } from "@astryxdesign/core/List";
import type { CliActivity, CliWorkStep, FileChangeRef, LiveProgress } from "../api/generated";
import { DetailDialog } from "./ui/Controls";
import { Markdown } from "./Markdown";
import { When } from "./When";
import { CliFileChanges, CliInlineEdit } from "./CliFileChanges";

export type ResponseContent = {
    text?: string;
    reasoning_chars?: number;
    live_progress?: LiveProgress;
    response_parts?: string[];
    response_part_times?: (string | null)[];
    response_steers?: [followupId: string, partsBefore: number][];
    tool_calls?: unknown[];
    pending_work?: unknown;
    cli_activity?: CliActivity[];
    cli_activity_omitted?: number;
    cli_work?: CliWorkStep[];
    cli_file_changes?: FileChangeRef[];
};

const NO_PRIOR: readonly ResponseContent[] = [];

// CLI의 개별 응답 경계만 사용한다. 문장 내용으로 추론이나 답변을 추측하지 않는다.
export function splitResponse(content: ResponseContent) {
    const { progress, answer } = responseEntries(content);
    return { progress: progress.map((part) => part.text), answer: answer?.text ?? "" };
}

function responseEntries(content: ResponseContent) {
    const parts = content.response_parts;
    const entries = (parts?.length ? parts : [content.text ?? ""]).map((text, i) => ({ text, at: content.response_part_times?.[i] }));
    const answer = content.tool_calls?.length || content.pending_work ? undefined : entries.pop();
    return { progress: entries.filter((part) => part.text.trim()), answer };
}

export function foldResponseEntries(content: ResponseContent, prior: readonly ResponseContent[] = NO_PRIOR) {
    const { progress, answer } = responseEntries(content);
    return {
        progress: [...prior.flatMap((step) => {
            const previous = responseEntries(step);
            return previous.answer?.text.trim() ? [...previous.progress, previous.answer] : previous.progress;
        }), ...progress],
        answer: answer?.text ?? "",
    };
}

export function foldResponse(content: ResponseContent, prior: readonly ResponseContent[] = NO_PRIOR) {
    const { progress, answer } = foldResponseEntries(content, prior);
    return { progress: progress.map((part) => part.text), answer };
}

const TOOL_LABEL: Readonly<Record<string, string>> = {
    Read: "파일 읽기", Edit: "파일 수정", MultiEdit: "파일 수정", Write: "파일 쓰기", NotebookEdit: "노트북 수정",
    Glob: "파일 찾기", Grep: "검색", LS: "파일 목록", Bash: "명령 실행", PowerShell: "명령 실행",
    file_change: "파일 변경", shell: "명령 실행", web_search: "웹 검색", tool: "도구 실행",
};
const COMMAND_LABEL: Readonly<Record<string, string>> = { read: "파일 읽기", search: "검색", listFiles: "파일 목록" };
const FILE_ACTION_LABEL: Readonly<Record<string, string>> = { add: "파일 추가", update: "파일 수정", delete: "파일 삭제" };
const STATUS_LABEL: Readonly<Record<string, string>> = { completed: "완료", failed: "실패", denied: "거부됨", declined: "거부됨" };

function activityLabel(item: CliActivity) {
    if (item.kind === "command" && item.action && Object.hasOwn(COMMAND_LABEL, item.action)) return COMMAND_LABEL[item.action];
    return Object.hasOwn(TOOL_LABEL, item.name) ? TOOL_LABEL[item.name] : item.name;
}

function runningLabel(item?: CliActivity) {
    if (!item || !Object.hasOwn(TOOL_LABEL, item.name)) return "도구 실행 중";
    const label = activityLabel(item);
    if (label === TOOL_LABEL.shell && item.program) return `${item.program} 실행 중`;
    const file = item.paths?.[0]?.split("/").at(-1);
    return file && file.length <= 24 ? `${file} ${label} 중` : `${label} 중`;
}

export function liveDetail(content: ResponseContent, seconds: number): string {
    const { running, command } = content.live_progress ?? {};
    if (running?.kind === "multiple") {
        return `${running.commands === running.count ? "명령" : "도구"} ${running.count}개 실행 중`;
    }
    const activities = content.cli_activity;
    if (running) {
        const item = running.kind === "single" ? activities?.[running.index - (content.cli_activity_omitted ?? 0)] : undefined;
        // CLI가 어떤 도구인지 알려 주지 않은 대기에는 앞선 명령의 재시도 문구를 붙이지 않는다.
        const label = running.kind === "unreported" ? runningLabel()
            : command?.kind === "sso_login" ? "tccli SSO 로그인 중"
            : command?.kind === "retry" ? `명령 재시도 중 · ${command.attempts}회`
            : command?.kind === "ssh_port" ? (command.attempts > 1 ? `SSH 포트 재확인 중 · ${command.attempts}회` : "SSH 포트 확인 중")
            : runningLabel(item);
        const minutes = Math.floor(seconds / 60);
        return seconds ? `${label} · ${minutes ? minutes + "분 " : ""}${seconds % 60}초` : `${label}…`;
    }
    if (seconds >= 60) return `마지막 활동 ${Math.floor(seconds / 60)}분 전`;
    const last = content.cli_work?.at(-1);
    if (last?.kind === "thinking" && !last.done) return "생각 중…";
    if (last?.kind === "text" && last.text.trim()) return "응답 중…";
    if (last?.kind === "response_part" && content.response_parts?.[last.index]?.trim()) return "응답 중…";

    const item = last?.kind === "tool" ? activities?.[last.index] : activities?.at(-1);
    if (item?.status === "failed" && item === activities?.at(-1)) {
        if (command?.kind === "retry") return `명령 실패 · ${command.attempts}회`;
        if (command?.kind === "ssh_port") return `SSH 포트 확인 실패 · ${command.attempts}회`;
    }
    if (item?.status === "running" || item?.status === "in_progress") return `${runningLabel(item)}…`;
    if (!last && !content.tool_calls?.length) {
        if (content.text?.trim()) return "응답 중…";
        if (content.reasoning_chars && !item) return "생각 중…";
    }
    return "작업 중…";
}

function activityStatus(item: CliActivity, active: boolean) {
    if (item.status === "running" || item.status === "in_progress") return active ? "진행 중" : "결과 미확인";
    if (item.kind === "denied") return STATUS_LABEL.denied;
    return item.status && Object.hasOwn(STATUS_LABEL, item.status) ? STATUS_LABEL[item.status] : undefined;
}

function detailedActivityLabel(item: CliActivity) {
    if (item.kind === "file_change" && item.action && Object.hasOwn(FILE_ACTION_LABEL, item.action)) return FILE_ACTION_LABEL[item.action];
    if (item.operations && item.operations.length > 1) {
        return item.operations.map((action) => Object.hasOwn(COMMAND_LABEL, action) ? COMMAND_LABEL[action] : TOOL_LABEL.shell).join(" · ");
    }
    return activityLabel(item);
}

function CliWork({ responses, open, active }: { responses: readonly ResponseContent[]; open: boolean; active: boolean }) {
    const entries = responses.flatMap((response) => response.cli_activity ?? []);
    if (!entries.length) return null;
    const omitted = responses.reduce((total, response) => total + (response.cli_activity_omitted ?? 0), 0);
    return <DetailDialog key={String(open)} label="CLI 작업" title="CLI 작업" data-testid="cli-work" inline={open}>
        {omitted > 0 && <Text type="supporting" color="secondary">이전 작업 {omitted}건은 기록 한도를 넘었어요.</Text>}
        <List density="compact" edge="flush" aria-label="CLI 작업 내역">
            {entries.map((item, index) => <ListItem key={index} align="first-line" data-testid="cli-work-item"
                label={<Text type="supporting">{activityLabel(item)}{item.program && <> · {item.program}</>}</Text>}
                description={item.paths?.map((path, i) => <Text key={i} display="block" type="supporting" maxLines={1}>{path}</Text>)}
                endContent={<Text type="supporting" color="secondary" textWrap="nowrap">{activityStatus(item, active)}</Text>} />)}
        </List>
    </DetailDialog>;
}

function cliAnswerIndex(content: ResponseContent, live: boolean) {
    const index = (content.cli_work?.length ?? 0) - 1;
    const last = content.cli_work?.[index];
    if (content.pending_work || content.tool_calls?.length || (last?.kind !== "text" && last?.kind !== "response_part")) return -1;
    return last.phase === "final_answer" || (!live && last.phase !== "commentary") ? index : -1;
}

export function cliWorkAnswer(content: ResponseContent, live: boolean): string | undefined {
    if (!content.cli_work) return undefined;
    const step = content.cli_work[cliAnswerIndex(content, live)];
    // 확정 답변은 기존 첨부 포맷을 적용한 본문에서 가져온다.
    if (step?.kind === "response_part") return content.response_parts?.[step.index] ?? "";
    return step?.kind === "text" ? responseEntries(content).answer?.text || step.text : "";
}

type WorkRow = Extract<CliWorkStep, { kind: "text" | "thinking" }> | { kind: "tool"; item: CliActivity };

function workRows(content: ResponseContent, live: boolean, prior: boolean): WorkRow[] {
    if (!content.cli_work) {
        const { progress, answer } = responseEntries(content);
        const text = prior && answer?.text.trim() ? [...progress, answer] : progress;
        return [
            ...text.map(({ text }): WorkRow => ({ kind: "text", text })),
            ...(content.cli_activity ?? []).map((item): WorkRow => ({ kind: "tool", item })),
        ];
    }
    const answerIndex = prior ? -1 : cliAnswerIndex(content, live);
    return content.cli_work.flatMap((step, index): WorkRow[] => {
        if (index === answerIndex || step.kind === "steer") return [];
        if (step.kind === "response_part") {
            const text = content.response_parts?.[step.index];
            return text ? [{ kind: "text", text }] : [];
        }
        if (step.kind !== "tool") return [step];
        const item = content.cli_activity?.[step.index];
        return item ? [{ kind: "tool", item }] : [];
    });
}

function OrderedCliWork({ content, prior, open, active, live }: {
    content: ResponseContent; prior: readonly ResponseContent[]; open: boolean; active: boolean; live: boolean;
}) {
    const previous = prior.flatMap((response) => workRows(response, false, true));
    const entries = [...previous, ...workRows(content, live, false)];
    const responses = [...prior, content];
    const omitted = responses.reduce((total, response) => total + (response.cli_activity_omitted ?? 0), 0);
    const changes = [...new Map(responses.flatMap((response) => (response.cli_file_changes ?? []).map((change) => [change.id, change] as const))).values()];
    if (!entries.length && !changes.length && !omitted) return null;
    return <DetailDialog key={String(open)} label="작업 과정" title="작업 과정" data-testid="cli-work" inline={open}>
        {omitted > 0 && <Text type="supporting" color="secondary">이전 작업 {omitted}건은 기록 한도를 넘었어요.</Text>}
        {entries.length > 0 && <List density="compact" edge="flush" aria-label="작업 진행 순서">
            {entries.map((step, index) => {
                if (step.kind === "text") return <ListItem key={index} align="first-line" data-testid="cli-work-text"
                    label={<Markdown text={step.text} />} />;
                if (step.kind === "thinking") return <ListItem key={index} data-testid="cli-work-thinking"
                    label={<Text type="supporting" color="secondary">{active && !step.done && index === entries.length - 1 ? "생각 중…" : "생각함"}</Text>}
                    description={step.summary && <Markdown text={step.summary} />} />;
                const item = step.item;
                return <ListItem key={index} align="first-line" data-testid="cli-work-item"
                    label={<Text type="supporting">{detailedActivityLabel(item)}{item.program && <> · {item.program}</>}</Text>}
                    description={<>
                        {item.paths?.filter((path) => !item.edits?.some((edit) => edit.path === path))
                            .map((path, i) => <Text key={i} type="supporting" maxLines={1}>{path}</Text>)}
                        {item.edits?.map((edit, i) => <CliInlineEdit key={i} edit={edit} />)}
                        {(item.duration_ms != null || item.exit_code != null) && <Text display="block" type="supporting" color="secondary">
                            {[item.exit_code != null ? `종료 코드 ${item.exit_code}` : null,
                                item.duration_ms != null ? `${(item.duration_ms / 1000).toLocaleString("ko-KR", { maximumFractionDigits: 3 })}초` : null]
                                .filter(Boolean).join(" · ")}
                        </Text>}
                    </>}
                    endContent={<Text type="supporting" color="secondary" textWrap="nowrap">{activityStatus(item, active && index >= previous.length)}</Text>} />;
            })}
        </List>}
        {changes.length > 0 && <CliFileChanges changes={changes} />}
    </DetailDialog>;
}

export function AssistantResponse({ content, prior, live = false, showProgress = true, showCliActivity = false, progressOpen = live, progressActive = live, progressStart = 1 }: {
    content: ResponseContent; prior?: readonly ResponseContent[]; live?: boolean; showProgress?: boolean; showCliActivity?: boolean;
    progressOpen?: boolean; progressActive?: boolean; progressStart?: number;
}) {
    const { progress, answer: legacyAnswer } = foldResponseEntries(content, prior);
    const ordered = showCliActivity && [...(prior ?? NO_PRIOR), content].some((response) => response.cli_work || response.cli_file_changes?.length);
    const answer = ordered ? cliWorkAnswer(content, live) ?? legacyAnswer : legacyAnswer;
    const prefix = live ? "partial" : "msg";
    return <Stack gap={2} width="100%" maxWidth="100%">
        {!ordered && showProgress && progress.length > 0 && <DetailDialog key={`progress-${progressOpen}`} data-testid={`${prefix}-progress`}
            label="진행 설명" inline={progressOpen} title="진행 설명">
            <List density="compact" edge="flush" listStyle="decimal" start={progressStart} aria-label="진행 설명 순서">
                {progress.map(({ text, at }, index) => <ListItem key={index} align="first-line" data-testid="progress-step"
                    label={<Markdown text={text} />} endContent={!progressActive && at && <Text type="supporting" color="secondary">
                        <When at={at} absolute part="time" titlePart="datetime" />
                    </Text>} />)}
            </List>
        </DetailDialog>}
        {ordered ? <OrderedCliWork content={content} prior={prior ?? NO_PRIOR} open={progressOpen} active={progressActive} live={live} />
            : showCliActivity && <CliWork responses={[...(prior ?? NO_PRIOR), content]} open={progressOpen} active={progressActive} />}
        {answer && <Stack gap={1} width="100%" maxWidth="100%" data-testid={`${prefix}-answer`}>
            <Text display="block" type="supporting" color="secondary" data-ui="answer-label">{live ? "응답 중" : "답변"}</Text>
            <Markdown text={answer} />
        </Stack>}
    </Stack>;
}
