import { Stack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { List, ListItem } from "@astryxdesign/core/List";
import type { CliActivity } from "../api/generated";
import { DetailDialog } from "./ui/Controls";
import { Markdown } from "./Markdown";
import { When } from "./When";

export type ResponseContent = {
    text?: string;
    response_parts?: string[];
    response_part_times?: (string | null)[];
    response_steers?: [followupId: string, partsBefore: number][];
    tool_calls?: unknown[];
    pending_work?: unknown;
    cli_activity?: CliActivity[];
    cli_activity_omitted?: number;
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
const STATUS_LABEL: Readonly<Record<string, string>> = { completed: "완료", failed: "실패", denied: "거부됨", declined: "거부됨" };

function activityLabel(item: CliActivity) {
    if (item.kind === "command" && item.action && Object.hasOwn(COMMAND_LABEL, item.action)) return COMMAND_LABEL[item.action];
    return Object.hasOwn(TOOL_LABEL, item.name) ? TOOL_LABEL[item.name] : item.name;
}

function activityStatus(item: CliActivity, active: boolean) {
    if (item.status === "running" || item.status === "in_progress") return active ? "진행 중" : "결과 미확인";
    if (item.kind === "denied") return STATUS_LABEL.denied;
    return item.status && Object.hasOwn(STATUS_LABEL, item.status) ? STATUS_LABEL[item.status] : undefined;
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

export function AssistantResponse({ content, prior, live = false, showProgress = true, showCliActivity = false, progressOpen = live, progressActive = live, progressStart = 1 }: {
    content: ResponseContent; prior?: readonly ResponseContent[]; live?: boolean; showProgress?: boolean; showCliActivity?: boolean;
    progressOpen?: boolean; progressActive?: boolean; progressStart?: number;
}) {
    const { progress, answer } = foldResponseEntries(content, prior);
    const prefix = live ? "partial" : "msg";
    return <Stack gap={2} width="100%" maxWidth="100%">
        {showProgress && progress.length > 0 && <DetailDialog key={`progress-${progressOpen}`} data-testid={`${prefix}-progress`}
            label="진행 설명" inline={progressOpen} title="진행 설명">
            <List density="compact" edge="flush" listStyle="decimal" start={progressStart} aria-label="진행 설명 순서">
                {progress.map(({ text, at }, index) => <ListItem key={index} align="first-line" data-testid="progress-step"
                    label={<Markdown text={text} />} endContent={!progressActive && at && <Text type="supporting" color="secondary">
                        <When at={at} absolute part="time" titlePart="datetime" />
                    </Text>} />)}
            </List>
        </DetailDialog>}
        {showCliActivity && <CliWork responses={[...(prior ?? NO_PRIOR), content]} open={progressOpen} active={progressActive} />}
        {answer && <Stack gap={1} width="100%" maxWidth="100%" data-testid={`${prefix}-answer`}>
            <Text display="block" type="supporting" color="secondary">{live ? "응답 중" : "답변"}</Text>
            <Markdown text={answer} />
        </Stack>}
    </Stack>;
}
