import { beforeEach, describe, expect, it, vi } from "vitest";

const put = vi.fn(async (..._args: unknown[]) => ({}));
vi.mock("../api/client", () => ({ api: { get: vi.fn(), put }, newKey: () => "key" }));
vi.mock("./store", () => ({ useQuery: vi.fn() }));

const item = (key: string, effective: unknown, revision = 0) => ({ key, effective, layers: { server: { revision } } });

async function load(stored?: unknown) {
    vi.resetModules();
    const values = new Map(stored === undefined ? [] : [["grove.device.prefs", JSON.stringify({ progressVisibility: stored })]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null });
    return import("./chatDisplay");
}

describe("데몬이 공유하는 대화 표시", () => {
    beforeEach(() => put.mockClear());

    it("데몬의 값을 쓰고 모르는 값과 예전 서버에는 기본값을 쓴다", async () => {
        const { chatDisplay } = await load();
        expect(chatDisplay([item("display.progress", "detailed"), item("display.work_flow", "steps")])).toEqual({ progress: "detailed", workFlow: "steps" });
        expect(chatDisplay([item("display.progress", "?")])).toEqual({ progress: "collapse", workFlow: "files" });
        expect(chatDisplay(undefined, { progress: "hidden", workFlow: "summary" })).toEqual({ progress: "hidden", workFlow: "summary" });
    });

    it("정한 값이 없는 데몬에만 이 기기의 값을 한 번 옮긴다", async () => {
        const first = await load("detailed");
        expect(first.chatDisplay(undefined).progress).toBe("detailed");
        await first.adoptDeviceProgress([item("display.progress", "collapse")]);
        await first.adoptDeviceProgress([item("display.progress", "collapse")]);
        expect(put.mock.calls).toEqual([["/settings/server/-/display.progress", { expected_revision: 0, value: "detailed" }, { key: "key" }]]);

        put.mockClear();
        for (const [stored, items] of [
            ["expanded", [item("display.progress", "detailed", 1)]], ["expanded", [item("display.progress", "collapse", 2)]], ["collapse", [item("display.progress", "collapse")]],
            [undefined, [item("display.progress", "collapse")]], ["detailed", []],
        ] as const) await (await load(stored)).adoptDeviceProgress([...items]);
        expect(put).not.toHaveBeenCalled();
    });
});
