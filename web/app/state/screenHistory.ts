// 좁은 화면에서 브라우저·기기의 뒤로 가기로 직전에 보던 대화로 돌아간다.
// 주소는 바꾸지 않고 history 항목에 보던 화면만 적는다. 넓은 화면은 여러 영역을 함께 보므로 쓰지 않는다.
import { useCallback, useEffect, useRef, useState } from "react";
import * as L from "./layout";

type Target = Omit<L.Tab, "id">;
type Entry = { at: number; target: Target };

export const screenId = (t: Target) => [t.kind, t.project_id ?? "", t.resource_id ?? ""].join("|");

/// 화면이 바뀌었을 때 새 항목을 쌓을지, 지금 항목을 고칠지 정한다.
export function historyStep(before: { target: Target; tabId: string } | null, tab: L.Tab, tabs: readonly L.Tab[]): "none" | "replace" | "push" {
    if (!before) return "replace";
    if (screenId(before.target) === screenId(tab)) return "none";
    // 새 대화가 첫 전송으로 대화가 됐거나, 보던 탭을 닫아 옆 탭이 나온 것은 이동이 아니다.
    const closed = before.target.project_id === tab.project_id && !tabs.some((item) => item.id === before.tabId);
    return before.tabId === tab.id || closed ? "replace" : "push";
}

const entry = () => (history.state as { grove?: Entry } | null)?.grove;
const write = (step: "replace" | "push", at: number, { id: _id, ...target }: L.Tab) => {
    // 라우터가 쓰는 값은 그대로 둔다.
    const state = { ...history.state, grove: { at, target } satisfies Entry };
    if (step === "push") history.pushState(state, "");
    else history.replaceState(state, "");
};

/// 열린 창이 있으면 그 창만 닫는다. Android Chrome은 뒤로 가기로 창을 먼저 닫아 주지만 다른 브라우저는 그러지 않는다.
function closeTopDialog(): boolean {
    const dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog:modal")].at(-1);
    dialog?.dispatchEvent(new Event("cancel", { cancelable: true }));
    return !!dialog;
}

export function useScreenHistory(enabled: boolean, layout: L.Layout | undefined, restore: (target: Target) => Promise<unknown>) {
    const [moving, setMoving] = useState(0);
    const shown = useRef<{ target: Target; tabId: string } | null>(null);
    const tabsSeen = useRef<readonly L.Tab[]>([]);
    const closed = useRef(new Set<string>());
    const at = useRef(0);
    const popping = useRef(false);
    const latestRestore = useRef(restore);
    latestRestore.current = restore;
    /// 프로젝트를 먼저 바꾸고 대화를 여는 이동은 다 끝난 화면만 기록한다.
    const track = useCallback(async <T,>(move: Promise<T>): Promise<T> => {
        setMoving((n) => n + 1);
        try { return await move; }
        finally { setMoving((n) => n - 1); }
    }, []);
    useEffect(() => {
        const tab = enabled && layout ? L.mobileView(layout).tab : undefined;
        if (!tab || moving) return;
        const tabs = L.allTabs(layout!);
        const open = new Set(tabs.map(screenId));
        for (const seen of tabsSeen.current) if (seen.project_id === tab.project_id && !open.has(screenId(seen))) closed.current.add(screenId(seen));
        for (const id of open) closed.current.delete(id);
        tabsSeen.current = tabs;
        const first = !shown.current;
        let step = historyStep(shown.current, tab, tabs);
        if (first) at.current = entry()?.at ?? 0;
        // 시작하면서 이어 볼 대화를 고르는 동안과 뒤로 가기로 연 화면은 쌓지 않는다.
        if (step === "push" && (popping.current || navigator.userActivation?.hasBeenActive === false)) step = "replace";
        popping.current = false;
        shown.current = { target: tab, tabId: tab.id };
        if (step === "push") at.current++;
        if (step !== "none") write(step, at.current, tab);
    }, [enabled, layout, moving]);
    useEffect(() => {
        if (!enabled) return;
        let returning = false;
        const pop = () => {
            const next = entry();
            if (!next) return;
            const direction = next.at < at.current ? -1 : 1;
            at.current = next.at;
            if (returning) { returning = false; return; }
            if (closeTopDialog()) {
                returning = true;
                history.go(-direction);
                return;
            }
            const id = screenId(next.target);
            if (shown.current && screenId(shown.current.target) === id || closed.current.has(id)) {
                // 닫은 대화는 되살리지 않고 그 앞으로 간다.
                if (direction > 0 || next.at > 0) history.go(direction);
                return;
            }
            popping.current = true;
            void track(latestRestore.current(next.target));
        };
        window.addEventListener("popstate", pop);
        return () => window.removeEventListener("popstate", pop);
    }, [enabled, track]);
    return track;
}
