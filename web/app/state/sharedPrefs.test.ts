import { beforeEach, describe, expect, it, vi } from "vitest";

const { put } = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock("../api/client", async (original) => ({ ...await original<object>(), api: { get: vi.fn(), put }, newKey: () => "key" }));

type Row = { key: string; effective: unknown; layers: { server: { revision: number } } };
// 데몬은 정한 값이 없어도 revision 0인 server 층을 준다.
const row = (key: string, effective: unknown, revision = 0): Row => ({ key, effective, layers: { server: { revision } } });
const SEND = "composer.running_send";
const saved = (key: string, value: unknown, revision: number) => ({ item: row(key, value, revision) });

async function load(stored: Record<string, unknown> = {}) {
    vi.resetModules();
    const data = new Map(Object.entries(stored).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]));
    vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) });
    const client = await import("../api/client");
    return { ...await import("./sharedPrefs"), ApiError: client.ApiError, data };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("같은 데몬의 기기가 공유하는 선택", () => {
    beforeEach(() => { put.mockReset(); });

    it("예전에 기기에 저장한 값을 잘못된 값만 빼고 이어받는다", async () => {
        const { sharedPrefs } = await load({
            "grove.device.prefs": { runningSendMode: "queue", recentWindow: "all", recentWindows: ["30m", "12h"], showAllModels: "x" },
            "grove.projectSort": "manual", "grove.layout.projectOrder": ["b", "a"],
            "grove.composer.options": { mode: "model", profileId: "p", model: "m", effort: "high", serviceTier: null },
        });
        expect(sharedPrefs()).toEqual({ runningSendMode: "queue", recentWindow: "4h", recentWindows: ["30m", "12h"], showAllModels: false,
            projectSort: "manual", projectOrder: ["b", "a"], lastModel: { profile_id: "p", model: "m", effort: "high" } });
    });

    it("손상된 저장값에는 기본값을 쓴다", async () => {
        const { sharedPrefs } = await load({ "grove.device.prefs": "{", "grove.layout.projectOrder": "{", "grove.composer.options": "{", "grove.shared-prefs": "{" });
        expect(sharedPrefs()).toMatchObject({ runningSendMode: "steer", projectOrder: [], lastModel: null });
    });

    it("데몬에 정한 값이 없을 때만 이 기기의 값을 올린다", async () => {
        put.mockResolvedValue(saved(SEND, "queue", 1));
        const first = await load({ "grove.device.prefs": { runningSendMode: "queue" } });
        first.receiveSharedPrefs([row(SEND, "steer")]);
        await settle();
        expect(put.mock.calls).toEqual([[`/settings/server/-/${SEND}`, { expected_revision: 0, value: "queue" }, { key: "key" }]]);
        expect(first.sharedPrefs().runningSendMode).toBe("queue");

        put.mockClear();
        const second = await load({ "grove.device.prefs": { runningSendMode: "queue" } });
        second.receiveSharedPrefs([row(SEND, "interrupt", 1)]);
        await settle();
        expect(put).not.toHaveBeenCalled();
        expect(second.sharedPrefs().runningSendMode).toBe("interrupt");
    });

    it("옛 값을 올리다 충돌하면 먼저 정한 기기를 따르고, 직접 고른 값은 최신 revision으로 다시 저장한다", async () => {
        const { ApiError, ...shared } = await load({ "grove.device.prefs": { runningSendMode: "queue" } });
        const conflict = new ApiError(409, "revision_conflict", "충돌", false, { current: row(SEND, "interrupt", 3) });
        put.mockRejectedValueOnce(conflict);
        shared.receiveSharedPrefs([row(SEND, "steer")]);
        await settle();
        expect(shared.sharedPrefs().runningSendMode).toBe("interrupt");

        put.mockReset();
        put.mockRejectedValueOnce(new ApiError(409, "revision_conflict", "충돌", false, { current: row(SEND, "steer", 7) })).mockResolvedValueOnce(saved(SEND, "queue", 8));
        shared.setSharedPref("runningSendMode", "queue");
        expect(shared.sharedPrefs().runningSendMode).toBe("queue");
        await settle();
        expect(put.mock.calls.map(([, body]) => body)).toEqual([{ expected_revision: 3, value: "queue" }, { expected_revision: 7, value: "queue" }]);
        // 저장 전에 출발한 조회가 늦게 와도 되돌리지 않는다.
        shared.receiveSharedPrefs([row(SEND, "steer", 7)]);
        expect(shared.sharedPrefs().runningSendMode).toBe("queue");
    });

    it("저장 중에 바꾼 선택은 마지막 값만 이어서 저장한다", async () => {
        const shared = await load();
        shared.receiveSharedPrefs([row(SEND, "steer", 1)]);
        let release!: (value: unknown) => void;
        put.mockReturnValueOnce(new Promise((resolve) => { release = resolve; })).mockResolvedValueOnce(saved(SEND, "steer", 3));
        for (const mode of ["queue", "interrupt", "steer"] as const) shared.setSharedPref("runningSendMode", mode);
        release(saved(SEND, "queue", 2));
        await settle();
        expect(put.mock.calls.map(([, body]) => body)).toEqual([{ expected_revision: 1, value: "queue" }, { expected_revision: 2, value: "steer" }]);
    });

    it("거절되면 데몬 값으로 돌아오고, 연결이 끊기면 남겨 두었다가 다시 보낸다", async () => {
        const { ApiError, ...shared } = await load();
        shared.receiveSharedPrefs([row(SEND, "steer", 1)]);
        put.mockRejectedValueOnce(new ApiError(403, "forbidden", "권한 없음"));
        shared.setSharedPref("runningSendMode", "queue");
        await settle();
        expect(shared.sharedPrefs().runningSendMode).toBe("steer");

        put.mockRejectedValueOnce(new ApiError(0, "network_error", "끊김"));
        shared.setSharedPref("runningSendMode", "queue");
        await settle();
        expect(shared.sharedPrefs().runningSendMode).toBe("queue");
        put.mockResolvedValueOnce(saved(SEND, "queue", 2));
        shared.receiveSharedPrefs([row(SEND, "steer", 1)]);
        await settle();
        expect(put).toHaveBeenCalledTimes(3);
        expect(shared.sharedPrefs().runningSendMode).toBe("queue");
    });

    it("이 설정을 모르는 예전 데몬에서는 이 기기에만 남긴다", async () => {
        const shared = await load();
        shared.receiveSharedPrefs([]);
        shared.setSharedPref("showAllModels", true);
        await settle();
        expect(put).not.toHaveBeenCalled();
        expect(JSON.parse(shared.data.get("grove.shared-prefs")!)).toMatchObject({ showAllModels: true });
    });
});
