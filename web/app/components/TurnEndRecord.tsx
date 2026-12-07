import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Stack } from "@astryxdesign/core/Stack";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { Turn } from "../api/generated";
import { Button } from "../design/Button";
import { CodeBlock } from "../design/CodeBlock";
import { contentStyles } from "../design/content.stylex";
import { usePrefs } from "../state/device";
import { useLive } from "../state/store";
import { timelineTime } from "../state/time";
import { CreationDialog } from "./create/CreationDialog";
import { Icon } from "./icons";
import { turnEndStyles as styles } from "./turn-end-record.stylex";

type EndScope = {
    steps: number;
    tool_calls: Record<string, number>;
    running_tasks: { id: string; command: string }[];
    running_agents?: { id: string; agent_id: string; child_session_id: string }[];
};

export type EndErrorData = {
    code?: string; message?: string; at?: string; last_progress_at?: string;
    budget?: { max_minutes?: number };
    settings?: { provider_timeout_secs?: number };
    provider_stream?: { event: string; code?: string; incomplete_reason?: string };
    scope?: EndScope;
};

const titles: Record<string, string> = {
    failed: "요청이 실패했어요",
    interrupted: "요청이 중단됐어요",
    cancelled: "요청이 취소됐어요",
};

const label = "요청 종료 기록";

/// 실패 카드와 대화의 종료 구분선이 같은 기록을 연다.
export function TurnEndRecord({ status, error, compact = false, evidence }: {
    status: string; error: EndErrorData; compact?: boolean; evidence?: Turn["evidence"];
}) {
    const [open, setOpen] = useState(false);
    return <Stack gap={0} align="start" data-testid={compact ? "msg-turn-ended" : undefined}>
        <Button type="button" appearance="link" aria-label={compact ? undefined : label} aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {compact ? <>오류 상세<Icon name="expand" size={14} /></> : "상세"}
        </Button>
        {open && <CreationDialog label={label} onClose={() => setOpen(false)}
            width="min(552px, calc(100vw - var(--spacing-8) - var(--spacing-2)))" padding={0} xstyle={styles.dialog}>
            <EndRecordContent status={status} error={error} evidence={evidence} onClose={() => setOpen(false)} />
        </CreationDialog>}
    </Stack>;
}

function EndRecordContent({ status, error: e, evidence, onClose }: {
    status: string; error: EndErrorData; evidence?: Turn["evidence"]; onClose: () => void;
}) {
    const prefs = usePrefs("clock", "timeStyle");
    const timeZone = useLive((live) => live.serverTimeZone ?? "UTC");
    const progress = e.last_progress_at ? timelineTime(e.last_progress_at, prefs, timeZone) : null;
    const ended = e.at ? timelineTime(e.at, prefs, timeZone) : null;
    const day = progress?.day && ended?.day && progress.day !== ended.day ? "" : ended?.day || progress?.day;
    const userStopped = status === "cancelled" && e.code === "user_stop";
    const title = userStopped ? "사용자가 요청을 중지했어요" : titles[status] ?? "요청이 종료됐어요";
    const hasDiagnostics = e.budget?.max_minutes != null || e.provider_stream || e.settings?.provider_timeout_secs != null;
    return <Stack gap={0}>
        <Stack as="header" direction="horizontal" justify="between" align="start" gap={3}
            paddingBlockStart={6} paddingBlockEnd={5} xstyle={styles.header}>
            <Stack gap={1} xstyle={contentStyles.plainText}>
                <Heading level={2} xstyle={styles.title}>{title}</Heading>
                {!userStopped && e.message && <Text color="secondary">{e.message}</Text>}
                {e.scope && <Text color="secondary">최종 답변이 생성되지 않았어요.</Text>}
            </Stack>
            <Button type="button" appearance="icon" density="touch" aria-label="닫기" width={44} xstyle={styles.close} onClick={onClose}>
                <Icon name="close" size={16} />
            </Button>
        </Stack>
        <Stack as="section" gap={4} paddingBlock={5} aria-label="진행 기록" xstyle={styles.section}>
            <Stack direction="horizontal" justify="between" gap={2} xstyle={styles.baseline}>
                <Heading level={3} type="panel" weight="semibold">진행 기록</Heading>
                {day && <Text color="secondary" justify="end" hasTabularNumbers xstyle={styles.date}>{day}</Text>}
            </Stack>
            <Stack as="ol" gap={0} role="list" xstyle={styles.timeline}>
                {progress && e.last_progress_at && <Stack as="li" gap={0} minHeight="1.875rem" xstyle={styles.row}>
                    <time dateTime={e.last_progress_at} title={e.last_progress_at} {...stylex.props(styles.clock)}>
                        {!day && progress.day && <Text display="block" type="supporting" color="secondary">{progress.day}</Text>}
                        {progress.time}
                    </time>
                    <Stack gap={0} aria-hidden="true" xstyle={[styles.marker, styles.progress]} />
                    <Stack direction="horizontal" wrap="wrap" gap={2} xstyle={styles.baseline}>
                        <Text weight="semibold">마지막 진행</Text>
                        {e.scope && <Text xstyle={styles.rowDetail} data-testid="end-scope">모델 응답 {e.scope.steps}단계</Text>}
                    </Stack>
                </Stack>}
                <Stack as="li" gap={0} minHeight="1.875rem" xstyle={styles.row}>
                    {ended && e.at ? <time dateTime={e.at} title={e.at} {...stylex.props(styles.clock)}>
                        {!day && ended.day && <Text display="block" type="supporting" color="secondary">{ended.day}</Text>}
                        {ended.time}
                    </time> : <Text xstyle={styles.clock} color="secondary">기록 없음</Text>}
                    <Stack gap={0} aria-hidden="true" xstyle={[styles.marker, styles.end]} />
                    <Stack gap={0.5}>
                        <Text weight="semibold">요청 종료</Text>
                        {!progress && e.scope && <Text xstyle={styles.rowDetail} data-testid="end-scope">모델 응답 {e.scope.steps}단계</Text>}
                        <Stack direction="horizontal" wrap="wrap" gap={3} xstyle={styles.codes}>
                            <Text type="inherit">상태 <code {...stylex.props(styles.code)}>{status}</code></Text>
                            {e.code && <Text type="inherit">코드 <code {...stylex.props(styles.code)}>{e.code}</code></Text>}
                        </Stack>
                    </Stack>
                </Stack>
            </Stack>
            {hasDiagnostics && <Stack gap={1} xstyle={contentStyles.plainText}>
                {e.budget?.max_minutes != null && <Text>적용 예산: {e.budget.max_minutes}분</Text>}
                {e.provider_stream && <Text>Codex 이벤트: <code>{e.provider_stream.event}</code></Text>}
                {e.provider_stream?.code && <Text>Codex 오류 코드: <code>{e.provider_stream.code}</code></Text>}
                {e.provider_stream?.incomplete_reason && <Text>미완료 사유: <code>{e.provider_stream.incomplete_reason}</code></Text>}
                {e.settings?.provider_timeout_secs != null && <Text>모델 응답 대기 한도: {e.settings.provider_timeout_secs}초 (설정 › 모델·키 › 모델 프로필 › 상세 설정에서 변경)</Text>}
            </Stack>}
            {e.scope && <EndScopeWarnings scope={e.scope} />}
            {evidence && "corrupt" in evidence && <Text>손상된 중단 시점 기록({evidence.kind})은 표시할 수 없으며 원본은 보존합니다.</Text>}
            {evidence && !("corrupt" in evidence) && hasEvidenceText(evidence) && <Stack gap={1} data-testid="turn-evidence">
                <Text weight="semibold">확정되지 않은 응답 · {evidence.text_chars}자</Text>
                <EvidenceText e={evidence} />
            </Stack>}
        </Stack>
        {e.scope && <Stack as="footer" gap={0} paddingBlock={4} xstyle={styles.footer}>
            <Text color="inherit">입력창에서 같은 요청이나 새 메시지를 보낼 수 있어요.</Text>
        </Stack>}
    </Stack>;
}

export function EndScopeWarnings({ scope }: { scope: EndScope }) {
    const unknown = (scope.tool_calls?.unknown ?? 0) + (scope.tool_calls?.running ?? 0);
    const tasks = scope.running_tasks ?? [];
    const agents = scope.running_agents ?? [];
    if (!unknown && !tasks.length && !agents.length) return null;
    return <Stack gap={1} xstyle={contentStyles.plainText}>
        {tasks.length > 0 && <Text type="supporting">아직 실행 중인 작업이 {tasks.length}개 있어요. 작업 목록에서 확인하거나 취소할 수 있어요.</Text>}
        {agents.length > 0 && <Text type="supporting">미완료 자식 작업 {agents.length}개: {agents.map((a) => <code key={a.id}>{a.agent_id} </code>)} — 자식 목록에서 확인할 수 있습니다</Text>}
        {unknown > 0 && <Text type="supporting">결과가 확정되지 않은 작업을 먼저 확인하세요.</Text>}
    </Stack>;
}

export function hasEvidenceText(e: NonNullable<Turn["evidence"]>) {
    return !("corrupt" in e) && (e.text_chars > 0 || e.truncated);
}

export function EvidenceText({ e }: { e: Extract<NonNullable<Turn["evidence"]>, { text: string }> }) {
    return <>
        {e.truncated && <Text type="supporting" color="secondary">앞부분만 보존했어요.</Text>}
        <CodeBlock code={e.text} maxHeight="12em" />
    </>;
}
