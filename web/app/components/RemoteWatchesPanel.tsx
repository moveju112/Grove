import { usePendingAction } from "../state/usePendingAction";
import { Stack } from "@astryxdesign/core/Stack";
import * as stylex from "@stylexjs/stylex";
import { progressStyles as styles } from "./panel-progress.stylex";
import { Button } from "../design/Button";
import { Icon } from "./icons";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Fragment, useState } from "react";
import { Panel } from "./ui/Controls";
import { ApiError, api } from "../api/client";
import type { Notification, RemoteWatch } from "../api/generated";
import { useQuery } from "../state/store";
import { When } from "./When";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { TextInput, DraftInput } from "../design/Fields";

const STATUS: Record<string, string> = {
    watching: "감시 중",
    succeeded: "원격 성공",
    failed: "원격 실패",
    timed_out: "감시 시간 초과(결과 불명)",
    cancelled: "감시 취소됨",
    stopped: "감시 중단(설정 확인 필요)",
};

/// 원격 job 상태와 알림 단계를 따로 적는다(EXEC-017). 알림 저장은 앱 전달·열람과 다르다.
function NoticeSteps({ note }: { note?: Notification }) {
    if (!note) return <GroveText type="supporting" color="secondary" data-testid="remote-watch-notice">알림 없음</GroveText>;
    const steps = [
        { label: "알림 저장됨", confirmed: true },
        { label: note.delivered_at ? "앱 전달 확인" : "앱 전달 미확인", confirmed: !!note.delivered_at },
        { label: note.read_at ? "읽음" : "미열람", confirmed: !!note.read_at },
    ];
    return <Stack direction="horizontal" align="center" gap={1} xstyle={styles.divider} data-testid="remote-watch-notice">
        {steps.map(({ label, confirmed }, i) => <Fragment key={label}>
            {i > 0 && <span {...stylex.props(styles.connector)} />}
            <span {...stylex.props(styles.step)}>
                <span aria-hidden="true" {...stylex.props(styles.dot, confirmed && styles.checked)}>{confirmed && <Icon name="check" size={14} />}</span>
                {label}
            </span>
        </Fragment>)}
    </Stack>;
}

/// 원격 job 완료 감시(EXEC-014~017). 정확한 HTTPS URL을 GET으로만 조회한다.
export function RemoteWatchesPanel({ sessionId, disabled }: { sessionId: string; disabled: boolean }) {
    const q = useQuery<RemoteWatch[]>(`remote-watches:${sessionId}`, () => api.get(`/sessions/${sessionId}/remote-watches`));
    const notes = useQuery<{ items: Notification[] }>("notifications", () => api.get("/notifications?limit=30"));
    const [err, setErr] = useState<string | null>(null);
    const [form, setForm] = useState({ title: "", url: "", pointer: "/status", success: "success", failure: "failure", interval: "60", timeout: "60" });
    const watches = q.data ?? [];
    const [adding, setAdding] = useState(false);
    const metrics = [
        { status: "watching", label: "감시 중", tone: styles.running },
        { status: "succeeded", label: "성공", tone: styles.success },
        { status: "failed", label: "실패", tone: styles.failure },
    ];
    const creation = usePendingAction();
    const act = async (f: () => Promise<unknown>) => {
        setErr(null);
        try {
            await f();
        } catch (e) {
            setErr(e instanceof ApiError ? e.message : "원격 감시 요청 실패");
        }
        q.reload();
    };
    const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
    return (
        <Panel data-testid="remote-watches" title={<span {...stylex.props(styles.heading)}>원격 작업 감시
            {watches.length > 0 && <span {...stylex.props(styles.count)}>전체 {watches.length}개</span>}
        </span>}>
            {err && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{err}</GroveText>}
            {watches.length > 0 && <Stack direction="horizontal" gap={2} xstyle={styles.card} data-testid="watch-counts">
                {metrics.map(({ status, label, tone }, i) => <Stack gap={1} key={status} xstyle={[styles.metric, i > 0 && styles.separate]}>
                    <GroveText color="secondary" type="supporting">{label}</GroveText>
                    <strong {...stylex.props(styles.value, tone)}>{watches.filter((w) => w.status === status).length}</strong>
                </Stack>)}
            </Stack>}
            {watches.map((w) => {
                const note = notes.data?.items.find((x) => x.id === w.notification_id);
                return <Stack key={w.id} data-testid="remote-watch" data-status={w.status} gap={3} xstyle={styles.card}>
                    <Stack gap={1}>
                        <Stack direction="horizontal" align="center" justify="between" gap={2} wrap="wrap">
                            <strong {...stylex.props(styles.title)}>{w.title}</strong>
                            <strong {...stylex.props(metrics.find((m) => m.status === w.status)?.tone)}>{STATUS[w.status] ?? w.status}</strong>
                        </Stack>
                        <Stack direction="horizontal" justify="between" wrap="wrap" gap={1}>
                            <GroveText type="supporting" color="secondary">원격 상태 {w.remote_value ?? "아직 없음"} · 확인 {w.checks}회</GroveText>
                            {w.last_checked_at && <GroveText type="supporting" color="secondary">마지막 확인 <When at={w.last_checked_at} part="minute" titlePart="datetime" /></GroveText>}
                        </Stack>
                        {w.last_error && <GroveText type="supporting" color="error">{w.last_error.message}</GroveText>}
                        {w.task_id && <GroveText type="supporting" color="secondary">연결된 로컬 명령의 결과는 작업 목록에서 따로 봅니다</GroveText>}
                        <details {...stylex.props(styles.disclosure)}><summary>상태 URL</summary>{w.url}</details>
                    </Stack>
                    {w.finished_at && <NoticeSteps note={note} />}
                    {w.status === "watching" && !disabled && <Stack gap={2}>
                        <Stack direction="horizontal" gap={2}>
                            <ServerActionButton variant="secondary" xstyle={[styles.metric, styles.action]} onClick={() => void act(() => api.post(`/remote-watches/${w.id}/check`, { expected_revision: w.revision }))}>
                                지금 확인
                            </ServerActionButton>
                            <ServerActionButton variant="secondary" xstyle={[styles.metric, styles.action]} aria-label="감시 취소(원격 작업은 계속)"
                                onClick={() => void act(() => api.post(`/remote-watches/${w.id}/cancel`, { expected_revision: w.revision }))}>
                                감시 취소
                            </ServerActionButton>
                        </Stack>
                        <GroveText type="supporting" color="secondary">감시를 취소해도 원격 작업은 계속됩니다.</GroveText>
                    </Stack>}
                </Stack>;
            })}
            {!disabled && <Button type="button" xstyle={styles.action} aria-expanded={adding} variant={adding ? "secondary" : "primary"} onClick={() => setAdding(!adding)}>
                {!adding && <Icon name="plus" />}{adding ? "입력 접기" : "새 감시 추가"}
            </Button>}
            {!disabled && adding && (
                <Stack as="form" gap={3}
                    onSubmit={(e) => {
                        e.preventDefault();
                        void creation.run(() => act(async () => {
                            await api.post(`/sessions/${sessionId}/remote-watches`, {
                                title: form.title,
                                url: form.url,
                                status_pointer: form.pointer,
                                success_values: split(form.success),
                                failure_values: split(form.failure),
                                interval_secs: Number(form.interval),
                                timeout_mins: Number(form.timeout),
                            });
                            setAdding(false);
                            setForm((current) => current === form ? { ...form, title: "", url: "" } : current);
                        }));
                    }}
                >
                    <TextInput label="감시 이름" placeholder="이름" value={form.title} onChange={(value) => setForm({ ...form, title: value })} />
                    <TextInput label="상태 URL" placeholder="https://…" value={form.url} onChange={(value) => setForm({ ...form, url: value })} />
                    <TextInput label="상태 위치(JSON pointer)" value={form.pointer} onChange={(value) => setForm({ ...form, pointer: value })} />
                    <TextInput label="성공 값(쉼표 구분)" value={form.success} onChange={(value) => setForm({ ...form, success: value })} />
                    <TextInput label="실패 값(쉼표 구분)" value={form.failure} onChange={(value) => setForm({ ...form, failure: value })} />
                    <DraftInput label="확인 간격(초)" type="number" min={10} max={3600} value={form.interval} onChange={(value) => setForm({ ...form, interval: value })} />
                    <DraftInput label="감시 시간(분)" type="number" min={1} value={form.timeout} onChange={(value) => setForm({ ...form, timeout: value })} />
                    <ServerActionButton type="submit" disabled={creation.busy || !form.title.trim() || !form.url.trim()}>감시 시작</ServerActionButton>
                </Stack>
            )}
        </Panel>
    );
}
