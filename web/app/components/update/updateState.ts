import { ApiError } from "../../api/client";
import type { ServerUpdateStatus, UpdateCheck } from "../../api/updateSettings";

export const updateStatusKey = "server-update-settings";

const FRESH_MS = 10 * 60_000;

export function updateResultUnknown(error: unknown): boolean {
    return !(error instanceof ApiError) || error.status === 0 || error.status >= 500 || error.status === 408
        || error.code === "result_unknown"
        || (error.details as { result_unknown?: boolean } | undefined)?.result_unknown === true;
}

/** 저장된 확인 결과는 확인한 그 버전·설정에서만 뜻이 있다. 그 뒤 데몬이 바뀌었으면 버린다. */
export function currentCheck(status: ServerUpdateStatus | undefined, check: UpdateCheck | null | undefined): UpdateCheck | null {
    if (!status || !check || check.settings_revision !== status.settings.revision) return null;
    return check.release && check.release.current !== status.server.version ? null : check;
}

export function needsCheck(status: ServerUpdateStatus, now = Date.now()): boolean {
    const check = currentCheck(status, status.last_check);
    return !check || !(Math.abs(now - Date.parse(check.checked_at)) < FRESH_MS);
}

/** 업데이트를 미루게 하는 실행 중인 일. 없으면 빈 문자열. */
export function busyText(busy: Record<string, number>): string {
    const count = (...keys: string[]) => keys.reduce((sum, key) => sum + (busy[key] ?? 0), 0);
    return ([
        ["대화", count("active_turns", "awaiting_approval")],
        ["작업", count("running_tasks")],
        ["터미널", count("running_terminals")],
        ["예약", count("running_schedule_runs", "schedules_within_10m")],
    ] as const).filter(([, n]) => n > 0).map(([name, n]) => `${name} ${n}개`).join(" · ");
}
