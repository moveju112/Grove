import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { authGeneration, isLoggedIn, lastAuthEnd } from "../api/client";
import { composerDrafts } from "./composerDrafts";
import { ComposerMemory, trackComposerMemory } from "./composerMemory";
import { serverStorage } from "./serverStorage";

const Context = createContext<ComposerMemory | null>(null);

// SavedLayout가 소유한다. 로그아웃한 뒤에는 이전 사용자의 입력을 기기에 쓰지 않는다.
export function ComposerMemoryProvider({ copies, children }: { copies: string[]; children: ReactNode }) {
    const [memory] = useState(() => {
        const owner = authGeneration();
        return new ComposerMemory(() => {
            // 만료는 다시 로그인해 이어 쓰도록 마지막 글까지 남긴다. 로그아웃은 사본을 지운 뒤라 쓰지 않는다.
            const allowed = isLoggedIn() ? authGeneration() === owner : lastAuthEnd() !== "logout";
            return allowed ? composerDrafts(serverStorage()) : null;
        });
    });
    useEffect(() => memory.retain(new Set(copies)), [memory, copies]);
    useEffect(() => trackComposerMemory(memory), [memory]);
    useEffect(() => {
        memory.sweep();
        const leave = () => { if (document.visibilityState === "hidden") memory.flush(); };
        const flush = () => { memory.flush(); };
        document.addEventListener("visibilitychange", leave);
        window.addEventListener("pagehide", flush);
        return () => {
            document.removeEventListener("visibilitychange", leave);
            window.removeEventListener("pagehide", flush);
            memory.flush();
        };
    }, [memory]);
    return <Context.Provider value={memory}>{children}</Context.Provider>;
}

export function useComposerMemoryStore() {
    const memory = useContext(Context);
    if (!memory) throw new Error("ComposerMemoryProvider is required");
    return memory;
}

export function useComposerMemory<T>(resource: string, copyId: string, field: string, initial: () => T) {
    const cell = useComposerMemoryStore().cell(resource, copyId, field, initial);
    const value = useSyncExternalStore(cell.subscribe, cell.read, cell.read);
    return [value, cell.set] as const;
}
