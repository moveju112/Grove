import { useState, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import type { CliActivity, FileChangeRef } from "../api/generated";
import type { WorkFlowStyle } from "../state/chatDisplay";
import { Button } from "../design/Button";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { CliFileEdit, LineStats } from "./CliFileChanges";
import { Icon, type IconName } from "./icons";
import { Markdown } from "./Markdown";

export type FlowStep = { kind: "text" | "thinking"; text: string } | { kind: "edit"; item: CliActivity; label: string; status?: string };

/** 한꺼번에 보이는 파일 줄. 브랜치를 바꾼 작업처럼 수백 개가 바뀌어도 대화를 밀어내지 않는다. */
const FOLDED_FILES = 5;
const FLOW_FILES = 20;
const touch = { default: 36, "@media (pointer: coarse)": 44 };

const styles = stylex.create({
    rail: { paddingInlineStart: "var(--spacing-3)", borderInlineStartWidth: 2, borderInlineStartStyle: "solid", borderInlineStartColor: "var(--line-strong)" },
    thinking: { color: "var(--muted)", fontSize: "var(--font-size-sm)" },
    head: { height: "auto", minHeight: touch, paddingInline: 0, fontSize: 13, backgroundColor: "transparent" },
    card: { borderWidth: 1, borderStyle: "solid", borderColor: "var(--line-strong)", borderRadius: 16, paddingInline: "var(--spacing-3)", paddingBlock: 4, overflow: "hidden" },
    bar: { width: "100%", paddingInline: "var(--spacing-3)", borderRadius: 12, backgroundColor: "var(--raised)" },
    title: { fontWeight: 600 },
    end: { marginInlineStart: "auto", display: "inline-flex", alignItems: "center", gap: 4, color: "var(--muted)", flexShrink: 0 },
    count: { display: "inline-flex", alignItems: "center", gap: 4 },
    dot: { flexShrink: 0, width: 24, height: 24, borderRadius: "50%", backgroundColor: "var(--sel)", color: "var(--text-2)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1 },
    // 파일 줄은 누르는 높이만큼 크므로 점을 그 가운데에 맞춘다.
    dotEdit: { marginBlockStart: { default: 4, "@media (pointer: coarse)": 10 } },
    step: {
        position: "relative", minWidth: 0,
        ":not(:last-child)::before": { content: '""', position: "absolute", insetInlineStart: 11.5, insetBlockStart: 12, insetBlockEnd: -20, width: 1, backgroundColor: "var(--line-strong)" },
    },
    body: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
});

// 화면 밖으로 나간 메시지는 다시 그려진다. 펼친 과정이 접히며 읽던 자리가 밀리지 않게 기억한다.
const openFlows = new Set<string>();

function duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    return seconds < 1 ? "" : `${seconds >= 60 ? `${Math.floor(seconds / 60)}분 ` : ""}${seconds % 60}초`;
}

function FileRows({ changes, limit }: { changes: readonly FileChangeRef[]; limit: number }) {
    const [all, setAll] = useState(false);
    const shown = all ? changes : changes.slice(0, limit);
    return <>
        {shown.map((change) => <Stack key={change.id} gap={0} width="100%" maxWidth="100%" role="listitem" data-testid="cli-file-change">
            <CliFileEdit path={change.path} change={change} />
        </Stack>)}
        {shown.length < changes.length && <Button type="button" appearance="link" onClick={() => setAll(true)}>파일 {changes.length - shown.length}개 더 보기</Button>}
    </>;
}

function Edit({ step, changes }: { step: Extract<FlowStep, { kind: "edit" }>; changes: ReadonlyMap<string, FileChangeRef> }) {
    const { item, label, status } = step;
    const plain = item.paths?.filter((path) => !item.edits?.some((edit) => edit.path === path)) ?? [];
    if (!plain.length && !item.edits?.length) return <Text type="supporting">{label}{status && ` · ${status}`}</Text>;
    return <>
        {item.edits?.map((edit, index) => <CliFileEdit key={`edit-${index}`} path={edit.path} edit={edit} change={changes.get(edit.path)} status={status} />)}
        {/* 고치지 못한 파일에는 다른 단계가 만든 변경을 붙이지 않는다. */}
        {plain.map((path) => <CliFileEdit key={path} path={path} change={status ? undefined : changes.get(path)} status={status} />)}
    </>;
}

const DOT: Record<FlowStep["kind"], IconName> = { text: "chat", thinking: "thought", edit: "edit" };

function Flow({ steps, rest, changes, look }: {
    steps: readonly FlowStep[]; rest: readonly FileChangeRef[]; changes: ReadonlyMap<string, FileChangeRef>; look: WorkFlowStyle | "rail";
}) {
    const dotted = look === "steps";
    const row = (key: string | number, icon: IconName, testId: string | undefined, body: ReactNode) => dotted
        ? <Stack key={key} direction="horizontal" gap={2} width="100%" xstyle={styles.step} role="listitem" data-testid={testId}>
            <Stack as="span" gap={0} xstyle={[styles.dot, icon === DOT.edit && styles.dotEdit]} aria-hidden="true"><Icon name={icon} size={14} /></Stack>
            <Stack gap={1} xstyle={styles.body}>{body}</Stack>
        </Stack>
        : <Stack key={key} gap={1} width="100%" maxWidth="100%" role="listitem" data-testid={testId}>{body}</Stack>;
    return <Stack gap={dotted ? 3 : 2} width="100%" maxWidth="100%" xstyle={(look === "rail" || look === "summary") && styles.rail} role="list" aria-label="작업 진행 순서">
        {steps.map((step, index) => row(index, DOT[step.kind], step.kind === "edit" ? "cli-work-item" : `cli-work-${step.kind}`,
            step.kind === "edit" ? <Edit step={step} changes={changes} />
                : step.kind === "thinking" ? <Stack gap={0} xstyle={styles.thinking}><Markdown text={step.text} /></Stack> : <Markdown text={step.text} />))}
        {/* 명령으로 고친 파일은 어느 단계에서 바뀌었는지 알 수 없어 끝에 모은다. */}
        {rest.length > 0 && <FileRows changes={rest} limit={FLOW_FILES} />}
    </Stack>;
}

/// 생각·진행 글·코드 수정의 흐름. 실행 중(open)에는 그대로 펼치고, 끝나면 데몬에서 고른 모양으로 접어 그 자리에서 편다.
export function WorkFlow({ steps, changes: refs, ms, open, look = "files", flowId }: {
    steps: readonly FlowStep[]; changes: readonly FileChangeRef[]; ms: number; open: boolean; look?: WorkFlowStyle; flowId?: string;
}) {
    const [unfolded, setUnfolded] = useState(() => !!flowId && openFlows.has(flowId));
    const changes = new Map(refs.map((change) => [change.path, change]));
    if (!steps.length && !changes.size) return null;
    const edits = steps.filter((step) => step.kind === "edit");
    const shown = new Set(edits.flatMap(({ item }) => [...item.paths ?? [], ...(item.edits ?? []).map((edit) => edit.path)]));
    const rest = [...changes.values()].filter((change) => !shown.has(change.path));
    const flow = (style: WorkFlowStyle | "rail") => <Flow steps={steps} rest={rest} changes={changes} look={style} />;
    if (open) return <Stack gap={1} width="100%" maxWidth="100%" data-testid="cli-work">{flow(look === "steps" ? "steps" : "rail")}</Stack>;

    const toggle = () => {
        if (flowId) { if (unfolded) openFlows.delete(flowId); else openFlows.add(flowId); }
        setUnfolded(!unfolded);
    };
    // 기록된 최종 변경이 없으면(큰 프로젝트 등) CLI가 알려 준 수정만 센다.
    const files = changes.size || new Set(edits.flatMap(({ item }) => (item.edits ?? []).map((edit) => edit.path))).size;
    const counted = [...changes.values()].every((change) => change.added !== undefined);
    const sum = (key: "added" | "removed") => [...changes.values()].reduce((total, change) => total + (change[key] ?? 0), 0);
    const stats = changes.size > 0 && counted ? <LineStats added={sum("added")} removed={sum("removed")} /> : null;
    const time = duration(ms);
    // 고친 파일이 없으면 빈 카드 대신 한 줄로 둔다.
    const style = look === "files" && !changes.size ? "summary" : look;
    const summary = [time && `${time} 작업`, files > 0 && `파일 ${files}개 수정`].filter(Boolean).join(" · ") || "작업 과정";
    const thoughts = steps.filter((step) => step.kind === "thinking").length;
    const chevron = <Icon name={unfolded ? "chevronDown" : "chevronRight"} size={14} />;
    const head = style === "files" ? <>
        <Text type="inherit" color="inherit" xstyle={styles.title}>{`파일 ${files}개 수정`}</Text>{stats}
        <Text type="inherit" color="inherit" xstyle={styles.end}>과정 {chevron}</Text>
    </> : style === "steps" ? <>
        {thoughts > 0 && <Text type="inherit" color="inherit" xstyle={styles.count}><Icon name="thought" size={15} />생각 {thoughts}</Text>}
        {files > 0 && <Text type="inherit" color="inherit" xstyle={styles.count}><Icon name="edit" size={15} />수정 {files}</Text>}
        {time ? <Text type="inherit" color="secondary">{time}</Text> : !thoughts && !files && <Text type="inherit" color="inherit">작업 과정</Text>}
        <Text type="inherit" color="inherit" xstyle={styles.end}>{chevron}</Text>
    </> : <><Text type="inherit" color="secondary">{summary}</Text>{chevron}</>;
    return <Stack gap={style === "files" ? 0 : 2} width="100%" maxWidth="100%" align="start" xstyle={style === "files" && styles.card} data-testid="cli-work" data-look={style}>
        <Button type="button" appearance={style === "summary" ? "disclosure" : "navigation"} xstyle={[styles.head, style === "steps" && styles.bar]}
            aria-expanded={unfolded} aria-label={`작업 과정 · ${summary}`} onClick={toggle}>{head}</Button>
        {unfolded ? flow(style) : style === "files" && <Stack gap={0} width="100%" role="list" aria-label="고친 파일"><FileRows changes={[...changes.values()]} limit={FOLDED_FILES} /></Stack>}
    </Stack>;
}
