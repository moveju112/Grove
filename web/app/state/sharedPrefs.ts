import { useEffect, useRef, useSyncExternalStore } from "react";
import { ApiError, api, authGeneration, isTransportError, newKey, onAuthChange } from "../api/client";
import type { ModelSelection } from "../api/generated";
import { storedDevicePrefs } from "./device";
import { PROJECT_ORDER, PROJECT_SORT, parseProjectOrder, type ProjectSort } from "./projectOrder";
import { DEFAULT_RECENT_WINDOW, DEFAULT_RECENT_WINDOWS, isRecentWindow, normalizeRecentWindows, type RecentWindow } from "./recentWindow";
import { isEffort, type FollowKind } from "./sendOptions";
import { serverStorage } from "./serverStorage";
import { invalidate, useQuery } from "./store";

// 같은 데몬에 연결한 기기가 함께 쓰는 선택. 원천은 데몬 설정이고, 기기에는 첫 화면을 바로 그릴 직전 값만 남긴다.
export type SharedPrefs = {
    runningSendMode: FollowKind;
    recentWindows: RecentWindow[];
    recentWindow: RecentWindow;
    showAllModels: boolean;
    projectSort: ProjectSort;
    projectOrder: string[];
    /// 새 대화가 시작하는 마지막 모델·추론·속도.
    lastModel: ModelSelection | null;
};
type Name = keyof SharedPrefs;
type Item = { key: string; effective: unknown; layers: Record<string, { revision: number } | undefined> };
type Definition<T> = { key: string; fallback: T; parse: (value: unknown) => T | undefined; legacy: () => unknown };

const COPY_KEY = "grove.shared-prefs";
export const LAST_OPTIONS_KEY = "grove.composer.options";
const oneOf = <T extends string>(...values: T[]) => (value: unknown) => values.find((item) => item === value);

function lastModel(value: unknown): ModelSelection | undefined {
    const v = value as Partial<ModelSelection> | null;
    if (!v || typeof v !== "object" || typeof v.profile_id !== "string" || !v.profile_id) return undefined;
    return { profile_id: v.profile_id, model: typeof v.model === "string" ? v.model : null,
        ...(isEffort(v.effort) ? { effort: v.effort } : {}), ...(typeof v.service_tier === "string" ? { service_tier: v.service_tier } : {}) };
}

// legacy는 데몬이 공유하기 전에 기기마다 저장하던 값이다. 데몬에 아직 정한 값이 없을 때만 올린다.
const DEFINITIONS: { [K in Name]: Definition<SharedPrefs[K]> } = {
    runningSendMode: { key: "composer.running_send", fallback: "steer", parse: oneOf<FollowKind>("queue", "steer", "interrupt"),
        legacy: () => storedDevicePrefs().runningSendMode },
    recentWindows: { key: "display.recent_windows", fallback: [...DEFAULT_RECENT_WINDOWS],
        parse: (value) => Array.isArray(value) ? normalizeRecentWindows(value) : undefined, legacy: () => storedDevicePrefs().recentWindows },
    recentWindow: { key: "display.recent_window", fallback: DEFAULT_RECENT_WINDOW,
        parse: (value) => isRecentWindow(value) ? value : undefined, legacy: () => storedDevicePrefs().recentWindow },
    showAllModels: { key: "display.all_models", fallback: false,
        parse: (value) => typeof value === "boolean" ? value : undefined, legacy: () => storedDevicePrefs().showAllModels },
    projectSort: { key: "display.project_sort", fallback: "name", parse: oneOf<ProjectSort>("name", "recent", "manual"),
        legacy: () => serverStorage().getItem(PROJECT_SORT) },
    projectOrder: { key: "display.project_order", fallback: [], parse: parseProjectOrder,
        legacy: () => JSON.parse(serverStorage().getItem(PROJECT_ORDER) ?? "null") },
    lastModel: { key: "composer.last_model", fallback: null, parse: lastModel,
        legacy: () => {
            const old = JSON.parse(serverStorage().getItem(LAST_OPTIONS_KEY) ?? "null");
            return old && { profile_id: old.profileId, model: old.model, effort: old.effort, service_tier: old.serviceTier };
        } },
};
const NAMES = Object.keys(DEFINITIONS) as Name[];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

let values: SharedPrefs | null = null;
const listeners = new Set<() => void>();
// 데몬이 마지막으로 알려 준 값과 revision. 없으면 아직 읽지 않았거나 이 설정을 모르는 예전 데몬이다.
let confirmed = new Map<Name, { value: unknown; revision: number }>();
// 아직 데몬이 확인하지 않은 이 기기의 선택. 연결이 끊긴 동안에는 남겨 두고 다음 조회 때 다시 보낸다.
let pending = new Map<Name, { value: unknown; adopt: boolean; rechecked?: boolean }>();
let sending = new Set<Name>();
let onError: ((message: string) => void) | null = null;

onAuthChange((session) => {
    if (session) return;
    values = null;
    confirmed = new Map();
    pending = new Map();
    sending = new Set();
});

function read(from: () => unknown): unknown {
    try { return from(); } catch { return undefined; }
}

export function sharedPrefs(): SharedPrefs {
    if (values) return values;
    const copy = read(() => JSON.parse(serverStorage().getItem(COPY_KEY) ?? "null")) as Record<string, unknown> | null | undefined;
    const initial = Object.fromEntries(NAMES.map((name) => {
        const { parse, legacy, fallback } = DEFINITIONS[name];
        return [name, parse(copy?.[name]) ?? parse(read(legacy)) ?? fallback];
    })) as unknown as SharedPrefs;
    return values = initial;
}

function publish(changes: Partial<Record<Name, unknown>>) {
    const current = sharedPrefs();
    // 내용이 같으면 구독 중인 참조를 보존해 다시 그리거나 조회하지 않는다.
    const changed = Object.entries(changes).filter(([name, value]) => !same(current[name as Name], value));
    if (!changed.length) return;
    values = { ...current, ...Object.fromEntries(changed) } as SharedPrefs;
    try { serverStorage().setItem(COPY_KEY, JSON.stringify(values)); } catch { /* 저장소를 못 쓰면 다음에 데몬에서 읽는다. */ }
    for (const listener of listeners) listener();
}

/// 데몬 설정을 읽은 결과를 반영한다. 정한 적 없는 값은 이 기기의 값을 올리고, 먼저 올린 기기의 값이 남는다.
export function receiveSharedPrefs(items: readonly Item[]) {
    const changes: Partial<Record<Name, unknown>> = {};
    for (const name of NAMES) {
        const { key, parse, fallback } = DEFINITIONS[name];
        const item = items.find((row) => row.key === key);
        if (!item) continue;
        const revision = item.layers.server?.revision ?? 0;
        // 저장보다 먼저 출발한 조회가 늦게 도착하면 버린다.
        if (revision < (confirmed.get(name)?.revision ?? 0)) continue;
        const value = parse(item.effective) ?? fallback;
        confirmed.set(name, { value, revision });
        const mine = sharedPrefs()[name];
        if (revision === 0 && !pending.has(name) && !same(mine, fallback)) pending.set(name, { value: mine, adopt: true });
        if (pending.has(name)) void send(name);
        else changes[name] = value;
    }
    publish(changes);
}

async function send(name: Name) {
    if (sending.has(name)) return;
    const owner = authGeneration();
    const active = sending;
    active.add(name);
    try {
        for (let conflicts = 0; ;) {
            const attempt = pending.get(name);
            const base = confirmed.get(name);
            if (!attempt || !base) return;
            try {
                const { item } = await api.put<{ item: Item }>(`/settings/server/-/${DEFINITIONS[name].key}`,
                    { expected_revision: base.revision, value: attempt.value }, { key: newKey() });
                if (owner !== authGeneration()) return;
                confirmed.set(name, { value: attempt.value, revision: item.layers.server!.revision });
                if (pending.get(name) === attempt) pending.delete(name);
            } catch (error) {
                if (owner !== authGeneration()) return;
                // 같은 값을 다시 저장해도 안전하다. 끊겼으면 다시 연결될 때, 결과만 모르면 지금 한 번 다시 읽으면서 보낸다.
                if (isTransportError(error, true)) {
                    if (!isTransportError(error) && !attempt.rechecked) { attempt.rechecked = true; invalidate("settings"); }
                    return;
                }
                const current = error instanceof ApiError && error.code === "revision_conflict"
                    ? (error.details as { current?: Item } | undefined)?.current : undefined;
                if (current?.layers.server) {
                    const { parse, fallback } = DEFINITIONS[name];
                    confirmed.set(name, { value: parse(current.effective) ?? fallback, revision: current.layers.server.revision });
                }
                // 직접 고른 값은 최신 revision으로 다시 보낸다. 옮기던 옛 값은 먼저 정한 기기에 양보한다.
                if (current && !attempt.adopt && ++conflicts < 4) continue;
                if (pending.get(name) !== attempt) continue;
                pending.delete(name);
                publish({ [name]: confirmed.get(name)!.value });
                if (!attempt.adopt) onError?.(error instanceof ApiError ? error.message : "설정을 저장하지 못했어요.");
                invalidate("settings");
            }
        }
    } finally { active.delete(name); }
}

/// 이 기기에는 바로 적용하고 데몬에 저장한다. 이 설정을 모르는 예전 데몬에서는 이 기기에만 남는다.
export function setSharedPref<K extends Name>(name: K, value: SharedPrefs[K]) {
    if (!pending.has(name) && same(sharedPrefs()[name], value)) return;
    if (confirmed.has(name)) pending.set(name, { value, adopt: false });
    publish({ [name]: value });
    void send(name);
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function useSharedPrefs<K extends Name>(...names: K[]): Pick<SharedPrefs, K> {
    const previous = useRef<SharedPrefs | null>(null);
    const select = () => {
        const next = sharedPrefs();
        if (!previous.current || names.some((name) => previous.current![name] !== next[name])) previous.current = next;
        return previous.current;
    };
    return useSyncExternalStore(subscribe, select, select);
}

/// 작업 공간에서 한 번만 연결한다. `setting.changed` 이벤트가 이 조회를 다시 읽게 한다.
export function useSharedPrefsSync(notice: (message: string) => void) {
    const { data } = useQuery<{ items: Item[] }>("settings:chat-display", () => api.get("/settings/effective"));
    useEffect(() => { onError = notice; return () => { onError = null; }; }, [notice]);
    useEffect(() => { if (data) receiveSharedPrefs(data.items); }, [data]);
}
