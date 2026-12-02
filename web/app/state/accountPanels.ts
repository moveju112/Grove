import { useEffect, useState, useSyncExternalStore } from "react";

/** 계정 칸의 종류. login: 로그인 단계를 펼쳐 보이는 칸, row: 모델 프로필 행의 한 줄 계정 상태. */
export type AccountPanel = "login" | "row";

/** 서버 CLI 계정 이름. 같은 계정을 쓰는 여러 프로필이 한 로그인을 공유한다. */
export const ACCOUNT_NAMES: Record<string, string> = { claude_code: "Claude Code", codex_cli: "Codex" };

// 화면에 떠 있는 계정 칸을 등록 순서대로 둔다. 같은 계정의 로그인 창·상단 알림이 로그인 칸을 덮지 않게 한다.
const mounted = new Map<string, symbol[]>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
    version += 1;
    for (const listener of listeners) listener();
}

export function subscribeAccountPanels(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export const accountPanelsVersion = () => version;

export function accountPanelShown(protocol: string, kind: AccountPanel): boolean {
    return mounted.has(`${kind}:${protocol}`);
}

/** 같은 계정·종류에서 가장 먼저 뜬 칸인지 본다. 진행 중인 로그인의 대화상자는 이 칸 하나만 연다. */
export function accountPanelLead(protocol: string, kind: AccountPanel, token: symbol): boolean {
    return mounted.get(`${kind}:${protocol}`)?.[0] === token;
}

/** 계정 칸을 등록하고 해제 함수를 돌려준다. */
export function registerAccountPanel(protocol: string, kind: AccountPanel, token: symbol = Symbol(kind)): () => void {
    const key = `${kind}:${protocol}`;
    mounted.set(key, [...(mounted.get(key) ?? []), token]);
    changed();
    let released = false;
    return () => {
        if (released) return;
        released = true;
        const left = (mounted.get(key) ?? []).filter((item) => item !== token);
        if (left.length) mounted.set(key, left);
        else mounted.delete(key);
        changed();
    };
}

/** 계정 칸을 등록하고 같은 종류의 첫 칸인지 돌려준다. */
export function useAccountPanel(protocol: string, kind: AccountPanel): boolean {
    const [token] = useState(() => Symbol(kind));
    useEffect(() => registerAccountPanel(protocol, kind, token), [protocol, kind, token]);
    return useSyncExternalStore(subscribeAccountPanels, () => accountPanelLead(protocol, kind, token), () => false);
}

export function useAccountPanelShown(protocol: string, kind: AccountPanel): boolean {
    return useSyncExternalStore(subscribeAccountPanels, () => accountPanelShown(protocol, kind), () => false);
}
