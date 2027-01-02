import type { SettingItem } from "../ScopedSettings";

/// 기본값에서는 쓸모가 없는 항목은 숨긴다. 예전에 제한을 걸어 둔 서버에서는 그 제한을 풀 수 있게 계속 보인다.
export function settingShown(key: string, items: SettingItem[] | undefined): boolean {
    const item = (name: string) => items?.find((entry) => entry.key === name);
    const values = (name: string) => [item(name)?.effective, ...Object.values(item(name)?.layers ?? {}).map((layer) => layer.value)];
    switch (key) {
        // 에이전트 위임 한 항목이 함께 저장한다.
        case "agents.delegation": return false;
        case "agents.allowed_roles": return values(key).some((value) => typeof value === "string" && value !== "*");
        case "tools.full_access": return values(key).includes(false);
        // bypass에서는 위임 승인(agent)만 이 목록을 쓴다.
        case "tools.allow": return item("tools.mode")?.effective === "ask"
            || values(key).some((value) => typeof value === "string" && value.split(",").some((name) => name.trim() === "agent"));
        default: return true;
    }
}
