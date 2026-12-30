import { Skeleton } from "../../design/Skeleton";
import { Grid } from "@astryxdesign/core/Grid";
import { Link } from "@astryxdesign/core/Link";
import { Stack } from "@astryxdesign/core/Stack";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { useEffect, useState, type ReactNode } from "react";
import { api, isTransportError } from "../../api/client";
import type { AccountUsageReport } from "../../api/generated";
import { HintText } from "../../design/HintText";
import { Button } from "../../design/Button";
import { usePrefs } from "../../state/device";
import { absoluteTime } from "../../state/time";
import { revalidateQuery, subscribeQuery, useQuery } from "../../state/store";
import { usePageVisible, usePaneVisible } from "../../state/paneVisibility";
import { dockStyles } from "./dock.stylex";
import { usageStyles } from "./usage.stylex";
import { railStyles } from "./rail.stylex";
import { dashboardStyles } from "../usage/dashboard.stylex";
import { providerName } from "../usage/dashboardModel";
import { ProviderMark } from "../usage/ProviderMark";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";

const statuses: Record<string, string> = {
    unsupported: "한도 조회 미지원",
    authentication_required: "인증 필요",
    unavailable: "조회 실패",
    rate_limited: "조회 제한",
};

const accounts = [
    { protocol: "claude_code", name: "Claude" },
    { protocol: "codex_cli", name: "Codex" },
] as const;
const periods = ["5시간", "주간"] as const;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// 한도 기간의 길이. 바 위 눈금은 이 기간 중 지난 시간의 위치다.
const windows: Record<(typeof periods)[number], number> = { "5시간": 5 * HOUR, "주간": 7 * DAY };

/** 초기화까지 남은 시간을 큰 두 단위로 줄여 표시한다. */
export function remainingTime(ms: number): string {
    if (ms < HOUR) return `${Math.max(1, Math.ceil(ms / MINUTE))}분`;
    const [big, unit, small, smallUnit] = ms < DAY
        ? [Math.floor(ms / HOUR), "시간", Math.floor(ms % HOUR / MINUTE), "분"]
        : [Math.floor(ms / DAY), "일", Math.floor(ms % DAY / HOUR), "시간"];
    return small > 0 ? `${big}${unit} ${small}${smallUnit}` : `${big}${unit}`;
}

/** 사용률을 줄여 표시한다. 다 쓰지 않은 한도를 100%로, 쓰기 시작한 한도를 0%로 반올림하지 않는다. 접은 사이드바의 좁은 칸(compact)은 같은 규칙으로 정수까지만 쓴다. */
function usedText(used: number, compact = false): string {
    if (compact) return used > 0 && used < 1 ? "<1%" : used > 99 && used < 100 ? ">99%" : `${Math.round(used)}%`;
    return used > 0 && used < 0.1 ? "<0.1%" : used > 99.9 && used < 100 ? ">99.9%"
        : `${used.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
}

type ConnectedAccount = ReturnType<typeof connectedAccounts>[number];

/** 한 기간의 공용 한도. 요금제에 없는 기간은 null이고, 초기화 시각이 지난 값은 expired로 알린다. */
function periodUse(account: ConnectedAccount, period: (typeof periods)[number], now: number) {
    const limit = account.limits.find((limit) => limit.label === period);
    const remaining = limit?.remaining_percent ?? null;
    if (!limit || remaining === null) return null;
    return { limit, used: Math.max(0, Math.min(100, 100 - remaining)), expired: limit.resets_at != null && Date.parse(limit.resets_at) <= now };
}

/** 요약에 표시할 연결 계정. 공용 5시간·주간 한도가 하나도 없는 계정은 빈 줄로 남기지 않는다. */
export function connectedAccounts(report: AccountUsageReport) {
    return accounts.flatMap(({ protocol, name }) => {
        const account = report.accounts.find((account) => account.protocol === protocol);
        return account && (account.status !== "available" || periods.some((period) => account.limits.some((limit) =>
            limit.label === period && limit.remaining_percent !== null))) ? [{ ...account, name }] : [];
    });
}

function UsageSummaryPlaceholder({ dock = false }: { dock?: boolean }) {
    const line = dock ? 16 : 13;
    return <Stack as="section" gap={0.5} xstyle={[usageStyles.summary, dock && dockStyles.usageSummary]}
        aria-label="사용 한도" aria-busy="true" data-testid="sidebar-usage">
        <VisuallyHidden role="status">사용량 불러오는 중</VisuallyHidden>
        {accounts.map(({ protocol }, index) => <Grid key={protocol} columns={2} gap={2} aria-hidden="true"
            xstyle={[usageStyles.limits, dock ? dockStyles.usageAccount : index > 0 && usageStyles.divided]}>
            {periods.map((period) => <Stack key={period} gap={0.5}>
                <Stack direction="horizontal" justify="between" align="center" height={line}>
                    <Skeleton width="42%" height={9} radius={1} />
                    <Skeleton width="24%" height={9} radius={1} />
                </Stack>
                <Skeleton height={6} radius="rounded" />
                <Stack height={line} justify="center"><Skeleton width="60%" height={8} radius={1} /></Stack>
            </Stack>)}
        </Grid>)}
    </Stack>;
}

/** 연결된 Claude·Codex의 공용 5시간·주간 사용률을 계정마다 한 줄로 표시하고, 모델 전용 주간 한도는 주간 막대 아래 얇은 막대로만 덧붙인다. */
export function UsageSummary({ report, failed = false, now = Date.now(), dock = false, onAuthenticate, onOpen }: {
    report: AccountUsageReport; failed?: boolean; now?: number; dock?: boolean; onAuthenticate?: (protocol: string) => void; onOpen?: () => void;
}) {
    const prefs = usePrefs();
    const connected = connectedAccounts(report);
    if (connected.length === 0) return null;
    return <Stack as="section" gap={0.5}
        aria-label="사용 한도" data-testid="sidebar-usage" xstyle={[usageStyles.summary, dock && dockStyles.usageSummary, onOpen && usageStyles.opens]}
        // 요약을 누르면 서버 전체 사용량 창을 연다. 키보드는 상단 사용량 버튼을 쓰고, 안쪽 버튼은 자기 동작만 한다.
        onClick={onOpen && ((event) => { if (!(event.target as Element).closest("button, a")) onOpen(); })}>
        {failed && <GroveText type="inherit" color="warning">갱신 실패 · 이전 값</GroveText>}
        {connected.map((account, index) => <Stack key={account.protocol} gap={0} data-testid="account-usage"
            xstyle={dock ? dockStyles.usageAccount : index > 0 && usageStyles.divided}>
            {account.status !== "available" ? <Stack direction="horizontal" justify="between" align="center" gap={2}>
                <GroveText type="inherit" color="secondary"><ProviderMark protocol={account.protocol} />{account.name}</GroveText>
                {account.status === "authentication_required" && onAuthenticate ? <Button type="button" appearance="link" density="compact"
                    aria-label={`${account.name} 인증 설정 열기`} aria-haspopup="dialog" xstyle={usageStyles.authAction}
                    onClick={() => onAuthenticate(account.protocol)}>
                    <GroveText type="inherit" color="warning">인증 필요</GroveText>
                </Button> : <GroveText type="inherit" color={account.status === "unsupported" ? "secondary" : "warning"}>
                    {statuses[account.status] ?? "조회 실패"}
                </GroveText>}
            </Stack> : <Grid columns={2} gap={2} xstyle={usageStyles.limits}>
                {periods.map((period) => {
                    const use = periodUse(account, period, now);
                    // 다 쓰지 않은 한도를 100%로, 쓰기 시작한 한도를 0%로 반올림하지 않는다.
                    // 요금제에 없는 기간은 자리만 비워 다른 기간의 열을 유지한다.
                    if (!use) return <Stack key={period} aria-hidden="true" />;
                    const { limit, used, expired } = use;
                    const value = expired ? "갱신 대기" : usedText(used);
                    const label = `${account.name} ${period}`;
                    const reset = limit.resets_at ? ` · 초기화 ${absoluteTime(limit.resets_at, prefs)}` : "";
                    // 모델 전용 주간 한도(예: Fable)는 이름·숫자 없이 주간 막대 아래 같은 폭의 얇은 막대로만 표시하고, 값은 툴팁에 둔다.
                    const models = period === "주간" && !expired ? account.limits.flatMap((item) => {
                        const ended = item.resets_at != null && Date.parse(item.resets_at) <= now;
                        return item.model == null || item.remaining_percent === null || ended ? []
                            : [{ label: item.label, used: Math.max(0, Math.min(100, 100 - item.remaining_percent)) }];
                    }) : [];
                    const detail = models.map((item) => ` · ${item.label} ${usedText(item.used)}`).join("");
                    const left = limit.resets_at && !expired ? Date.parse(limit.resets_at) - now : null;
                    const span = windows[period];
                    // 서버 값이 기간보다 먼 초기화를 알리면 경과 위치를 꾸며내지 않는다.
                    const elapsed = left !== null && left <= span ? (1 - left / span) * 100 : null;
                    return <Stack gap={0.5} key={period} data-testid="account-usage-limit">
                        <Stack direction="horizontal" justify="between" align="center" gap={1}>
                            <HintText type="inherit" color="secondary" hint={`${label} 사용${reset}${detail}`} xstyle={usageStyles.label}>
                                <ProviderMark protocol={account.protocol} /><VisuallyHidden>{account.name} </VisuallyHidden>{period}
                            </HintText>
                            <HintText type="inherit" hasTabularNumbers hint={`조회 ${absoluteTime(account.checked_at, prefs)}${reset}`}
                                color={expired ? "secondary" : "primary"}
                                aria-label={`${label} 사용 ${value}${reset}`} xstyle={usageStyles.value}>
                                {value}
                            </HintText>
                        </Stack>
                        {!expired && <Stack xstyle={usageStyles.track}>
                            <ProgressBar label={`${label} 사용`} isLabelHidden value={used} max={100} variant="accent" />
                            {elapsed !== null && <Stack as="span" aria-hidden="true" xstyle={usageStyles.pace(elapsed)} />}
                        </Stack>}
                        {models.map((item) => <ProgressBar key={item.label} data-testid="account-usage-model" label={`${account.name} ${item.label} 사용`}
                            isLabelHidden value={item.used} max={100} variant="accent" xstyle={usageStyles.model} />)}
                        {left !== null && left > 0 && <GroveText type="inherit" color="secondary" hasTabularNumbers xstyle={[usageStyles.reset, dock && dockStyles.usageReset]}>
                            {remainingTime(left)} 남음
                        </GroveText>}
                    </Stack>;
                })}
            </Grid>}
        </Stack>)}
    </Stack>;
}

/** 접은 사이드바의 사용량 버튼 내용. 계정 기호 아래에 5시간·주간 사용률을 숫자로만 쌓고, 기간 이름과 숫자가 아닌 상태는 툴팁과 보조 기술용 설명에 둔다. */
export function UsageRail({ report, failed = false, now = Date.now(), expanded, onOpen }: {
    report: AccountUsageReport; failed?: boolean; now?: number; expanded: boolean; onOpen: () => void;
}) {
    const connected = connectedAccounts(report);
    if (connected.length === 0) return null;
    const rows = connected.map((account) => {
        if (account.status !== "available") {
            const text = statuses[account.status] ?? "조회 실패";
            return { account, detail: `${account.name} ${text}`, cells: [{ key: "status", text: account.status === "unsupported" ? "–" : "!", attention: account.status !== "unsupported" }] };
        }
        const cells = periods.map((period) => {
            const use = periodUse(account, period, now);
            // 요금제에 없는 기간은 자리만 비워 5시간이 위, 주간이 아래라는 순서를 지킨다.
            return { key: period, text: !use ? "\u00a0" : use.expired ? "–" : usedText(use.used, true), attention: false,
                detail: use ? `${period} ${use.expired ? "갱신 대기" : usedText(use.used)}` : null };
        });
        return { account, detail: `${account.name} ${cells.flatMap((cell) => cell.detail ?? []).join(" · ")}`, cells };
    });
    const detail = [...rows.map((row) => row.detail), ...(failed ? ["갱신 실패 · 이전 값"] : [])];
    return <Button type="button" appearance="navigation" width={40} xstyle={railStyles.usage} data-testid="rail-usage"
        aria-label="사용량" aria-description={detail.join(", ")} title={["사용량", ...detail].join("\n")}
        aria-haspopup="dialog" aria-expanded={expanded} onClick={onOpen}>
        <Stack as="span" align="center" xstyle={railStyles.usageAccounts}>
            {rows.map(({ account, cells }) => <Stack as="span" key={account.protocol} align="center" xstyle={railStyles.usageAccount} data-testid="rail-usage-account">
                <ProviderMark protocol={account.protocol} size={12} spaced={false} />
                <Stack as="span" align="center" xstyle={railStyles.usageValues}>
                    {cells.map((cell) => <GroveText key={cell.key} type="inherit" hasTabularNumbers xstyle={railStyles.usageValue}
                        color={cell.attention ? "warning" : failed || cell.text === "–" ? "secondary" : "inherit"}>{cell.text}</GroveText>)}
                </Stack>
            </Stack>)}
        </Stack>
    </Button>;
}

/** 사용량 화면만 원본의 OAuth 카드로 표시하고, 탐색 영역은 기존 두 줄 요약을 유지한다. */
function UsageQuotaCards({ report, failed, now, onAuthenticate }: {
    report: AccountUsageReport; failed: boolean; now: number; onAuthenticate: (protocol: string) => void;
}) {
    const prefs = usePrefs();
    const connected = accounts.flatMap(({ protocol }) => report.accounts.filter((account) => account.protocol === protocol));
    return <Stack direction="horizontal" wrap="wrap" xstyle={dashboardStyles.quotaCards} aria-label="OAuth 한도">
        {failed && <GroveText color="warning" xstyle={dashboardStyles.small}>갱신 실패 · 이전 값</GroveText>}
        {connected.map((account) => <Stack key={account.protocol} xstyle={[dashboardStyles.card, dashboardStyles.quotaCard]}>
            <Stack direction="horizontal" justify="between" align="center" gap={2}>
                <GroveText xstyle={dashboardStyles.cardTitle}><ProviderMark protocol={account.protocol} />{providerName(account.protocol)}</GroveText>
                <Stack direction="horizontal" align="center" xstyle={[dashboardStyles.status, account.status === "available" && dashboardStyles.connected]}>
                    <StatusDot label="" aria-hidden="true" variant={account.status === "available" ? "success" : "neutral"}
                        xstyle={dashboardStyles.statusDot} />
                    <GroveText type="inherit" color="inherit">{account.status === "available" ? "연결됨" : statuses[account.status] ?? "조회 실패"}</GroveText>
                </Stack>
            </Stack>
            {account.status === "available" ? account.limits.map((limit, index) => {
                const expired = limit.resets_at != null && Date.parse(limit.resets_at) <= now;
                const used = limit.remaining_percent === null || expired ? null : Math.max(0, Math.min(100, 100 - limit.remaining_percent));
                const severity = used !== null && used >= 90 ? "error" : used !== null && used >= 70 ? "warning" : "accent";
                const tone = severity === "error" ? "var(--err)" : severity === "warning" ? "var(--warn)" : "var(--accent)";
                // 모델 전용 한도(예: Fable 주간)는 같은 폭을 유지하고 글자·막대·간격만 줄여 공용 한도의 보조 줄로 둔다.
                const model = limit.model != null;
                const text = model ? dashboardStyles.quotaModelText : dashboardStyles.small;
                const value = expired ? "갱신 대기" : used === null ? limit.remaining ?? "—"
                    : account.protocol === "codex_cli" ? `${Number(used.toFixed(1))}% 사용 · ${Number(limit.remaining_percent!.toFixed(1))}% 남음`
                    : `${Number(used.toFixed(1))}% 사용`;
                return <Stack key={index} xstyle={[dashboardStyles.quotaWindow, model && dashboardStyles.quotaModel]}>
                    <Stack direction="horizontal" justify="between" gap={2}>
                        <GroveText xstyle={text}>{limit.label}</GroveText>
                        <GroveText xstyle={[text, dashboardStyles.quotaValue(used === null ? "var(--muted)" : tone)]} weight="semibold">{value}</GroveText>
                    </Stack>
                    {used !== null && <ProgressBar label={`${providerName(account.protocol)} ${limit.label} 사용`} isLabelHidden
                        value={used} variant={severity} data-usage-quota-bar={model ? "model" : "shared"} />}
                    {limit.resets_at && <GroveText color="secondary" xstyle={model ? dashboardStyles.quotaModelHint : dashboardStyles.hint}>초기화 {absoluteTime(limit.resets_at, prefs)}</GroveText>}
                </Stack>;
            }) : account.status === "authentication_required" && <Button type="button" appearance="link" xstyle={usageStyles.authAction} aria-label={`${providerName(account.protocol)} 인증 설정 열기`} onClick={() => onAuthenticate(account.protocol)}>인증 설정 열기</Button>}
            {account.limits.length === 0 && account.protocol !== "claude_code" && <GroveText color="secondary" xstyle={dashboardStyles.small}>현재 사용량 결과 없음</GroveText>}
            <Stack xstyle={dashboardStyles.quotaFooter}>
                {account.protocol === "claude_code" && account.status !== "authentication_required"
                    && (failed || account.status !== "available" || periods.some((period) => !account.limits.some((limit) =>
                        limit.label === period && limit.remaining_percent !== null && (!limit.resets_at || Date.parse(limit.resets_at) > now))))
                    && <Link type="inherit" href="https://claude.ai/settings/usage" target="_blank" rel="noopener noreferrer">Claude에서 확인</Link>}
                <GroveText color="secondary" xstyle={dashboardStyles.hint}>마지막 조회 {absoluteTime(account.checked_at, prefs)}</GroveText>
            </Stack>
        </Stack>)}
        {connected.length === 0 && <GroveText xstyle={dashboardStyles.small} color="secondary">연결된 OAuth 계정 없음</GroveText>}
    </Stack>;
}

/** 첫 조회 전에도 카드 높이를 미리 잡아 한도가 도착할 때 아래 통계가 밀리지 않게 한다. */
function UsageQuotaPlaceholder() {
    return <Stack direction="horizontal" wrap="wrap" xstyle={dashboardStyles.quotaCards} aria-label="OAuth 한도" aria-busy="true">
        {accounts.map(({ protocol }) => <Stack key={protocol} xstyle={[dashboardStyles.card, dashboardStyles.quotaCard]}>
            <Stack direction="horizontal" justify="between" align="center" gap={2}>
                <GroveText xstyle={dashboardStyles.cardTitle}><ProviderMark protocol={protocol} />{providerName(protocol)}</GroveText>
                <Stack direction="horizontal" align="center" xstyle={dashboardStyles.status}>
                    <StatusDot label="" aria-hidden="true" variant="neutral" xstyle={dashboardStyles.statusDot} />
                    <GroveText type="inherit" color="inherit">조회 중</GroveText>
                </Stack>
            </Stack>
            {periods.map((period) => <Stack key={period} xstyle={dashboardStyles.quotaWindow} aria-hidden="true">
                <Stack direction="horizontal" justify="between" gap={2}>
                    <GroveText xstyle={dashboardStyles.small}>{period}</GroveText>
                    <GroveText xstyle={[dashboardStyles.small, dashboardStyles.quotaValue("var(--muted)")]} weight="semibold">—</GroveText>
                </Stack>
                <ProgressBar label={period} isLabelHidden value={0} data-usage-quota-bar="shared" />
                <GroveText color="secondary" xstyle={dashboardStyles.hint}>{"\u00a0"}</GroveText>
            </Stack>)}
            <Stack xstyle={dashboardStyles.quotaFooter}>
                <GroveText color="secondary" xstyle={dashboardStyles.hint}>마지막 조회 —</GroveText>
            </Stack>
        </Stack>)}
    </Stack>;
}

const accountUsageKey = "usage:accounts";
const refreshInterval = 60_000;

const readAccountUsage = () => api.getContract("AccountUsageReport", "/usage/accounts");

export function useMobileUsagePrefetch(enabled: boolean) {
    const visible = usePageVisible();
    useEffect(() => {
        if (!enabled || !visible) return;
        const prefetch = () => {
            // 기존 캐시가 오래된 경우에도 한 번만 갱신하고, 닫힌 서랍에 구독을 남기지 않는다.
            const release = subscribeQuery(accountUsageKey, readAccountUsage, () => undefined);
            revalidateQuery(accountUsageKey, refreshInterval);
            release();
        };
        if (typeof window.requestIdleCallback === "function") {
            const id = window.requestIdleCallback(prefetch, { timeout: 1500 });
            return () => window.cancelIdleCallback(id);
        }
        const timer = window.setTimeout(prefetch, 500);
        return () => window.clearTimeout(timer);
    }, [enabled, visible]);
}

export function useAccountUsage(enabled = true) {
    return useQuery(enabled ? accountUsageKey : null, readAccountUsage);
}

/** 보이는 동안 60초마다 사용량을 다시 읽고, 초기화 시각 판정에 쓰는 현재 시각을 함께 갱신한다. */
function useVisibleUsage() {
    const paneVisible = usePaneVisible();
    const pageVisible = usePageVisible();
    const active = paneVisible && pageVisible;
    const usage = useAccountUsage();
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!active) return;
        const refresh = () => { setNow(Date.now()); revalidateQuery(accountUsageKey, refreshInterval); };
        refresh();
        const timer = setInterval(refresh, refreshInterval);
        return () => clearInterval(timer);
    }, [active]);
    return { usage, now, failed: usage.error != null && !isTransportError(usage.error) };
}

/** 접은 사이드바의 사용량. 보여 줄 한도가 아직 없거나 연결된 계정이 없으면 숫자 대신 fallback(아이콘 버튼)을 둔다. */
export function RailUsage({ expanded, onOpen, fallback }: { expanded: boolean; onOpen: () => void; fallback: ReactNode }) {
    const { usage, now, failed } = useVisibleUsage();
    return usage.data && connectedAccounts(usage.data).length > 0
        ? <UsageRail report={usage.data} failed={failed} now={now} expanded={expanded} onOpen={onOpen} /> : fallback;
}

export function SidebarUsage({ onAuthenticate, onOpen, showEmpty = false, presentation = "summary" }: { onAuthenticate: (protocol: string) => void; onOpen?: () => void; showEmpty?: boolean; presentation?: "summary" | "dock" | "cards" }) {
    const { usage, now, failed } = useVisibleUsage();
    if (usage.data && presentation === "cards") return <UsageQuotaCards report={usage.data} failed={failed} now={now} onAuthenticate={onAuthenticate} />;
    if (usage.data) return showEmpty && !usage.data.accounts.some((account) => accounts.some(({ protocol }) => account.protocol === protocol))
        ? <GroveText type="supporting" color="secondary">연결된 CLI 계정이 없어요.</GroveText>
        : <UsageSummary report={usage.data} failed={failed} now={now} dock={presentation === "dock"} onAuthenticate={onAuthenticate} onOpen={onOpen} />;
    if (!failed) return presentation === "cards" ? <UsageQuotaPlaceholder /> : <UsageSummaryPlaceholder dock={presentation === "dock"} />;
    return <Stack as="section" padding={2} aria-label="사용 한도" data-testid="sidebar-usage">
        <GroveText type="supporting" color="warning">사용량 조회 실패</GroveText>
    </Stack>;
}
