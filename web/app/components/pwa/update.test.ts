import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class Worker extends EventTarget {
    state = "installed";
    postMessage = vi.fn();
}
// 브라우저가 보낸 이벤트는 listener 하나가 끝날 때마다 microtask를 비운다. 코드에서 부른 dispatchEvent는 그러지 않는다.
class TaskWorker extends Worker {
    private listeners: (() => void)[] = [];
    override addEventListener(_type: string, listener: EventListenerOrEventListenerObject | null) { this.listeners.push(listener as () => void); }
    override removeEventListener(_type: string, listener: EventListenerOrEventListenerObject | null) { this.listeners = this.listeners.filter((item) => item !== listener); }
    async fire() {
        for (const listener of [...this.listeners]) {
            listener();
            await vi.advanceTimersByTimeAsync(0);
        }
    }
}
const release = vi.hoisted(() => vi.fn());
vi.mock("../../api/client", async (load) => {
    const client = await load<typeof import("../../api/client")>();
    return { ...client, accessToken: () => "paired", api: { ...client.api, get: release } };
});
let pwa: typeof import("../pwa");
let service: EventTarget & { register: ReturnType<typeof vi.fn>; controller: Worker | null };
let registration: EventTarget & { waiting: Worker | null; installing: Worker | null; update: ReturnType<typeof vi.fn> };
let reload: ReturnType<typeof vi.fn>;
const input = vi.hoisted(() => ({ pending: true }));
vi.mock("./pendingInput", () => ({ trackPendingInput: () => undefined, hasPendingInput: () => input.pending }));
beforeEach(async () => {
    vi.resetModules();
    input.pending = true;
    release.mockReset().mockResolvedValue({ newer: false });
    vi.stubEnv("DEV", false);
    vi.useFakeTimers();
    reload = vi.fn();
    registration = Object.assign(new EventTarget(), { waiting: new Worker(), installing: null, update: vi.fn(async () => undefined) });
    service = Object.assign(new EventTarget(), { controller: new Worker(), register: vi.fn(async () => registration) });
    vi.stubGlobal("navigator", { onLine: true, serviceWorker: service });
    vi.stubGlobal("location", { reload });
    pwa = await import("../pwa");
});
afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe("입력 유무에 따른 worker 전환", () => {
    it("이미 제어되는 시작 화면은 캐시를 표시하면서 새 버전을 확인한다", async () => {
        registration.waiting = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        expect(registration.update).toHaveBeenCalledOnce();
        expect(reload).not.toHaveBeenCalled();
    });
    it("등록이 끝날 때 이미 설치 중인 worker도 상태를 관찰한다", async () => {
        const worker = new Worker();
        worker.state = "installing";
        registration.waiting = null;
        registration.installing = worker;
        pwa.registerServiceWorker();
        await Promise.resolve();
        worker.state = "installed";
        registration.waiting = worker;
        registration.installing = null;
        worker.dispatchEvent(new Event("statechange"));
        expect(worker.postMessage).not.toHaveBeenCalled();
        pwa.applyUpdate();
        expect(worker.postMessage).toHaveBeenCalledWith({ type: "skip-waiting" });
    });

    it("updatefound 처리 전에 설치가 끝나도 대기 worker를 놓치지 않는다", async () => {
        registration.waiting = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        const worker = new Worker();
        registration.waiting = worker;
        registration.dispatchEvent(new Event("updatefound"));
        pwa.applyUpdate();
        expect(worker.postMessage).toHaveBeenCalledWith({ type: "skip-waiting" });
    });

    it("입력이 없으면 대기 worker를 바로 한 번만 활성화하고 한 번만 reload한다", async () => {
        input.pending = false;
        pwa.registerServiceWorker();
        await Promise.resolve();
        expect(registration.waiting!.postMessage).toHaveBeenCalledTimes(1);
        expect(registration.waiting!.postMessage).toHaveBeenCalledWith({ type: "skip-waiting" });
        await pwa.checkForUpdate();
        expect(registration.waiting!.postMessage).toHaveBeenCalledTimes(1);
        service.dispatchEvent(new Event("controllerchange"));
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("오프라인이면 입력이 없어도 자동으로 활성화하지 않는다", async () => {
        input.pending = false;
        vi.stubGlobal("navigator", { onLine: false, serviceWorker: service });
        pwa.registerServiceWorker();
        await Promise.resolve();
        expect(registration.waiting!.postMessage).not.toHaveBeenCalled();
    });

    it("작성 중 보류한 업데이트는 입력이 끝난 다음 자동 확인에서 적용한다", async () => {
        pwa.registerServiceWorker();
        await Promise.resolve();
        await pwa.checkForUpdate();
        expect(registration.waiting!.postMessage).not.toHaveBeenCalled();
        input.pending = false;
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        expect(registration.waiting!.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "skip-waiting" });
    });

    it("다른 탭이 먼저 적용해도 작성이 끝나면 자동으로 새 화면을 연다", async () => {
        registration.waiting = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        const worker = new Worker();
        worker.state = "activated";
        service.controller = worker;
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).not.toHaveBeenCalled();
        input.pending = false;
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        expect(reload).toHaveBeenCalledOnce();
    });

    it("다른 탭이 활성화한 worker도 입력이 없으면 바로 reload한다", async () => {
        registration.waiting = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        input.pending = false;
        const next = new Worker();
        next.state = "activated";
        service.controller = next;
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("입력이 있으면 등록은 한 번만 하고 대기 worker를 자동으로 활성화하지 않는다", async () => {
        pwa.registerServiceWorker();
        pwa.registerServiceWorker();
        await Promise.resolve();
        expect(service.register).toHaveBeenCalledTimes(1);
        expect(service.register).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ updateViaCache: "none" }));
        expect(registration.waiting!.postMessage).not.toHaveBeenCalled();
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).not.toHaveBeenCalled();
    });

    it("동의 후 한 번만 전환 메시지를 보내고 한 번만 reload한다", async () => {
        pwa.registerServiceWorker();
        await Promise.resolve();
        pwa.applyUpdate();
        pwa.applyUpdate();
        expect(registration.waiting!.postMessage).toHaveBeenCalledTimes(1);
        expect(registration.waiting!.postMessage).toHaveBeenCalledWith({ type: "skip-waiting" });
        service.dispatchEvent(new Event("controllerchange"));
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("전환이 늦어지면 다시 누를 수 있고, 뒤늦은 활성화는 작성 중인 입력을 지우지 않는다", async () => {
        pwa.registerServiceWorker();
        await Promise.resolve();
        pwa.applyUpdate();
        await vi.advanceTimersByTimeAsync(10_000);
        pwa.applyUpdate();
        expect(registration.waiting!.postMessage).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(10_000);
        const next = registration.waiting!;
        next.state = "activating";
        service.controller = next;
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).not.toHaveBeenCalled();
        pwa.applyUpdate();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("첫 설치의 claim과 대기 worker 없는 업데이트 선택은 reload를 예약하지 않는다", async () => {
        registration.waiting = null;
        service.controller = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        pwa.applyUpdate();
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).not.toHaveBeenCalled();
    });

    it("다른 탭이 활성화한 worker로도 사용자가 고를 때만 reload한다", async () => {
        pwa.registerServiceWorker();
        await Promise.resolve();
        registration.waiting!.state = "activated";
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).not.toHaveBeenCalled();
        pwa.applyUpdate();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(registration.waiting!.postMessage).not.toHaveBeenCalled();
    });

    it("대기 worker를 관측하지 못한 탭에도 다른 탭의 전환 후 업데이트 선택을 제공한다", async () => {
        registration.waiting = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        const next = new Worker();
        next.state = "activated";
        service.controller = next;
        service.dispatchEvent(new Event("controllerchange"));
        expect(reload).not.toHaveBeenCalled();
        pwa.applyUpdate();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(next.postMessage).not.toHaveBeenCalled();
    });
});

describe("상태 점의 수동 웹 확인", () => {
    it("새 worker의 설치 결과를 기다리고 빈 탭도 자동 전환하지 않는다", async () => {
        input.pending = false;
        registration.waiting = null;
        const worker = new Worker();
        worker.state = "installing";
        // 시작 확인은 새 버전 없음으로 끝나고, 사용자의 수동 확인에서만 설치한다.
        pwa.registerServiceWorker();
        await Promise.resolve();
        registration.update.mockClear();
        registration.update.mockImplementation(async () => {
            registration.installing = worker;
            registration.dispatchEvent(new Event("updatefound"));
        });
        const check = pwa.checkWebUpdate();
        expect(pwa.checkWebUpdate()).toBe(check);
        await Promise.resolve();
        await Promise.resolve();
        worker.state = "installed";
        registration.installing = null;
        registration.waiting = worker;
        worker.dispatchEvent(new Event("statechange"));
        await expect(check).resolves.toBe("available");
        expect(registration.update).toHaveBeenCalledTimes(1);
        expect(worker.postMessage).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        pwa.applyUpdate();
        expect(worker.postMessage).toHaveBeenCalledWith({ type: "skip-waiting" });
    });

    it("수동 확인이 먼저 지켜본 worker는 updatefound가 늦게 와도 자동 전환하지 않는다", async () => {
        input.pending = false;
        registration.waiting = null;
        const worker = new TaskWorker();
        worker.state = "installing";
        pwa.registerServiceWorker();
        await Promise.resolve();
        // 브라우저는 update()를 먼저 끝내고 updatefound를 나중에 알린다. 수동 확인의 관찰이 앞에 등록된다.
        registration.update.mockImplementation(async () => { registration.installing = worker; });
        const check = pwa.checkWebUpdate();
        await vi.advanceTimersByTimeAsync(0);
        registration.dispatchEvent(new Event("updatefound"));
        worker.state = "installed";
        registration.installing = null;
        registration.waiting = worker;
        await worker.fire();
        await expect(check).resolves.toBe("available");
        expect(worker.postMessage).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        // 보류한 업데이트를 다음 자동 확인에서 적용하는 기존 동작은 유지한다.
        registration.update.mockImplementation(async () => undefined);
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
        expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "skip-waiting" });
    });

    it("확인 불가·최신·확인 실패를 구분한다", async () => {
        await expect(pwa.checkWebUpdate()).resolves.toBe("unavailable");
        registration.waiting = null;
        pwa.registerServiceWorker();
        await Promise.resolve();
        await expect(pwa.checkWebUpdate()).resolves.toBe("up_to_date");
        release.mockResolvedValueOnce({ newer: true });
        await expect(pwa.checkWebUpdate()).resolves.toBe("published");
        expect(release).toHaveBeenCalledWith(expect.stringContaining("/updates/web-release?version="), { requires: ["published_updates_v1"] });
        release.mockRejectedValueOnce(new Error());
        await expect(pwa.checkWebUpdate()).resolves.toBe("failed");
        registration.update.mockRejectedValueOnce(new Error());
        await expect(pwa.checkWebUpdate()).resolves.toBe("failed");
    });
});
