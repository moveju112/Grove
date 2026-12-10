import { Stack } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Button as GroveButton } from "../../design/Button";
import { useEffect, useLayoutEffect, useState } from "react";
import { api } from "../../api/client";
import type { Turn } from "../../api/generated";
import { usePaneVisible } from "../../state/paneVisibility";
import { useLive, useQuery } from "../../state/store";
import { elapsedMs, formatDuration, startTimingTimer, type TimingSample } from "./model";
import { useTimingEnabled } from "./preference";
import { Icon } from "../icons";

type Props = { sessionId: string; turn: Turn; showStatus?: boolean; compact?: boolean };
type Sample = TimingSample & { id: string; status: string; updated_at: string };
const ACTIVE = ["queued", "running", "awaiting_approval"];

// 끄거나 pane이 숨겨지면 조회 구독과 계산 timer 자체를 해제한다.
export function TurnTiming(props: Props) {
    const enabled = useTimingEnabled();
    const visible = usePaneVisible();
    return enabled && visible ? <EnabledTurnTiming key={props.turn.id} {...props} /> : null;
}

function EnabledTurnTiming({ sessionId, turn, showStatus = true, compact = false }: Props) {
    const connected = useLive((live) => live.status === "live");
    const q = useQuery<Sample>(`turns:${sessionId}:timing:${turn.id}`, async () => {
        const detail = await api.get<Omit<Sample, "receivedAt">>(`/turns/${turn.id}`);
        return { ...detail, receivedAt: performance.now() };
    });
    const [now, setNow] = useState(0);
    const [verifiedSince, setVerifiedSince] = useState(() => performance.now());
    // 목록에서 종료를 이미 확인했으면 아직 도착하지 않은 상세 응답으로 시간을 늘리지 않는다.
    const sample = q.data?.id === turn.id && !(q.data.timing.running && !ACTIVE.includes(turn.status)) ? q.data : undefined;
    const advance = !!sample?.timing.running && sample.receivedAt >= verifiedSince && connected && !q.error;

    useLayoutEffect(() => {
        // 재연결 전에 cache에 남은 표본으로 끊긴 동안의 시간을 추정하지 않는다.
        if (connected) setVerifiedSince(performance.now());
    }, [connected]);
    useEffect(() => {
        // 재연결·pane 복귀 때 cache의 진행 중 기록을 그대로 계속 늘리지 않는다.
        if (connected && q.data) q.reload();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connected, turn.id]);
    useEffect(() => startTimingTimer(advance, () => {
        const at = performance.now();
        setNow(at);
        // 이벤트 유실에도 서버 상태로 다시 맞춘다. 이미 진행 중인 조회와 겹치지 않는다.
        if (sample && at - sample.receivedAt >= 15_000 && !q.loading) q.reload();
        // reload/loading은 한 조회 표본 안에서 최신 값이 필요하므로 아래 effect를 갱신한다.
    }), [advance, sample, q.loading]); // eslint-disable-line react-hooks/exhaustive-deps

    const retry = q.error && connected ? <GroveButton variant="secondary" density="compact" onClick={q.reload}>시간 다시 확인</GroveButton> : null;
    if (!sample) return q.error ? <GroveText as="p" display="block" type="supporting" color="secondary" data-testid="turn-timing">턴 시간을 확인하지 못했습니다{retry}</GroveText> : null;
    const total = elapsedMs(sample, now, advance);
    return <><TimingSummary sample={sample} total={total} connected={connected && !q.error} showStatus={showStatus} compact={compact} />{retry}</>;
}

export function TimingSummary({ sample, total, connected, showStatus = true, compact = false }: {
    sample: Sample; total: number; connected: boolean; showStatus?: boolean; compact?: boolean;
}) {
    const status = showStatus ? STATUS[sample.status] ?? "" : "";
    const summary = <>
        {!compact && <Icon name="clock" size={14} />}
        {sample.timing.running ? compact ? "" : "경과 " : "소요 시간 "}{formatDuration(total)}{status}
        {sample.timing.running && !connected && " · 연결 끊김·마지막 확인 값"}
    </>;
    // 시간은 읽기만 하는 한 줄이다. 눌러 여는 상세 창은 두지 않는다.
    return <GroveText as="div" display="block" type="supporting" color="secondary" data-testid="turn-timing" data-elapsed-ms={Math.round(total)} data-running={sample.timing.running}>
        <Stack as="span" direction="horizontal" align="center" gap={1}>{summary}</Stack>
    </GroveText>;
}

const STATUS: Record<string, string> = {
    interrupted: " · 중단", cancelled: " · 취소", failed: " · 실패", awaiting_approval: " · 승인·답변 대기",
};
