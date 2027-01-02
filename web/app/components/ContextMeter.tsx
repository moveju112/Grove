import { HoverCard } from "@astryxdesign/core/HoverCard";
import { Stack } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { useState } from "react";
import { UsageRing } from "./UsageRing";
import { ApiError, api } from "../api/client";
import type { ContextUsage } from "../api/generated";
import { Button } from "../design/Button";
import { useLive, useQuery } from "../state/store";
import { Icon } from "./icons";
import { contextMeterStyles as styles } from "./context-meter.stylex";
import { ServerActionButton } from "./pwa/ServerActionButton";

type Usage = {
    context_window: number | null;
    estimated_tokens: number;
    measured_input_tokens: number | null;
    basis: "measured" | "estimated" | "native";
    percent: number | null;
    tokens: number;
    reserve_tokens: number;
    available_tokens: number | null;
    auto_clear_minutes?: number;
};

/// 대화 context 사용량(실측/추정 구분)과 수동 압축.
export function ContextMeter({ sessionId, profileId, activeTurnId, busy, onError }: { sessionId: string; profileId: string | null; activeTurnId?: string; busy: boolean; onError: (m: string) => void }) {
    const q = useQuery<Usage>(`context:${sessionId}:${profileId ?? "-"}`, () =>
        api.get(`/sessions/${sessionId}/context${profileId ? `?profile_id=${profileId}` : ""}`),
    );
    const [working, setWorking] = useState(false);
    const live = useLive((state) => {
        const snapshot = state.partials[sessionId] as { turn_id: string; profile_id?: string; context_usage?: ContextUsage | null } | undefined;
        return activeTurnId && snapshot?.turn_id === activeTurnId && snapshot.profile_id === profileId ? snapshot.context_usage : undefined;
    });
    // Claude는 전체 한도를 턴이 끝날 때만 보고한다. 그 전에는 이미 알고 있는 한도로 계산한다.
    const liveWindow = live?.context_window ?? q.data?.context_window ?? null;
    const u = live?.tokens != null && q.data ? {
        ...q.data,
        basis: "native" as const,
        tokens: live.tokens,
        context_window: liveWindow,
        percent: liveWindow ? Math.round(live.tokens / liveWindow * 1000) / 10 : null,
        available_tokens: liveWindow === null ? null : liveWindow - live.tokens - q.data.reserve_tokens,
    } : q.data;
    if (!u) return null;
    const tokens = u.tokens;
    const short = u.available_tokens !== null && u.available_tokens < 0;
    const warning = short || (u.percent !== null && u.percent >= 80);
    const progress = u.percent === null ? null : Math.max(0, Math.min(100, u.percent));
    const label =
        u.percent !== null
            ? `${u.percent}% · ${tokens.toLocaleString()}/${u.context_window!.toLocaleString()}`
            : `${tokens.toLocaleString()} tokens`;
    const basisLabel = u.basis === "native" ? "CLI 보고값" : u.basis === "estimated" ? "추정" : "실측 기반";
    const compact = async () => {
        if (!profileId) return;
        setWorking(true);
        try {
            const r = await api.post<{ compacted: boolean; reason?: string }>(`/sessions/${sessionId}/compact`, { profile_id: profileId });
            if (!r.compacted) onError(r.reason ?? "압축할 내용이 없습니다");
        } catch (e) {
            onError(e instanceof ApiError ? e.message : "압축 실패");
        } finally {
            setWorking(false);
            q.reload();
        }
    };
    const stats = [
        ["전체 한도", u.context_window?.toLocaleString() ?? "미확인"],
        ["사용 중", tokens.toLocaleString()],
        ["입출력 예약", u.reserve_tokens.toLocaleString()],
    ];
    return (
        <HoverCard label="context 사용량" placement="above" alignment="end" touchTrigger="tap" xstyle={styles.card}
            content={<Stack xstyle={styles.content} data-testid="context-meter">
                <Stack direction="horizontal" justify="between" align="center">
                    <GroveText xstyle={styles.title}>컨텍스트</GroveText>
                    <GroveText color="secondary" xstyle={styles.caption}>{basisLabel}</GroveText>
                </Stack>
                <Stack direction="horizontal" align="center" xstyle={styles.body}>
                    <Stack align="center" justify="center" gap={0} xstyle={[styles.gauge, warning && styles.warning]}>
                        <UsageRing progress={progress} large />
                        <GroveText hasTabularNumbers color={warning ? "warning" : "primary"} xstyle={styles.percent}>
                            {u.percent === null ? "—" : `${u.percent}%`}
                        </GroveText>
                        <GroveText color="secondary" xstyle={styles.caption}>사용 중</GroveText>
                    </Stack>
                    <Stack gap={0} xstyle={styles.stats}>
                        {stats.map(([name, value]) => <Stack key={name} direction="horizontal" justify="between" align="center" gap={1}>
                            <GroveText color="secondary" xstyle={styles.name}>{name}</GroveText>
                            <GroveText hasTabularNumbers xstyle={styles.value}>{value}</GroveText>
                        </Stack>)}
                        <GroveText color="secondary" xstyle={styles.unit}>단위 · 토큰</GroveText>
                    </Stack>
                </Stack>
                {short && <GroveText type="supporting" color="warning" data-testid="context-short">여유 부족(압축 권장)</GroveText>}
                {!!u.auto_clear_minutes && <GroveText type="supporting" color="secondary">idle {u.auto_clear_minutes}분 뒤 다음 요청에서 이전 대화 요약</GroveText>}
                <ServerActionButton type="button" variant="secondary" width="100%" xstyle={styles.compress}
                    disabled={!profileId || busy || working} onClick={() => void compact()}>
                    <Icon name="compress" />{working ? "압축 중…" : "대화 압축"}
                </ServerActionButton>
            </Stack>}>
            <Button type="button" appearance="icon" aria-label="context 사용량"
                aria-description={`${label} · ${basisLabel}${u.context_window === null ? " · 컨텍스트 한도 미확인" : ""}`}
                xstyle={warning && styles.warning}>
                <UsageRing progress={progress} />
            </Button>
        </HoverCard>
    );
}
