import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saveCredential = vi.fn(async () => undefined);
vi.mock("../api/e2ee-credentials", () => ({ loadCredential: async () => "", saveCredential }));

class MemoryStorage implements Storage {
    private values = new Map<string, string>();
    get length() { return this.values.size; }
    key(index: number) { return [...this.values.keys()][index] ?? null; }
    getItem(key: string) { return this.values.get(key) ?? null; }
    setItem(key: string, value: string) { this.values.set(key, String(value)); }
    removeItem(key: string) { this.values.delete(key); }
    clear() { this.values.clear(); }
    entries() { return Object.fromEntries(this.values); }
}

const a = { endpoint: "wss://relay.example/api/e2ee/" + "a".repeat(64), key: btoa("a".repeat(32)) };
const b = { endpoint: "wss://relay.example/api/e2ee/" + "b".repeat(64), key: btoa("b".repeat(32)) };
let local: MemoryStorage;
let session: MemoryStorage;

/// 새 문서를 연 것처럼 모듈 상태(고정된 데몬)를 버리고 다시 읽는다.
async function load() {
    vi.resetModules();
    return { transport: await import("../api/transport"), storage: await import("./serverStorage") };
}

beforeEach(() => {
    local = new MemoryStorage();
    session = new MemoryStorage();
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);
    vi.stubGlobal("location", { reload: vi.fn(), hostname: "grove.choondoggy.com" });
    saveCredential.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("한 브라우저의 여러 데몬", () => {
    it("이전 버전의 단일 연결은 다시 페어링하지 않고 기존 기기 사본을 그대로 쓰는 첫 데몬이 된다", async () => {
        local.setItem("grove.e2ee.connection.v1", JSON.stringify(a));
        local.setItem("grove.draft.definition.agent.x", "A 초안");
        const { transport, storage } = await load();
        expect(transport.connection()).toEqual(a);
        expect(Object.keys(transport.connection()!)).toEqual(["endpoint", "key"]);
        expect(transport.currentServer()?.id).toBe(transport.PRIMARY_SERVER);
        expect(storage.serverStorage().getItem("grove.draft.definition.agent.x")).toBe("A 초안");
    });

    it("새 데몬을 더해도 연 문서는 바뀌지 않고, 다시 로드하면 새 데몬과 그 데몬의 사본만 보인다", async () => {
        let { transport, storage } = await load();
        transport.configureConnection(a);
        storage.serverStorage().setItem("grove.layout.d-1", "A 배치");
        storage.serverStorage().setItem("grove.composer.options", "A 옵션");
        storage.serverStorage().setItem("grove.device.prefs", "기기 설정");
        const added = transport.configureConnection(b);
        expect(transport.connection()).toEqual(a);
        expect(added.name).toBe("데몬 2");

        ({ transport, storage } = await load());
        expect(transport.connection()).toEqual(b);
        const onB = storage.serverStorage();
        expect(onB.getItem("grove.layout.d-1")).toBeNull();
        expect(onB.getItem("grove.composer.options")).toBeNull();
        // 데몬과 관계없는 기기 설정은 같이 쓴다.
        expect(onB.getItem("grove.device.prefs")).toBe("기기 설정");
        onB.setItem("grove.layout.d-1", "B 배치");
        onB.setItem("grove.send.s1#k", "B 전송");
        expect(local.getItem("grove.layout.d-1")).toBe("A 배치");
        const visible = Array.from({ length: onB.length }, (_, i) => onB.key(i));
        expect(visible.sort()).toEqual(["grove.device.prefs", "grove.e2ee.connection.v1", "grove.e2ee.servers.v1", "grove.layout.d-1", "grove.send.s1#k"]);

        // B에서 로그아웃하면 B의 사본만 지운다.
        storage.clearServerCopies(onB);
        expect(onB.getItem("grove.layout.d-1")).toBeNull();
        expect(local.getItem("grove.layout.d-1")).toBe("A 배치");
        expect(local.getItem("grove.composer.options")).toBe("A 옵션");
    });

    it("탭에서 고른 데몬은 다른 탭이 바꾼 새 탭 기본값보다 우선하고, 전환은 탭 상태를 지운 뒤 다시 로드한다", async () => {
        let { transport, storage } = await load();
        transport.configureConnection(a);
        const second = transport.configureConnection(b);
        ({ transport, storage } = await load());
        expect(transport.connection()).toEqual(b);
        session.setItem("grove.layout.selected.d-1", "project-on-b");
        storage.switchServer(transport.PRIMARY_SERVER);
        expect(location.reload).toHaveBeenCalled();
        expect(session.getItem("grove.layout.selected.d-1")).toBeNull();
        // 다른 탭이 새 탭 기본값을 B로 바꿔도 이 탭은 A로 다시 열린다.
        local.setItem("grove.e2ee.connection.v1", JSON.stringify(b));
        ({ transport, storage } = await load());
        expect(transport.connection()).toEqual(a);
        expect(transport.savedServers().map((s) => s.id)).toEqual([transport.PRIMARY_SERVER, second.id]);
    });

    it("데몬을 지우면 그 데몬의 자격·갱신 요청·기기 사본만 지우고, 연결 중인 데몬은 지우지 않는다", async () => {
        let { transport, storage } = await load();
        transport.configureConnection(a);
        const second = transport.configureConnection(b);
        ({ transport, storage } = await load());
        storage.serverStorage().setItem("grove.draft.definition.agent.x", "B 초안");
        local.setItem("grove.auth.refresh.v1:" + JSON.stringify(b), "req-b");
        storage.switchServer(transport.PRIMARY_SERVER);
        ({ transport, storage } = await load());
        storage.serverStorage().setItem("grove.draft.definition.agent.x", "A 초안");
        await expect(transport.removeServer(transport.PRIMARY_SERVER)).rejects.toThrow("지금 연결된 데몬");
        await storage.forgetServer(transport.savedServers().find((s) => s.id === second.id)!);
        expect(transport.savedServers().map((s) => s.id)).toEqual([transport.PRIMARY_SERVER]);
        expect(saveCredential).toHaveBeenCalledWith(`${b.endpoint}|${b.key}`, "");
        expect(Object.keys(local.entries()).filter((k) => k.startsWith("grove.srv.") || k.startsWith("grove.auth.refresh"))).toEqual([]);
        expect(local.getItem("grove.draft.definition.agent.x")).toBe("A 초안");
    });

    it("손상된 데몬 목록은 평문 전송으로 넘어가지 않게 오류로 남긴다", async () => {
        local.setItem("grove.e2ee.servers.v1", "{broken");
        const { transport } = await load();
        expect(() => transport.connection()).toThrow();
    });
});

describe("데몬별 사본 경계", () => {
    // 데몬마다 나눠야 할 기기 사본을 localStorage에 바로 쓰면 다른 데몬의 화면에 섞인다.
    // 기기 전체 설정·연결 정보만 직접 접근하고 나머지는 serverStorage()를 거친다.
    const allowed = new Set([
        "api/transport.ts", "api/refreshSession.ts", "state/serverStorage.ts", "state/device.ts", "state/hosts.ts",
        "state/attention.ts", "components/Hosts.tsx", "components/turn-timing/preference.ts", "components/pwa/lifecycle.ts",
    ]);
    function sources(dir: string): string[] {
        return readdirSync(dir).flatMap((name) => {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) return sources(path);
            return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
        });
    }
    it("허용한 파일 밖에서는 localStorage를 직접 쓰지 않는다", () => {
        const root = join(__dirname, "..");
        const offenders = sources(root).filter((path) => {
            const rel = path.slice(root.length + 1);
            if (allowed.has(rel)) return false;
            return readFileSync(path, "utf8").split("\n").some((line) => !/^\s*(\/\/|\*)/.test(line) && /(?<![\w"])localStorage\b/.test(line));
        });
        expect(offenders).toEqual([]);
    });
});
