// 다른 앱이 Grove로 공유한 사진(manifest share_target). service worker가 기기 cache에 둔 것을 입력창 하나가 가져간다.
import { useEffect, useSyncExternalStore } from "react";
import { deployment } from "../deployment";
import { shortcutWindow } from "../components/shortcuts/useWorkspaceShortcuts";

/// service worker(public/sw.js)의 SHARE_CACHE와 같은 이름이다.
export const sharedFilesCache = (scope: string) => `grove-shared-files-${encodeURIComponent(scope)}`;
const MARKER = "shared";

export type SharedFiles = { files: File[]; failed: boolean };
let pending: SharedFiles | null = null;
let loading = false;
const subs = new Set<() => void>();
const cacheName = () => sharedFilesCache(new URL(deployment.serviceWorkerScope, location.origin).href);

async function read(): Promise<File[]> {
    const cache = await caches.open(cacheName());
    const index = (request: Request) => Number(new URL(request.url).pathname.split("/").pop());
    const requests = [...await cache.keys()].sort((a, b) => index(a) - index(b));
    const files = await Promise.all(requests.map(async (request) => {
        const response = await cache.match(request);
        if (!response) return null;
        return new File([await response.blob()], decodeURIComponent(response.headers.get("x-grove-name") ?? "") || "shared",
            { type: response.headers.get("content-type") ?? "" });
    }));
    return files.filter((file) => file !== null);
}

function clear() {
    const url = new URL(location.href);
    url.searchParams.delete(MARKER);
    history.replaceState(history.state, "", url);
    void caches.delete(cacheName()).catch(() => undefined);
}

function load() {
    if (loading || !new URL(location.href).searchParams.has(MARKER)) return;
    loading = true;
    // 공유 시트는 설치된 앱 창만 연다. 브라우저 탭에서 같은 주소로 들어온 요청(다른 사이트가 보낸 form 등)은 읽지 않고 버린다.
    if (!shortcutWindow()) return clear();
    void read().catch(() => []).then((files) => {
        pending = { files, failed: files.length === 0 };
        for (const notify of subs) notify();
    });
}

/// 입력창 하나만 받는다. 가져갈 때 주소 표시와 cache를 지워, 그 전에 화면이 다시 열려도 사진을 잃지 않는다.
export function takeSharedFiles(): SharedFiles | null {
    const taken = pending;
    if (!taken) return null;
    pending = null;
    clear();
    for (const notify of subs) notify();
    return taken;
}

const subscribe = (notify: () => void) => {
    subs.add(notify);
    return () => { subs.delete(notify); };
};

/// 아직 아무 입력창도 가져가지 않은 공유 사진.
export function useSharedFiles(): SharedFiles | null {
    useEffect(load, []);
    return useSyncExternalStore(subscribe, () => pending, () => null);
}
