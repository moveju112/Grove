import { usePendingAction } from "../state/usePendingAction";
import { Stack as GroveStack } from "@astryxdesign/core/Stack";
import * as stylex from "@stylexjs/stylex";
import { progressStyles as styles } from "./panel-progress.stylex";
import { Icon } from "./icons";
import { useState } from "react";
import { ApiError, api } from "../api/client";
import { Panel } from "./ui/Controls";
import { useQuery } from "../state/store";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { useServerBlockReason } from "./pwa/lifecycle";
import { BooleanSelect } from "./BooleanSelect";
import { TextInput } from "../design/Fields";
import { Text } from "@astryxdesign/core/Text";

type Goal = { id: string; title: string; status: "pending" | "in_progress" | "done" | "cancelled"; revision: number };

/// 대화별 Goal 목록. 미완료 항목은 다음 요청에서 모델에 알려 줄 뿐, 자동으로 실행하지 않는다.
export function GoalsPanel({ sessionId, disabled }: { sessionId: string; disabled: boolean }) {
    const serverBlocked = useServerBlockReason();
    const q = useQuery<{ goals: Goal[] }>(`goals:${sessionId}`, () => api.get(`/sessions/${sessionId}/goals`));
    const [title, setTitle] = useState("");
    const [err, setErr] = useState<string | null>(null);
    // 저장 중에는 누른 값을 먼저 보여 준다. 실패하면 서버 값으로 돌아간다.
    const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
    const goals = q.data?.goals ?? [];
    const rows = goals.map((g) => ({
        ...g, status: optimistic[g.id] === undefined ? g.status : optimistic[g.id] ? "done" : "pending",
    }));
    const active = rows.filter((g) => g.status !== "cancelled");
    const doneCount = active.filter((g) => g.status === "done").length;
    const creation = usePendingAction();
    const act = async (f: () => Promise<unknown>) => {
        setErr(null);
        try {
            await f();
        } catch (e) {
            setErr(e instanceof ApiError ? (e.code === "revision_conflict" ? "다른 곳에서 먼저 바뀌었습니다. 최신 목록을 불러왔습니다" : e.message) : "Goal 변경 실패");
        }
        q.reload();
    };
    const move = (i: number) => {
        const ids = goals.map((g) => g.id);
        [ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!];
        void act(() => api.post(`/sessions/${sessionId}/goals/reorder`, { ids }));
    };
    return (
        <Panel data-testid="goals-panel" title={<span {...stylex.props(styles.heading)}>Goal
            {!!active.length && <span {...stylex.props(styles.count)}>남은 목표 {active.length - doneCount}개</span>}
        </span>}>
            {err && <Text as="p" display="block" type="inherit" color="error" role="alert">{err}</Text>}
            {active.length > 0 && <GroveStack gap={3} data-testid="goal-progress">
                <GroveStack direction="horizontal" align="center" justify="between">
                    <strong {...stylex.props(styles.number)}>{doneCount} / {active.length}</strong>
                    <Text color="secondary">{Math.round(doneCount / active.length * 100)}% 완료</Text>
                </GroveStack>
                <div aria-hidden="true" {...stylex.props(styles.segments)}>
                    {active.map((g) => <span key={g.id} {...stylex.props(styles.segment,
                        g.status === "done" && styles.done, g.status === "in_progress" && styles.active)} />)}
                </div>
            </GroveStack>}
            <GroveStack gap={0} role="list">
                {rows.map((g, i) => (
                    <div role="listitem" key={g.id} data-testid="goal" data-status={g.status} {...stylex.props(styles.goal)}>
                        <GroveStack align="center">
                            {i > 0 && !disabled && <ServerActionButton variant="secondary" appearance="icon" width={44} xstyle={styles.action} aria-label={`${g.title} 위로`} onClick={() => move(i)}>↑</ServerActionButton>}
                        </GroveStack>
                        <span aria-hidden="true" {...stylex.props(styles.rail)}>
                            <span {...stylex.props(styles.line, i === 0 && styles.first, i === rows.length - 1 && styles.last)} />
                            <span {...stylex.props(styles.dot, g.status === "done" && styles.checked, g.status === "in_progress" && styles.current)}>
                                {g.status === "done" && <Icon name="check" size={14} />}
                            </span>
                        </span>
                        <Text color={g.status === "done" ? "secondary" : "primary"} xstyle={[styles.grow, styles.title]}>{g.title}</Text>
                        <BooleanSelect label={g.title} hideLabel trueLabel="완료"
                            falseLabel={g.status === "in_progress" ? "진행 중" : g.status === "cancelled" ? "취소됨" : "미완료"}
                            value={g.status === "done"}
                            disabled={disabled || g.status === "cancelled" || !!serverBlocked}
                            onChange={(done) => {
                                setOptimistic((o) => ({ ...o, [g.id]: done }));
                                void act(() =>
                                    api.patch(`/sessions/${sessionId}/goals/${g.id}`, { expected_revision: g.revision, status: done ? "done" : "pending" }),
                                ).finally(() =>
                                    setOptimistic((o) => {
                                        const { [g.id]: _, ...rest } = o;
                                        return rest;
                                    }),
                                );
                            }}
                        />
                    </div>
                ))}
            </GroveStack>
            {!disabled && (
                <GroveStack as="form"
                    gap={1.5} direction="horizontal" align="center"
                    onSubmit={(e) => {
                        e.preventDefault();
                        void creation.run(() => act(async () => {
                            await api.post(`/sessions/${sessionId}/goals`, { title });
                            setTitle((current) => current === title ? "" : current);
                        }));
                    }}
                >
                    <TextInput size="md" label="새 Goal" isLabelHidden placeholder="할 일 추가" value={title} onChange={setTitle} />
                    <ServerActionButton type="submit" xstyle={styles.action} disabled={creation.busy || !title.trim()}>추가</ServerActionButton>
                </GroveStack>
            )}
        </Panel>
    );
}
