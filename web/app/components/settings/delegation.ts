/// 서버는 위임을 켜기(agents.orchestration)와 승인 방식(agents.delegation) 두 값으로 저장하고, 화면은 하나로 보인다.
export const DELEGATION_OPTIONS = [
    { value: "off", label: "끔" },
    { value: "ask", label: "물어보고" },
    { value: "auto", label: "자동" },
] as const;
export type DelegationMode = (typeof DELEGATION_OPTIONS)[number]["value"];

export function delegationMode(orchestration: unknown, delegation: unknown): DelegationMode {
    if (orchestration !== "delegated" || (delegation !== "ask" && delegation !== "auto")) return "off";
    return delegation;
}
