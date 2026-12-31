import { Stack as GroveStack } from "@astryxdesign/core/Stack";
// 작성 중인 입력을 보호하고, 다음 자동 확인에서 입력이 비었으면 적용한다.
import { useSyncExternalStore } from "react";
import { version as webVersion } from "../../package.json";
import { accessToken, api } from "../api/client";
import { deployment } from "../deployment";
import { Button } from "../design/Button";
import { SentenceText } from "./HelpTip";
import { Icon } from "./icons";
import { useLifecycle } from "./pwa/lifecycle";
import { hasPendingInput, trackPendingInput } from "./pwa/pendingInput";
import { Banner } from "@astryxdesign/core/Banner";
import { noticeStyles } from "../design/notices.stylex";
import { ErrorNotice } from "../design/TimedNotice";

let waiting: ServiceWorker | null = null;
let registration: ServiceWorkerRegistration | null = null;
let started = false;
let updateRequested = false;
let reloaded = false;
let applyTimer: ReturnType<typeof setTimeout> | undefined;
// 이전 worker가 처리 중인 요청이 끝나야 새 worker가 활성화된다. 그동안 버튼이 멈춘 채 남지 않게 기다리는 시간을 둔다.
const APPLY_TIMEOUT_MS = 10_000;
const UPDATE_CHECK_FAILURE = "새 화면 업데이트를 확인하지 못했어요.";
type WebUpdateResult = "published" | "available" | "up_to_date" | "unavailable" | "failed";
let manualCheck: Promise<WebUpdateResult> | null = null;
// 수동 확인이 설치를 지켜본 worker. 수동 확인이 먼저 끝나도 같은 설치 알림으로는 자동 전환하지 않는다.
let manualWorker: ServiceWorker | null = null;
let snapshot: { worker: ServiceWorker | null; error: string | null; applying: boolean } = { worker: null, error: null, applying: false };
const subscribers = new Set<() => void>();
function publish(worker: ServiceWorker | null, error: string | null = null) {
    snapshot = { worker, error, applying: updateRequested };
    subscribers.forEach((notify) => notify());
}
function checkWaiting(worker: ServiceWorker | null, hold = false) {
    if (worker && navigator.serviceWorker.controller && !updateRequested) {
        waiting = worker;
        if (!hold && !manualCheck && navigator.onLine && !hasPendingInput()) applyUpdate();
        else publish(worker);
    }
}

export function registerServiceWorker() {
    if (started || !("serviceWorker" in navigator) || import.meta.env.DEV) return;
    started = true;
    trackPendingInput();
    let controller = navigator.serviceWorker.controller;
    // 첫 claim이나 다른 탭의 동의로 입력 중인 탭을 reload하지 않는다.
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        const previous = controller;
        controller = navigator.serviceWorker.controller;
        if (!updateRequested && previous && controller && previous !== controller) checkWaiting(controller);
        if (!updateRequested || reloaded) return;
        reloaded = true;
        location.reload();
    });
    void navigator.serviceWorker.register(deployment.serviceWorker, {
        scope: deployment.serviceWorkerScope, updateViaCache: "none",
    }).then((reg) => {
        registration = reg;
        const observeInstalling = () => {
            const worker = reg.installing;
            const inspect = () => {
                // 브라우저는 update()를 끝낸 뒤 updatefound를 알리므로 수동 확인의 관찰이 이 listener보다 먼저 끝날 수 있다.
                const hold = !!worker && worker === manualWorker;
                if (worker?.state === "installed") checkWaiting(worker, hold);
                if (worker?.state === "redundant" && !manualCheck && !hold) publish(snapshot.worker, "새 UI cache 설치에 실패했습니다. 현재 탭은 유지합니다. 입력을 복사하고 저장 공간·연결을 확인하세요.");
                checkWaiting(reg.waiting, hold);
            };
            worker?.addEventListener("statechange", inspect);
            // 등록·updatefound 콜백이 실행될 때 설치가 이미 진행됐거나 끝났을 수 있다.
            inspect();
        };
        reg.addEventListener("updatefound", observeInstalling);
        observeInstalling();
        // 시작 HTML은 cache에서 즉시 표시할 수 있다. 새 버전 확인은 화면 표시·인증과 별도로 진행한다.
        if (navigator.serviceWorker.controller && navigator.onLine && !reg.installing && !reg.waiting && !updateRequested) void checkForUpdate();
        setInterval(() => {
            if (navigator.onLine) void checkForUpdate();
        }, 30 * 60 * 1000);
    }).catch(() => {
        publish(null, "앱 cache를 등록하지 못했습니다. 오프라인 재실행을 보장할 수 없습니다. 연결과 브라우저 저장 설정을 확인하세요.");
    });
}

async function publishedWeb(): Promise<"published" | "up_to_date" | "failed"> {
    try {
        const release = await api.get<{ newer: boolean }>(`/updates/web-release?version=${encodeURIComponent(webVersion)}`, { requires: ["published_updates_v1"] });
        return release.newer ? "published" : "up_to_date";
    } catch {
        return "failed";
    }
}

export async function checkForUpdate({ reportFailure = false }: { reportFailure?: boolean } = {}) {
    if (!registration || manualCheck) return;
    try {
        const release = accessToken() ? publishedWeb() : null;
        await registration.update();
        checkWaiting(registration.waiting ?? (waiting === navigator.serviceWorker.controller ? waiting : null));
        if (snapshot.error === UPDATE_CHECK_FAILURE) publish(snapshot.worker);
        if (await release === "published" && !registration.waiting && !updateRequested)
            publish(waiting, "새 웹 릴리즈가 있어요. 이 서버에 적용되면 화면을 업데이트할 수 있어요.");
    } catch {
        if (reportFailure) publish(snapshot.worker, UPDATE_CHECK_FAILURE);
    }
}

/** 상태 점의 수동 확인은 새 버전을 준비하되, 입력이 없어도 현재 탭을 전환하지 않는다. */
export function checkWebUpdate(): Promise<WebUpdateResult> {
    if (manualCheck) return manualCheck;
    const reg = registration;
    if (!reg) return Promise.resolve("unavailable");
    manualCheck = Promise.resolve().then(async (): Promise<WebUpdateResult> => {
        if (!navigator.onLine) return "failed";
        try {
            const release = publishedWeb();
            await reg.update();
            const installing = reg.installing;
            if (installing) {
                manualWorker = installing;
                await new Promise<void>((resolve) => {
                    const inspect = () => {
                        if (installing.state === "installing" || installing.state === "parsed") return;
                        installing.removeEventListener("statechange", inspect);
                        resolve();
                    };
                    installing.addEventListener("statechange", inspect);
                    inspect();
                });
                if (installing.state === "redundant") return "failed";
            }
            checkWaiting(reg.waiting);
            if (!waiting) return release;
            publish(waiting);
            return "available";
        } catch {
            return "failed";
        }
    }).finally(() => { manualCheck = null; });
    return manualCheck;
}

export function applyUpdate() {
    if (!waiting || updateRequested || !navigator.onLine) return;
    updateRequested = true;
    // 다른 탭에서 이미 활성화한 버전으로 넘어갈 때도 이 탭의 사용자 동의를 기다린다.
    // 활성화가 이미 시작됐으면 controllerchange가 다시 오지 않을 수 있어 바로 새 화면을 연다.
    if (waiting.state !== "installed") {
        reloaded = true;
        location.reload();
        return;
    }
    waiting.postMessage({ type: "skip-waiting" });
    publish(snapshot.worker);
    // 시간이 지나면 동의를 거둔다. 뒤늦게 활성화돼도 그사이 쓴 입력을 지우지 않고 checkWaiting이 다시 판단한다.
    clearTimeout(applyTimer);
    applyTimer = setTimeout(() => {
        if (reloaded) return;
        updateRequested = false;
        publish(snapshot.worker, snapshot.worker ? "업데이트가 늦어지고 있어요. 잠시 뒤 다시 눌러 주세요." : snapshot.error);
    }, APPLY_TIMEOUT_MS);
}

export function ProtocolBanner() {
    const { protocol: server } = useLifecycle();
    if (server === null) return null;
    return (
        <ErrorNotice key={server} data-testid="protocol-banner"
            isDismissable dismissLabel="호환성 경고 닫기"
            title={<>서버가 새 버전(protocol {server})으로 바뀌어 이 화면에서는 변경 요청을 보낼 수 없습니다.
                새 UI가 준비되면 지금 업데이트를 선택하세요. 작성 중인 입력은 저장되지 않으므로 중요한 내용은 먼저 복사하세요.</>}
            endContent={<Button onClick={() => void checkForUpdate({ reportFailure: true })}>새 UI 확인</Button>} />
    );
}

export function UpdateBanner() {
    const { online } = useLifecycle();
    const current = useSyncExternalStore(
        (notify) => { subscribers.add(notify); return () => { subscribers.delete(notify); }; },
        () => snapshot,
        () => snapshot,
    );
    if (!current.worker && !current.error) return null;
    return (
        <GroveStack gap={2} xstyle={noticeStyles.interactive}>
            {current.error && <ErrorNotice key={current.error} title={current.error} icon={<Icon name="warning" />}
                isDismissable dismissLabel="업데이트 알림 닫기" onDismiss={() => publish(snapshot.worker)} />}
            {current.worker && <Banner status="info" role="status"
                title={<SentenceText text="새 버전이 준비되었습니다. 업데이트하면 저장하지 않은 입력이 사라질 수 있습니다." />}
                endContent={<GroveStack gap={2} direction="horizontal" align="center" wrap="wrap">
                    <Button type="button" variant="secondary" density="compact" disabled={current.applying} onClick={() => publish(null, current.error)}>나중에</Button>
                    <Button type="button" density="compact" onClick={applyUpdate} disabled={!online || current.applying} title={!online ? "연결 후 업데이트할 수 있습니다" : undefined}>{current.applying ? "업데이트 중…" : "업데이트"}</Button>
                </GroveStack>} />}
        </GroveStack>
    );
}
