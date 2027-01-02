import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyPartialDelta, PartialSnapshots } from "./partialDelta";

// 서버 시험(src/events/partial_delta.rs)과 같은 사례를 쓴다.
const cases = JSON.parse(readFileSync(new URL("../../../tests/fixtures/partial_delta.json", import.meta.url), "utf8")) as
    { name: string; old: unknown; new: unknown; change: Parameters<typeof applyPartialDelta>[1] | null }[];

describe("partial delta", () => {
    it.each(cases.filter(({ change }) => change))("$name", ({ old, new: next, change }) => {
        const before = structuredClone(old);
        expect(applyPartialDelta(old, change!)).toEqual(next);
        expect(old).toEqual(before);
    });

    it("바뀌지 않은 항목은 같은 객체를 유지한다", () => {
        const old = { text: "가", cli_activity: [{ name: "Bash" }] };
        const next = applyPartialDelta(old, { o: { text: { s: "나" } } }) as typeof old;
        expect(next.text).toBe("가나");
        expect(next.cli_activity).toBe(old.cli_activity);
    });

    it("기준이 없거나 형식이 다르면 적용하지 않는다", () => {
        const snapshots = new PartialSnapshots();
        expect(() => snapshots.delta("s", { o: {} })).toThrow();
        snapshots.full("s", { text: "가" });
        expect(snapshots.delta("s", { o: { text: { s: "나" } } })).toEqual({ text: "가나" });
        expect(() => snapshots.delta("s", { o: { text: { n: 1, i: [], p: [] } } })).toThrow();
        snapshots.full("s", null);
        expect(() => snapshots.delta("s", { o: {} })).toThrow();
    });
});
