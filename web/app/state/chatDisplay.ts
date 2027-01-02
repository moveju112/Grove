import { useEffect, useMemo } from "react";
import { api, newKey } from "../api/client";
import { storedProgressVisibility } from "./device";
import { serverStorage } from "./serverStorage";
import { useQuery } from "./store";

const PROGRESS = ["expanded", "collapse", "detailed", "hidden"] as const;
const WORK_FLOW = ["files", "summary", "steps"] as const;
export type ProgressDisplay = (typeof PROGRESS)[number];
export type WorkFlowStyle = (typeof WORK_FLOW)[number];
export type ChatDisplay = { progress: ProgressDisplay; workFlow: WorkFlowStyle };
type Item = { key: string; effective: unknown; layers: Record<string, { revision: number } | undefined> };

const PROGRESS_KEY = "display.progress";
// 설정을 읽기 전에 직전 모양으로 그려 대화가 다시 접히거나 밀리지 않게 한다.
const COPY_KEY = "grove.chat-display";

const oneOf = <T extends string>(values: readonly T[], value: unknown): T | undefined => values.find((item) => item === value);

// 기기마다 저장하던 값. 데몬에 옮기기 전까지만 쓴다.
let legacy = oneOf(PROGRESS, storedProgressVisibility());

export function chatDisplay(items: readonly Item[] | undefined, previous?: Partial<ChatDisplay>): ChatDisplay {
    const value = (key: string) => items?.find((item) => item.key === key)?.effective;
    return {
        progress: oneOf(PROGRESS, value(PROGRESS_KEY)) ?? oneOf(PROGRESS, previous?.progress) ?? legacy ?? "collapse",
        workFlow: oneOf(WORK_FLOW, value("display.work_flow")) ?? oneOf(WORK_FLOW, previous?.workFlow) ?? "files",
    };
}

/// 데몬에 아직 정한 값이 없을 때만 이 기기의 값을 올린다. 먼저 연결한 기기의 값이 남고 나머지는 그 값을 따른다.
export async function adoptDeviceProgress(items: readonly Item[]): Promise<void> {
    const item = items.find(({ key }) => key === PROGRESS_KEY);
    const value = legacy;
    if (!item || !value) return;
    legacy = undefined;
    // 정한 적이 없으면 revision이 0이다. 기본값으로 되돌린 설정은 revision이 남아 다시 덮지 않는다.
    if (item.layers.server?.revision === 0 && value !== item.effective) {
        try { await api.put(`/settings/server/-/${PROGRESS_KEY}`, { expected_revision: 0, value }, { key: newKey() }); }
        catch { /* 다른 기기가 먼저 정했거나 바꿀 권한이 없으면 데몬의 값을 따른다. */ }
    }
}

function previousCopy(): Partial<ChatDisplay> | undefined {
    try { return JSON.parse(serverStorage().getItem(COPY_KEY) ?? "null") as Partial<ChatDisplay> | null ?? undefined; }
    catch { return undefined; }
}

/// 대화 표시 설정. 같은 데몬에 연결한 기기는 모두 같은 값을 쓴다.
export function useChatDisplay(): ChatDisplay {
    const { data } = useQuery<{ items: Item[] }>("settings:chat-display", () => api.get("/settings/effective"));
    const display = useMemo(() => chatDisplay(data?.items, data ? undefined : previousCopy()), [data]);
    useEffect(() => {
        if (!data) return;
        try { serverStorage().setItem(COPY_KEY, JSON.stringify(display)); } catch { /* 저장소를 못 쓰면 다음에 다시 읽는다. */ }
        void adoptDeviceProgress(data.items);
    }, [data, display]);
    return display;
}
