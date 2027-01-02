// 데몬별 기기 사본(초안·전송 확인·배치·스크롤·전송 옵션)을 나눠 담는 localStorage 창구.
// 처음 연결한 데몬과 직접 접속(같은 origin)은 기존 key를 그대로 쓰고, 이후 추가한 데몬만 접두사를 붙인다.
// 데몬과 관계없는 기기 설정 key는 그대로 통과시킨다.
import { currentServer, PRIMARY_SERVER, removeServer, selectServer, TAB_SERVER_KEY, type SavedServer } from "../api/transport";
import { forgetRefreshKey } from "../api/refreshSession";

/// 데몬마다 따로 두고 로그아웃 때 지우는 key 접두사.
export const SERVER_PREFIXES = ["grove.draft." /* 예전 초안 키 */, "grove.composing.", "grove.send.", "grove.file.", "grove.layout.", "grove.script.", "grove.scroll.", "grove.composer.options", "grove.setup.", "grove.shared-prefs", "grove.chat-display", "grove.bots.hidden" /* 제거된 봇 기능의 예전 키 */];
const NAMESPACE = "grove.srv.";

const scoped = (key: string) => SERVER_PREFIXES.some((p) => key.startsWith(p));
export const namespaceOf = (server: Pick<SavedServer, "id"> | null) => !server || server.id === PRIMARY_SERVER ? "" : `${NAMESPACE}${server.id}.`;

/// prefix가 빈 문자열이면 base를 그대로 쓴다.
export function scopedStorage(base: Storage, prefix: string): Storage {
    if (!prefix) return base;
    const visible = () => {
        const keys: string[] = [];
        for (let i = 0; i < base.length; i++) {
            const raw = base.key(i);
            if (raw === null) continue;
            if (raw.startsWith(prefix)) keys.push(raw.slice(prefix.length));
            else if (!raw.startsWith(NAMESPACE) && !scoped(raw)) keys.push(raw);
        }
        return keys;
    };
    const at = (key: string) => scoped(key) ? prefix + key : key;
    return {
        get length() { return visible().length; },
        key: (index) => visible()[index] ?? null,
        getItem: (key) => base.getItem(at(key)),
        setItem: (key, value) => base.setItem(at(key), value),
        removeItem: (key) => base.removeItem(at(key)),
        clear: () => { for (const key of visible()) if (scoped(key)) base.removeItem(prefix + key); },
    };
}

/// 이 문서가 연결한 데몬의 저장소. 데몬은 문서마다 고정이라 매번 같은 key 공간을 가리킨다.
export function serverStorage(): Storage {
    return scopedStorage(localStorage, serverNamespace());
}

export function serverNamespace(): string {
    try { return namespaceOf(currentServer()); }
    catch { return ""; /* 손상된 연결 정보는 전송 단계에서 막는다. 화면 사본은 기본 key를 쓴다. */ }
}

/// 데몬별 기기 사본을 지운다. 기본 데몬이면 접두사 없는 사본을 지운다.
export function clearServerCopies(storage: Storage) {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && scoped(k)) keys.push(k);
    }
    for (const k of keys) storage.removeItem(k);
}

/// 탭별 화면 상태를 지우되 이 탭이 고른 데몬은 남긴다.
export function clearTabState() {
    let tab: string | null = null;
    try { tab = sessionStorage.getItem(TAB_SERVER_KEY); } catch { /* 없음 */ }
    sessionStorage.clear();
    if (tab) sessionStorage.setItem(TAB_SERVER_KEY, tab);
}

/// 다른 데몬으로 바꾸고 다시 로드한다. 이전 데몬의 탭 상태(선택한 프로젝트·스크롤)는 새 데몬에 넘기지 않는다.
export function switchServer(id: string) {
    selectServer(id);
    clearTabState();
    location.reload();
}

export async function forgetServer(server: SavedServer): Promise<SavedServer[]> {
    const servers = await removeServer(server.id);
    clearServerCopies(scopedStorage(localStorage, namespaceOf(server)));
    forgetRefreshKey(server);
    return servers;
}
