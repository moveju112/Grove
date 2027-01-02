import { describe, expect, it } from "vitest";
import { absoluteTime, displayTime, serverTimeZone, timelineTime, UNKNOWN_TIME } from "./time";

const afternoon = new Date(2026, 0, 12, 15, 4).toISOString();
const now = new Date(2026, 0, 12, 18, 4).getTime();
const relative = { relative: true } as const;

describe("시각 표시", () => {
    it("기본은 시스템 형식의 날짜·시각이다", () => {
        expect(absoluteTime(afternoon)).toBe(new Date(afternoon).toLocaleString());
        expect(displayTime(new Date(now - 30_000).toISOString(), now)).toBe(absoluteTime(new Date(now - 30_000).toISOString()));
    });
    it("분 단위 시각은 초만 생략한다", () => {
        const at = new Date(2026, 0, 12, 15, 4, 59).toISOString();
        expect(displayTime(at, now, { part: "minute" })).toMatch(/(15|3)\D+04/);
        expect(absoluteTime(at, "minute")).not.toContain("59");
    });
    it("상대 표시는 7일 이내 지난 시각에만 쓰고 미래 시각은 절대 시각으로 둔다", () => {
        expect(displayTime(new Date(now - 30_000).toISOString(), now, relative)).toBe("방금 전");
        expect(displayTime(new Date(now + 30_000).toISOString(), now, relative)).toBe("방금 전");
        expect(displayTime(new Date(now - 5 * 60_000).toISOString(), now, relative)).toBe("5분 전");
        expect(displayTime(afternoon, now, relative)).toBe("3시간 전");
        expect(displayTime(new Date(now - 26 * 3_600_000).toISOString(), now, relative)).toBe("어제");
        const old = new Date(now - 8 * 86_400_000).toISOString();
        expect(displayTime(old, now, relative)).toBe(absoluteTime(old));
        const later = new Date(now + 10 * 60_000).toISOString();
        expect(displayTime(later, now, relative)).toBe(absoluteTime(later));
    });
    it("최근의 짧은 표시는 가장 큰 단위만 남기고 내림한다", () => {
        for (const [elapsed, expected] of [
            [-30_000, "0m"], [30_000, "0m"], [60_000, "1m"], [3_599_999, "59m"],
            [3_600_000, "1h"], [80 * 60_000, "1h"], [86_399_999, "23h"],
            [86_400_000, "1d"], [8 * 86_400_000, "8d"],
        ] as const) {
            expect(displayTime(new Date(now - elapsed).toISOString(), now, { relative: true, compact: true })).toBe(expected);
        }
        const future = new Date(now + 10 * 60_000).toISOString();
        expect(displayTime(future, now, { relative: true, compact: true })).toBe(absoluteTime(future));
        expect(displayTime("", now, { relative: true, compact: true })).toBe(UNKNOWN_TIME);
    });
    it("잘못된 시각은 Invalid Date 대신 알 수 없음으로 표시한다", () => {
        expect(displayTime("", now)).toBe(UNKNOWN_TIME);
        expect(absoluteTime("not-a-date")).toBe(UNKNOWN_TIME);
    });
    it("오류 시각은 서버 시간대로 날짜 경계를 넘겨 표시하고 시간대가 없으면 UTC를 쓴다", () => {
        const at = "2026-11-25T22:31:39.430958164Z";
        const seoul = serverTimeZone("Asia/Seoul");
        expect(absoluteTime(at, "datetime", seoul)).toBe(new Date("2026-11-25T22:31:39.430Z")
            .toLocaleString(undefined, { timeZone: "Asia/Seoul", timeZoneName: "short" }));
        expect(absoluteTime(at, "datetime", seoul)).not.toBe(absoluteTime(at, "datetime", "UTC"));
        expect(serverTimeZone(undefined)).toBe("UTC");
        expect(serverTimeZone("Invalid/Time_Zone")).toBe("UTC");
    });
    it("진행 기록은 날짜와 UTC 오프셋을 구분한다", () => {
        const beforeMidnight = timelineTime("2026-12-06T14:59:56Z", "Asia/Seoul");
        const afterMidnight = timelineTime("2026-12-06T15:00:13Z", "Asia/Seoul");
        // 표기는 실행 환경 로캘을 따르므로 서버 시간대의 분·초 숫자만 확인한다.
        expect(beforeMidnight.time).toMatch(/(23|11)\D+59\D+56/);
        expect(beforeMidnight.day).not.toBe(afterMidnight.day);
        const repeatedHour = ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"]
            .map((at) => timelineTime(at, "America/New_York"));
        expect(repeatedHour[0]!.time).toBe(repeatedHour[1]!.time);
        expect(repeatedHour[0]!.day).not.toBe(repeatedHour[1]!.day);
        expect(timelineTime("invalid", "UTC")).toEqual({ time: UNKNOWN_TIME, day: "" });
    });
});
