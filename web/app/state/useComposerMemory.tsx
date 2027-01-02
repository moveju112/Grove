import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { authGeneration, isLoggedIn } from "../api/client";
import { composerDrafts } from "./composerDrafts";
import { ComposerMemory, trackComposerMemory } from "./composerMemory";
import { serverStorage } from "./serverStorage";

const Context = createContext<ComposerMemory | null>(null);

// SavedLayout가 소유한다. 인증이 끝난 뒤에는 이전 사용자의 입력을 기기에 쓰지 않는다.
export function ComposerMemoryProvider({ copies, children }: { copies: string[]; children: ReactNode }) {
    const [memory] = useState(() => {
        const owner = authGeneration();
        return new ComposerMemory(() => isLoggedIn() && authGeneration() === owner ? composerDrafts(serverStorage()) : null);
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
