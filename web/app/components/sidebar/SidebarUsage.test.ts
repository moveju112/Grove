import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AccountUsageReport } from "../../api/generated";
import { remainingTime, UsageRail, UsageSummary } from "./SidebarUsage";

const report: AccountUsageReport = { accounts: [
    { protocol: "codex_cli", name: "Codex", status: "available", checked_at: "2026-01-01T00:00:00Z", limits: [
        { label: "5시간", remaining_percent: 82, remaining: null, resets_at: null },
        { label: "주간", remaining_percent: 0, remaining: null, resets_at: null },
        { label: "Spark 5시간", remaining_percent: 45.5, remaining: null, resets_at: null },
        { label: "크레딧", remaining_percent: null, remaining: "12.5", resets_at: null },
    ] },
    { protocol: "claude_code", name: "Claude", status: "available", checked_at: "2026-01-01T00:00:00Z", limits: [
        { label: "5시간", remaining_percent: 95.5, remaining: null, resets_at: null },
        { label: "주간", remaining_percent: 8, remaining: null, resets_at: null },
        { label: "Opus 주간", remaining_percent: 40, remaining: null, resets_at: null },
    ] },
] };

describe("탐색 하단 사용 한도", () => {
    it("Claude·Codex의 5시간·주간 네 한도만 실제 사용률과 게이지로 표시한다", () => {
        const html = renderToStaticMarkup(createElement(UsageSummary, { report }));
        for (const text of ["Claude 5시간", "Claude 주간", "Codex 5시간", "Codex 주간", ">18%<", ">100%<", ">4.5%<", ">92%<",
            'aria-label="Codex 5시간 사용 18%"', 'aria-label="Claude 주간 사용 92%"']) {
            expect(html).toContain(text);
        }
        expect(html).not.toContain("남음");
        for (const text of ["Spark", "Opus", "크레딧", "12.5"]) expect(html).not.toContain(text);
        // 아이콘의 시험용 표식 속성 밖에서는 내부 protocol 이름을 노출하지 않는다.
        expect(html.replace(/ data-provider-mark="[^"]*"/g, "")).not.toContain("codex_cli");
        expect(html).not.toContain("토큰");
        expect(html.match(/role="progressbar"/g)).toHaveLength(4);
        expect(html).toContain('aria-valuenow="100"');
        expect(html).toContain('aria-valuenow="4.5"');
        expect(html.indexOf("Claude 5시간")).toBeLessThan(html.indexOf("Codex 5시간"));
    });

    it("빈 계정은 숨기고 미지원·조회 제한은 0%로 꾸미지 않는다", () => {
        expect(renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [] } }))).toBe("");
        const html = renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [
            { ...report.accounts[1]!, status: "unsupported" },
            { ...report.accounts[0]!, status: "rate_limited", limits: [] },
        ] } }));
        expect(html).toContain("한도 조회 미지원");
        expect(html).toContain("조회 제한");
        expect(html).not.toContain("%");
        expect(html).not.toContain('role="progressbar"');
    });

    it("인증 필요·인증 상태 조회 실패를 한도 미지원과 구분한다", () => {
        for (const [status, text] of [
            ["authentication_required", "인증 필요"],
            ["unavailable", "조회 실패"],
        ] as const) {
            const html = renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [
                { ...report.accounts[1]!, status, limits: [] },
            ] } }));
            expect(html).toContain(text);
            expect(html).not.toContain("한도 조회 미지원");
            expect(html).not.toContain("%");
            expect(html).not.toContain('role="progressbar"');
        }
    });

    it("인증이 필요한 계정에만 이름이 구분되는 설정 열기 버튼을 표시한다", () => {
        const html = renderToStaticMarkup(createElement(UsageSummary, { onAuthenticate: () => {}, report: { accounts: [
            { ...report.accounts[1]!, status: "authentication_required", limits: [] },
            { ...report.accounts[0]!, status: "unsupported", limits: [] },
        ] } }));
        expect(html).toContain('aria-label="Claude 인증 설정 열기"');
        expect(html).toContain('aria-haspopup="dialog"');
        expect(html).not.toContain('aria-label="Codex 인증 설정 열기"');
        expect(html).toContain("한도 조회 미지원");
    });

    it("리셋 시각이 지난 수치를 새 한도로 오인하지 않게 한다", () => {
        const html = renderToStaticMarkup(createElement(UsageSummary, { failed: true, now: Date.parse("2026-01-02T00:00:00Z"),
            report: { accounts: [{ ...report.accounts[0]!, limits: [
                { label: "5시간", remaining_percent: 15, remaining: null, resets_at: "2026-01-01T00:00:00Z" },
            ] }] } }));
        expect(html).toContain("갱신 대기");
        expect(html).toContain("갱신 실패 · 이전 값");
        expect(html).not.toContain("85%");
        expect(html).not.toContain('role="progressbar"');
    });

    it("모델별 한도를 전체 한도로 대체하지 않고 조금 남은 한도를 100%로 반올림하지 않는다", () => {
        const html = renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [
            { ...report.accounts[0]!, limits: [
                { label: "5시간", remaining_percent: 0.01, remaining: null, resets_at: null },
                { label: "Spark 주간", remaining_percent: 70, remaining: null, resets_at: null },
            ] },
        ] } }));
        expect(html).toContain("&gt;99.9%");
        expect(html).not.toContain("30%");
        // 요금제에 없는 기간은 이름·줄표 없이 비워 둔다.
        expect(html).not.toContain("Codex 주간");
        expect(html).not.toContain("—");
        expect(html.match(/role="progressbar"/g)).toHaveLength(1);
    });

    it("5시간 한도가 없으면 그 자리를 비우고 주간은 오른쪽 열에 그대로 두며, 높은 사용률도 주의 색을 쓰지 않는다", () => {
        const html = renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [
            { ...report.accounts[0]!, limits: [{ label: "주간", remaining_percent: 5, remaining: null, resets_at: null }] },
        ] } }));
        expect(html).not.toContain("Codex 5시간");
        expect(html).not.toContain("—");
        expect(html).toContain(">95%<");
        expect(html).not.toContain('data-variant="warning"');
        expect(html.indexOf('aria-hidden="true"')).toBeLessThan(html.indexOf("Codex 주간"));
        expect(html.match(/role="progressbar"/g)).toHaveLength(1);
        // 공용 한도가 하나도 없는 계정은 줄 자체를 만들지 않는다.
        expect(renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [
            { ...report.accounts[0]!, limits: [{ label: "크레딧", remaining_percent: null, remaining: "12.5", resets_at: null }] },
        ] } }))).toBe("");
    });

    it("초기화까지 남은 시간과 기간 중 지난 위치를 바 아래·위에 표시한다", () => {
        const now = Date.parse("2026-11-27T12:06:00Z");
        const html = renderToStaticMarkup(createElement(UsageSummary, { now, report: { accounts: [
            { ...report.accounts[1]!, limits: [
                { label: "5시간", remaining_percent: 91, remaining: null, resets_at: "2026-11-27T14:20:00Z" },
                // 기간보다 먼 초기화는 남은 시간만 표시하고 경과 위치를 꾸며내지 않는다.
                { label: "주간", remaining_percent: 84, remaining: null, resets_at: "2026-12-27T00:00:00Z" },
            ] },
        ] } }));
        expect(html).toContain("2시간 14분 남음");
        expect(html).toContain("29일 11시간 남음");
        // 5시간 중 2시간 46분이 지났다.
        expect(html).toMatch(/55\.33\d*%/);
        expect(html.match(/<span[^>]*aria-hidden="true"/g)).toHaveLength(1);
    });

    it("Claude 모델 전용 주간 한도는 이름·숫자 없이 주간 막대 아래 얇은 막대로만 덧붙인다", () => {
        const claude = report.accounts[1]!;
        const fable = { label: "Fable 주간", remaining_percent: 20, remaining: null, resets_at: null, model: "Fable" };
        const html = renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [{ ...claude, limits: [...claude.limits, fable] }] } }));
        expect(html.match(/data-testid="account-usage-model"/g)).toHaveLength(1);
        // 모델 필드가 없는 Opus 주간은 덧붙이지 않는다.
        expect(html.match(/role="progressbar"/g)).toHaveLength(3);
        expect(html).toContain('aria-valuenow="80"');
        expect(html).not.toContain(">80%<");
        expect(html.indexOf('aria-label="Claude 주간 사용 92%"')).toBeLessThan(html.indexOf('data-testid="account-usage-model"'));
        // 주간 한도가 없거나 모델 한도의 초기화 시각이 지났으면 막대를 두지 않는다.
        const now = Date.parse("2026-01-02T00:00:00Z");
        for (const limits of [[claude.limits[0]!, fable], [...claude.limits.slice(0, 2), { ...fable, resets_at: "2026-01-01T00:00:00Z" }]]) {
            expect(renderToStaticMarkup(createElement(UsageSummary, { now, report: { accounts: [{ ...claude, limits }] } }))).not.toContain("account-usage-model");
        }
    });

    it("남은 시간을 큰 두 단위로 줄인다", () => {
        const minute = 60_000, hour = 60 * minute, day = 24 * hour;
        expect(remainingTime(10_000)).toBe("1분");
        expect(remainingTime(59 * minute)).toBe("59분");
        expect(remainingTime(2 * hour)).toBe("2시간");
        expect(remainingTime(2 * hour + 14 * minute + 30_000)).toBe("2시간 14분");
        expect(remainingTime(5 * day + 7 * hour + 59 * minute)).toBe("5일 7시간");
        expect(remainingTime(3 * day)).toBe("3일");
    });

    it("접은 사이드바는 계정마다 5시간·주간 사용률을 숫자로만 쌓고 이름과 기간은 설명에 둔다", () => {
        const rail = (props: Partial<Parameters<typeof UsageRail>[0]> = {}) => renderToStaticMarkup(createElement(UsageRail, { report, expanded: false, onOpen: () => {}, ...props }));
        const html = rail();
        expect(html).toContain('aria-label="사용량"');
        expect(html).toContain('aria-haspopup="dialog"');
        expect(html).toContain('aria-expanded="false"');
        expect(html).toContain('aria-description="Claude 5시간 4.5% · 주간 92%, Codex 5시간 18% · 주간 100%"');
        // 좁은 칸의 숫자는 정수로 줄이고, 모델 전용 한도·크레딧은 두지 않는다.
        expect(html.match(/>(\d+%)</g)).toEqual([">5%<", ">92%<", ">18%<", ">100%<"]);
        expect(html).not.toContain('role="progressbar"');
        for (const text of ["Spark", "Opus", "크레딧", "12.5"]) expect(html).not.toContain(text);
        expect(rail({ expanded: true })).toContain('aria-expanded="true"');
        expect(rail({ failed: true })).toContain("갱신 실패 · 이전 값");
        expect(rail({ report: { accounts: [] } })).toBe("");
    });

    it("접은 사이드바도 조금 쓴 한도를 0%로, 조금 남은 한도를 100%로 반올림하지 않고 지난 값·숫자 없는 상태를 숫자처럼 꾸미지 않는다", () => {
        const codex = report.accounts[0]!, claude = report.accounts[1]!;
        const html = renderToStaticMarkup(createElement(UsageRail, { expanded: false, onOpen: () => {}, now: Date.parse("2026-01-02T00:00:00Z"), report: { accounts: [
            { ...codex, limits: [
                { label: "5시간", remaining_percent: 99.6, remaining: null, resets_at: null },
                { label: "주간", remaining_percent: 0.4, remaining: null, resets_at: null },
            ] },
            { ...claude, status: "authentication_required", limits: [] },
        ] } }));
        expect(html).toContain("&lt;1%");
        expect(html).toContain("&gt;99%");
        expect(html).toContain('aria-description="Claude 인증 필요, Codex 5시간 0.4% · 주간 99.6%"');
        expect(html).toContain(">!<");
        const expired = renderToStaticMarkup(createElement(UsageRail, { expanded: false, onOpen: () => {}, now: Date.parse("2026-01-02T00:00:00Z"), report: { accounts: [
            { ...codex, limits: [{ label: "주간", remaining_percent: 15, remaining: null, resets_at: "2026-01-01T00:00:00Z" }] },
            { ...claude, status: "unsupported", limits: [] },
        ] } }));
        expect(expired).toContain("Codex 주간 갱신 대기");
        expect(expired).toContain("Claude 한도 조회 미지원");
        // 버튼 배치용 인라인 폭(100%) 밖에는 숫자처럼 보이는 값을 두지 않는다.
        expect(expired.replace(/ style="[^"]*"/g, "")).not.toContain("%");
    });

    it("쓰기 시작한 한도를 0%로 반올림하지 않는다", () => {
        const html = renderToStaticMarkup(createElement(UsageSummary, { report: { accounts: [
            { ...report.accounts[0]!, limits: [{ label: "5시간", remaining_percent: 99.99, remaining: null, resets_at: null }] },
        ] } }));
        expect(html).toContain("&lt;0.1%");
    });
});
