import * as stylex from "@stylexjs/stylex";
import { Icon } from "../icons";
import { UsageRing } from "../UsageRing";
import { contextMeterStyles as meter } from "../context-meter.stylex";
import { progressStyles as styles } from "../panel-progress.stylex";
import { Stack as GroveStack } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Button as GroveButton } from "../../design/Button";
import { useState } from "react";
import { DetailDialog } from "../ui/Controls";
import { ApiError, api } from "../../api/client";
import type { MessagePage } from "../../api/generated";
import { requestFocus } from "../../state/focus";

export type CompactionRecord = {
    summary: string;
    auto: boolean;
    estimated_before?: number;
    estimated_after?: number;
    profile_id?: string;
    generation?: { profile_name: string; protocol: string; model: string };
    pricing?: { currency?: string; version?: string } | null;
    estimated_cost?: number | null;
    cost_status?: "estimated" | "missing_pricing" | "usage_unreported_or_zero";
    usage?: { input_tokens?: number; output_tokens?: number };
    source?: { from_seq: number; upto_seq: number; messages: number };
};

/** 범위 경계의 숫자를 메시지로 가정하지 않고, 보존된 실제 메시지를 조회한다. */
export async function focusCompactionSource(sessionId: string, source: NonNullable<CompactionRecord["source"]>, edge: "first" | "last") {
    const query = edge === "first" ? `after_seq=${source.from_seq}` : `before_seq=${source.upto_seq + 1}`;
    const page = await api.get<MessagePage>(`/sessions/${sessionId}/messages?limit=1&${query}`);
    const target = page.items.find((m) => m.seq > source.from_seq && m.seq <= source.upto_seq);
    if (!target) return false;
    requestFocus(sessionId, target.seq);
    return true;
}

export function CompactionDetails({ sessionId, record: r }: { sessionId: string; record: CompactionRecord }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const navigate = async (edge: "first" | "last") => {
        if (!r.source) return;
        setBusy(true);
        setError(null);
        try {
            if (!await focusCompactionSource(sessionId, r.source, edge)) setError("이 구간의 보존된 원문을 찾을 수 없어 이동할 수 없습니다.");
        } catch (e) {
            setError(e instanceof ApiError ? `원문 조회 실패: ${e.message}` : "원문 조회 실패. 이동하지 않았습니다.");
        } finally {
            setBusy(false);
        }
    };
    const usageKnown = r.usage?.input_tokens != null && r.usage?.output_tokens != null
        && r.usage.input_tokens > 0 && r.usage.output_tokens > 0;
    const costKnown = r.cost_status === "estimated" && r.estimated_cost != null && r.pricing?.currency;
    const { estimated_before: before, estimated_after: after } = r;
    const saved = before != null && after != null ? before - after : null;
    const percent = saved != null && before != null && before > 0 ? Math.round(Math.max(0, saved) / before * 100) : null;
    const mode = r.auto ? "자동 압축" : "수동 압축";
    const stats = [
        ["압축 전", before], ["압축 후", after], [saved != null && saved < 0 ? "증가" : "절약", saved == null ? null : Math.abs(saved)],
    ] as const;
    return <GroveStack gap={2} data-testid="msg-compaction">
        <DetailDialog surface="muted" label="대화 압축 기록" trigger={`이전 대화 요약(${mode})`}
            title={<>대화 압축 기록　<GroveText type="supporting" color="secondary">{mode}</GroveText></>}>
            <GroveStack gap={4} xstyle={styles.grow}>
                <GroveStack direction="horizontal" align="center" gap={4} data-testid="compaction-tokens">
                    <GroveStack align="center" justify="center" gap={0} xstyle={[meter.gauge, styles.gauge]}>
                        <UsageRing progress={percent} large />
                        <GroveText hasTabularNumbers xstyle={meter.percent}>{percent == null ? "—" : `${percent}%`}</GroveText>
                        <GroveText color="secondary" xstyle={meter.caption}>{percent == null ? "미확인" : "토큰 감소"}</GroveText>
                    </GroveStack>
                    <GroveStack gap={2} xstyle={styles.grow}>
                        {stats.map(([name, value], index) => <GroveStack key={name} direction="horizontal" justify="between" align="center" gap={1}
                            xstyle={index === 2 && styles.divider}>
                            <GroveText color="secondary" xstyle={meter.name}>{name}</GroveText>
                            <GroveText hasTabularNumbers xstyle={[meter.value, index === 2 && saved != null && saved > 0 && styles.success]}>
                                {value == null ? "미확인" : `약 ${value.toLocaleString("ko-KR")}`}
                            </GroveText>
                        </GroveStack>)}
                    </GroveStack>
                </GroveStack>
                <GroveStack gap={2} xstyle={styles.divider}>
                    <strong {...stylex.props(styles.title)}>이전 대화 요약</strong>
                    <GroveText as="div" display="block" xstyle={styles.summary}>{r.summary}</GroveText>
                    <GroveText type="supporting" color="secondary">모델에는 이 요약과 이후 대화만 보냅니다.</GroveText>
                </GroveStack>
                <GroveStack gap={2} xstyle={styles.divider}>
                    {r.generation ? <details {...stylex.props(styles.disclosure)} data-testid="compaction-model">
                        <summary {...stylex.props(styles.row)}>생성 모델
                            <span {...stylex.props(styles.detailValue)}>{r.generation.model} <Icon name="chevronDown" size={14} /></span>
                        </summary>
                        {r.generation.profile_name} · {r.generation.protocol} · 모델 {r.generation.model}
                    </details> : <GroveText type="supporting" color="secondary" data-testid="compaction-model">생성 당시 모델 정보 미기록</GroveText>}
                    <GroveStack direction="horizontal" justify="between" gap={2}>
                        <GroveText type="supporting" color="secondary">요약 토큰</GroveText>
                        <GroveText hasTabularNumbers xstyle={styles.end}>
                            {usageKnown ? `입력 ${r.usage!.input_tokens!.toLocaleString("ko-KR")} · 출력 ${r.usage!.output_tokens!.toLocaleString("ko-KR")}` : "미기록 또는 0(구분 불가)"}
                        </GroveText>
                    </GroveStack>
                    {costKnown ? <details {...stylex.props(styles.disclosure)} data-testid="compaction-cost">
                        <summary {...stylex.props(styles.row)}>추정 비용{" "}
                            <span {...stylex.props(styles.detailValue)}>
                                {r.estimated_cost!.toLocaleString("en-US", { maximumSignificantDigits: 8 })} {r.pricing!.currency} <Icon name="chevronDown" size={14} />
                            </span>
                        </summary>
                        생성 당시 가격표 version {r.pricing!.version ?? "미기록"} · 실제 청구액이 아닙니다.
                    </details> : <GroveText type="supporting" color="secondary" data-testid="compaction-cost">
                        {!r.generation ? "추정 비용: 기존 기록에 생성 당시 가격 기준 미기록"
                            : `추정 불가: ${!usageKnown ? "사용량 미보고 또는 0(구분 불가)" : ""}${!usageKnown && !r.pricing ? " · " : ""}${!r.pricing ? "가격 미기록" : ""}`}
                        {r.pricing && ` · 통화 ${r.pricing.currency ?? "미기록"} · 가격표 version ${r.pricing.version ?? "미기록"}`}
                    </GroveText>}
                </GroveStack>
                {r.source ? <GroveStack gap={2} xstyle={styles.divider} data-testid="compaction-source">
                    <GroveStack direction="horizontal" justify="between" wrap="wrap">
                        <strong>원문 {r.source.messages}개</strong>
                        <GroveText color="secondary">#{r.source.from_seq + 1} – #{r.source.upto_seq}</GroveText>
                    </GroveStack>
                    <GroveText type="supporting" color="secondary">원문은 화면 이력에 그대로 남습니다. 원문을 봐도 모델 context를 복원하지 않습니다.</GroveText>
                    <GroveStack direction="horizontal" gap={2} wrap="wrap">
                        <GroveButton variant="secondary" xstyle={[styles.grow, styles.action]} type="button" data-dialog-close disabled={busy} onClick={() => void navigate("first")}>원문 처음으로</GroveButton>
                        <GroveButton variant="secondary" xstyle={[styles.grow, styles.action]} type="button" data-dialog-close disabled={busy} onClick={() => void navigate("last")}>원문 끝으로</GroveButton>
                    </GroveStack>
                </GroveStack> : <GroveText type="supporting" color="secondary">원문 범위 미기록: 이동할 수 없습니다.</GroveText>}
            </GroveStack>
        </DetailDialog>
        {error && <GroveText color="error" role="alert">{error}</GroveText>}
    </GroveStack>;
}
