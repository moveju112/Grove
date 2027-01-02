// 중간 응답의 변경분 적용. 만드는 쪽과 형식 설명은 src/events/partial_delta.rs에 있다.

type Change = { v: unknown } | { s: string } | { o: Record<string, Change>; d?: string[] } | { n: number; i: [number, Change][]; p: unknown[] };

/// 직전 snapshot은 고치지 않는다. 바뀌지 않은 필드와 항목은 같은 객체를 유지해 그 부분을 다시 그리지 않게 한다.
export function applyPartialDelta(old: unknown, change: Change): unknown {
    if ("v" in change) return change.v;
    if ("s" in change) {
        if (typeof old !== "string") throw new Error("partial delta base mismatch");
        return old + change.s;
    }
    if ("o" in change) {
        if (typeof old !== "object" || old === null || Array.isArray(old)) throw new Error("partial delta base mismatch");
        const next: Record<string, unknown> = { ...old };
        for (const key of change.d ?? []) delete next[key];
        for (const [key, value] of Object.entries(change.o)) next[key] = applyPartialDelta(next[key], value);
        return next;
    }
    if (!Array.isArray(old) || old.length < change.n) throw new Error("partial delta base mismatch");
    const next: unknown[] = old.slice(0, change.n);
    for (const [index, value] of change.i) next[index] = applyPartialDelta(next[index], value);
    return next.concat(change.p);
}

/// 연결 하나에서 받은 대화별 마지막 snapshot. 연결이 바뀌면 새로 만든다.
export class PartialSnapshots {
    private latest = new Map<string, unknown>();

    full(sessionId: string, snapshot: unknown): unknown {
        if (snapshot === null) this.latest.delete(sessionId);
        else this.latest.set(sessionId, snapshot);
        return snapshot;
    }

    /// 기준이 없거나 맞지 않으면 던진다. 호출자는 연결을 다시 맺어 전체 snapshot부터 받는다.
    delta(sessionId: string, change: unknown): unknown {
        if (!this.latest.has(sessionId)) throw new Error("partial delta without base");
        const next = applyPartialDelta(this.latest.get(sessionId), change as Change);
        this.latest.set(sessionId, next);
        return next;
    }
}
