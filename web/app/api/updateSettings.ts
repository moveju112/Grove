// 서버 업데이트 설정 계약. PWA 자산 갱신과 별개다.
export type UpdateChannel = "stable" | "beta";
export type AutoApplyScope = "notify_only" | "patch" | "minor";
export type ServerUpdatePreferences = { channel: UpdateChannel; auto_apply: AutoApplyScope; revision: number };
export type UpdateCheck = {
    status: "available" | "up_to_date" | "failed";
    channel: UpdateChannel;
    checked_at: string;
    settings_revision: number;
    error?: string;
    release?: {
        current: string; available: string; kind: "upgrade" | "same" | "downgrade";
        channel: UpdateChannel; platform: string; artifact: boolean; protocol: number; schema: number;
    };
};
export type ServerUpdateStatus = {
    server: { version: string; protocol: number; schema: number };
    settings: ServerUpdatePreferences;
    last_check: UpdateCheck | null;
    can_manage: boolean;
    readiness: { idle: boolean; busy: Record<string, number> };
    automatic_application: "enabled" | "external" | "not_enabled";
    /** 앱에서 누른 업데이트의 진행 상태. 적용되면 데몬이 다시 시작해 사라진다. 이전 데몬에는 없다. */
    apply?: "running" | "waiting" | "failed" | null;
};
