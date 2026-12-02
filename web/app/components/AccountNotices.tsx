import { Banner } from "@astryxdesign/core/Banner";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../api/client";
import type { AgentAuthAlert } from "../api/generated";
import { Button } from "../design/Button";
import { TimedNotice } from "../design/TimedNotice";
import { ACCOUNT_NAMES as NAMES, accountPanelShown, accountPanelsVersion, subscribeAccountPanels } from "../state/accountPanels";
import { useCapability } from "../state/capabilities";
import { usePrefs } from "../state/device";
import { useQuery } from "../state/store";

const DAY = 86_400_000;
// 이 탭에서 닫은 계정 알림. 상태가 바뀌거나 앱을 다시 열면 다시 보인다.
const dismissed = new Set<string>();
const noticeKey = (alert: AgentAuthAlert) => `${alert.protocol}:${alert.state}`;

export function accountNoticeText(alert: AgentAuthAlert, now: number): string {
    const name = NAMES[alert.protocol] ?? alert.protocol;
    if (alert.state !== "expiring") return `${name} 로그인이 필요해요`;
    const left = alert.expires_at ? Date.parse(alert.expires_at) - now : Number.NaN;
    const when = left > DAY ? `${Math.ceil(left / DAY)}일 안에` : left > 0 ? "하루 안에" : "곧";
    return `${name} 로그인이 ${when} 만료돼요`;
}

/// 서버 CLI 계정의 로그인 만료 예정·로그인 필요를 상단에 띄운다. `로그인`은 그 계정의 로그인을 바로 시작한다.
export function AccountNotices({ onLogin }: { onLogin: (protocol: string) => void }) {
    const supported = useCapability("agent_auth_alerts_v1");
    const alerts = useQuery(supported === false ? null : "agent-auth-alerts",
        () => api.getContract("AgentAuthAlerts", "/agent-auth/alerts", { requires: ["agent_auth_alerts_v1"] }));
    const { noticeErrorSeconds: seconds } = usePrefs("noticeErrorSeconds");
    const [, rerender] = useState(0);
    // 그 계정의 로그인 칸이 보이는 동안에는 칸을 덮지 않게 숨긴다.
    useSyncExternalStore(subscribeAccountPanels, accountPanelsVersion, accountPanelsVersion);
    const items = alerts.data?.items.filter((alert) => alert.protocol in NAMES) ?? [];
    const current = items.map(noticeKey).join(" ");
    useEffect(() => {
        // 해결됐거나 상태가 바뀐 알림의 닫힘 기록을 지워 같은 문제가 다시 생기면 다시 알린다.
        if (!alerts.data) return;
        const live = new Set(current.split(" "));
        for (const key of dismissed) if (!live.has(key)) dismissed.delete(key);
    }, [current, alerts.data]);
    if (!seconds) return null;
    const dismiss = (key: string) => { dismissed.add(key); rerender((n) => n + 1); };
    return items.filter((alert) => !dismissed.has(noticeKey(alert)) && !accountPanelShown(alert.protocol, "login")).map((alert) => {
        const key = noticeKey(alert);
        const tone = alert.state === "expiring" ? "warning" : "error";
        return <TimedNotice key={key} tone={tone} seconds={seconds} onExpire={() => dismiss(key)}
            data-testid="account-notice" timerTestId="account-notice-timer">
            <Banner status={tone} role={tone === "error" ? "alert" : "status"} title={accountNoticeText(alert, Date.now())}
                isDismissable dismissLabel={`${NAMES[alert.protocol]} 로그인 알림 닫기`} onDismiss={() => dismiss(key)}
                endContent={<Button type="button" variant="secondary" onClick={() => { dismiss(key); onLogin(alert.protocol); }}>로그인</Button>} />
        </TimedNotice>;
    });
}
