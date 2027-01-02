import { useEffect, useState } from "react";
import { absoluteTime, displayTime, type TimePart } from "../state/time";

/// 시각 표시. 기본은 날짜·시각이고, 상대 표시는 30초마다 갱신한다. 정확한 시각은 title로 항상 확인할 수 있다.
/// relative: 최근 목록처럼 경과 시간으로 보여 주는 자리. compact는 날짜 대신 짧은 경과 단위를 유지한다.
export function When({ at, relative = false, compact = false, part = "datetime", titlePart = part }: { at: string; relative?: boolean; compact?: boolean; part?: TimePart; titlePart?: TimePart }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!relative) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 30_000);
        return () => clearInterval(timer);
    }, [relative]);
    return (
        <time dateTime={at} title={absoluteTime(at, titlePart)}>
            {displayTime(at, now, { relative, compact, part })}
        </time>
    );
}
