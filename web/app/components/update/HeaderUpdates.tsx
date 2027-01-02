import { useHoverCard } from "../../ui/HoverCard";
import { Stack } from "../../ui/Stack";
import { StatusDot } from "../../ui/StatusDot";
import { Text } from "../../ui/Text";
import { VisuallyHidden } from "../../ui/VisuallyHidden";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, newKey } from "../../api/client";
import type { ServerUpdateStatus, UpdateCheck } from "../../api/updateSettings";
import { Button } from "../../design/Button";
import { useCapability } from "../../state/capabilities";
import { invalidate, useQuery } from "../../state/store";
import { checkWebUpdate } from "../pwa";
import { useServerBlockReason } from "../pwa/lifecycle";
import { ServerActionButton } from "../pwa/ServerActionButton";
import { busyText, currentCheck, needsCheck, updateResultUnknown, updateStatusKey } from "./updateState";
import { currentServer, savedServers } from "../../api/transport";

/// 공개 웹에 데몬을 둘 이상 등록했을 때만 이름을 밝힌다. 전환은 사이드바의 HostSwitcher가 맡는다.
function connectedLabel(): string {
    try {
        const current = currentServer();
        if (current && savedServers().length > 1) return `${current.name} 연결됨`;
    } catch { /* 손상된 목록은 전송 단계에서 알린다. */ }
    return "서버 연결됨";
}

const label = "업데이트 확인";
const webResults = {
    published: "새 웹 릴리즈가 있어요. 이 서버에 적용되기를 기다리고 있어요.",
    available: "새 웹 버전이 준비됐어요.",
    up_to_date: "웹은 최신 버전이에요.",
    unavailable: "이 화면에서는 웹 업데이트를 확인할 수 없어요.",
    failed: "웹 릴리즈를 확인하지 못했어요.",
};

function daemonResult(check: UpdateCheck): string {
    if (check.status === "available" && check.release) {
        return check.release.artifact ? `새 데몬 버전: ${check.release.available}` : "새 버전에 이 플랫폼용 패키지가 없어요.";
    }
    if (check.status === "up_to_date") return "현재 채널에 더 새 데몬 버전이 없어요.";
    return check.error === "manifest_check_failed" ? "데몬 릴리스 정보를 검증하지 못했어요." : "데몬 업데이트 소스가 준비되지 않았어요.";
}

/// 위를 덮던 패널이 닫히면 마우스가 가만히 있어도 mouseenter가 생긴다. 직접 옮겨 들어온 경우에만 hover로 전달한다.
function ignoreUnmovedMouse(node: HTMLElement | null) {
    if (!node) return;
    let last: { x: number; y: number } | null = null;
    const moved = (event: MouseEvent) => { last = { x: event.screenX, y: event.screenY }; };
    const entered = (event: MouseEvent) => {
        if (last?.x === event.screenX && last.y === event.screenY) event.stopPropagation();
    };
    document.addEventListener("mousemove", moved, { capture: true, passive: true });
    node.addEventListener("mouseenter", entered, true);
    return () => {
        document.removeEventListener("mousemove", moved, true);
        node.removeEventListener("mouseenter", entered, true);
    };
}

type CheckRequest = { revision: number; key: string };

export function HeaderUpdates({ connected, online }: { connected: boolean; online: boolean }) {
    const card = useHoverCard({ label, placement: "below", alignment: "end" });
    const query = useQuery<ServerUpdateStatus>(connected && card.isOpen ? updateStatusKey : null, () => api.get("/updates/settings"));
    const [pending, setPending] = useState<CheckRequest | null>(null);
    const [checkingDaemon, setCheckingDaemon] = useState(false);
    const [check, setCheck] = useState<UpdateCheck | null>(null);
    const [daemonError, setDaemonError] = useState<string | null>(null);
    const sending = useRef(false);
    const [checkingWeb, setCheckingWeb] = useState(false);
    const [webResult, setWebResult] = useState<keyof typeof webResults | null>(null);
    const supportsApply = useCapability("update_apply_v1") === true;
    const applyKey = useRef<string | null>(null);
    const [applying, setApplying] = useState(false);
    const [applyError, setApplyError] = useState<string | null>(null);
    const blocked = useServerBlockReason() !== null;
    const autoChecked = useRef(false);
    const { hide } = card;
    useEffect(() => { if (!connected) hide(); }, [connected, hide]);

    const data = query.data;
    const phase = data?.apply ?? null;
    const inProgress = phase === "running" || phase === "waiting";
    // 저장된 결과가 오래됐거나 이전 버전의 것이면 열 때 한 번 새로 확인한다.
    useEffect(() => {
        if (!card.isOpen) { autoChecked.current = false; return; }
        if (autoChecked.current || query.loading || query.error || !data?.can_manage || blocked || pending) return;
        autoChecked.current = true;
        if (!inProgress && needsCheck(data)) void runDaemon({ revision: data.settings.revision, key: newKey() });
    });
    const { reload } = query;
    const latestReload = useRef(reload);
    latestReload.current = reload;
    useEffect(() => {
        if (!card.isOpen || !inProgress) return;
        const timer = setInterval(() => latestReload.current(), 2000);
        return () => clearInterval(timer);
    }, [card.isOpen, inProgress]);

    async function applyDaemon(revision: number) {
        if (sending.current) return;
        sending.current = true;
        setApplying(true);
        setApplyError(null);
        applyKey.current ??= newKey();
        try {
            await api.post("/updates/apply", { expected_revision: revision }, { key: applyKey.current, requires: ["update_apply_v1"] });
            applyKey.current = null;
        } catch (error) {
            // 결과를 모르면 같은 키를 남겨 다시 눌러도 한 번만 접수한다.
            if (!updateResultUnknown(error)) applyKey.current = null;
            setApplyError(error instanceof ApiError ? error.message : "업데이트를 시작하지 못했어요.");
        } finally {
            invalidate(updateStatusKey);
            sending.current = false;
            setApplying(false);
        }
    }

    async function runDaemon(request: CheckRequest) {
        if (sending.current) return;
        sending.current = true;
        setCheckingDaemon(true);
        setDaemonError(null);
        setCheck(null);
        try {
            const result = await api.post<{ last_check: UpdateCheck }>("/updates/check",
                { expected_revision: request.revision }, { key: request.key });
            setCheck(result.last_check);
            setPending(null);
            invalidate(updateStatusKey);
        } catch (error) {
            const definitelyNotSent = error instanceof ApiError && (error.details as { result_unknown?: boolean } | undefined)?.result_unknown === false;
            if (!definitelyNotSent && updateResultUnknown(error)) {
                setPending(request);
                setDaemonError("결과 불명 · 같은 요청으로 다시 확인하세요.");
            } else {
                if (!definitelyNotSent) setPending(null);
                setDaemonError(error instanceof ApiError ? error.message : "데몬 업데이트 확인에 실패했어요.");
                if (error instanceof ApiError && error.code === "revision_conflict") invalidate(updateStatusKey);
            }
        } finally {
            sending.current = false;
            setCheckingDaemon(false);
        }
    }

    async function runWeb() {
        setCheckingWeb(true);
        setWebResult(null);
        const result = await checkWebUpdate();
        // 새 버전의 전역 안내 위에 연결 팝오버를 남겨 두지 않는다.
        if (result === "available") hide();
        setWebResult(result);
        setCheckingWeb(false);
    }

    if (!connected) return null;
    const lastCheck = currentCheck(data, check) ?? currentCheck(data, data?.last_check);
    const release = lastCheck?.status === "available" && lastCheck.release?.artifact ? lastCheck.release : null;
    const canApply = supportsApply && data?.automatic_application === "enabled" && (!!release || inProgress);
    const busy = data ? busyText(data.readiness.busy) : "";
    const failure = daemonError ?? applyError ?? (canApply && phase === "failed" ? "업데이트하지 못했어요. 잠시 뒤 다시 눌러 주세요." : null);
    const note = checkingDaemon ? "새 버전을 확인하고 있어요."
        : canApply ? phase === "running" ? "끝나면 데몬이 잠깐 다시 시작해요."
            : busy ? `${busy}가 끝나면 업데이트해요.` : "데몬이 잠깐 다시 시작해요."
            : lastCheck && daemonResult(lastCheck);
    return <>
        <Stack as="span" ref={ignoreUnmovedMouse} role="status" aria-description="서버 연결 상태: 연결됨" data-testid="conn">
            <Button ref={card.ref} type="button" appearance="icon" density="compact" width={28}
                aria-label="업데이트 확인" aria-haspopup="dialog" aria-expanded={card.isOpen} aria-controls={card.isOpen ? card.id : undefined}
                onClick={(event) => {
                    // 터치 열기·닫기는 HoverCard가 담당한다.
                    if (event.detail === 0) card.show();
                    else if ((event.nativeEvent as PointerEvent).pointerType === "mouse") card.pin();
                }}>
                <StatusDot variant="success" label="연결됨" />
                <VisuallyHidden>연결됨</VisuallyHidden>
            </Button>
        </Stack>
        {card.renderHoverCard(<Stack gap={3} width={224}>
            <Text type="supporting" color="secondary">{connectedLabel()}{data ? ` · 데몬 ${data.server.version}` : ""}</Text>
            <Stack gap={1}>
                {/* 누른 버튼을 disabled로 바꾸면 초점을 잃으므로 처리 중에는 aria-disabled로 막는다. */}
                {canApply && !checkingDaemon
                    ? <ServerActionButton type="button" density="compact" aria-disabled={inProgress || applying || undefined}
                        onClick={() => { if (data && !inProgress) void applyDaemon(data.settings.revision); }}>
                        {phase === "waiting" ? "업데이트 대기 중" : inProgress || applying ? "업데이트 중…" : `${release?.available}로 업데이트`}
                    </ServerActionButton>
                    : <ServerActionButton type="button" variant="secondary" density="compact"
                        disabled={!data?.can_manage || Boolean(query.error)} aria-disabled={checkingDaemon || undefined}
                        onClick={() => data && void runDaemon(pending ?? { revision: data.settings.revision, key: newKey() })}>
                        {checkingDaemon ? "데몬 확인 중…" : pending ? "같은 데몬 확인 요청 확인" : "데몬 업데이트 확인"}
                    </ServerActionButton>}
                {data && !data.can_manage && <Text type="supporting" color="secondary">이 서버에서는 업데이트 확인을 할 수 없어요.</Text>}
                {!!query.error && <Button type="button" appearance="link" onClick={query.reload}>데몬 상태 다시 조회</Button>}
                {failure && !checkingDaemon ? <Text type="supporting" color="error" role="alert">{failure}</Text>
                    : note && <Text type="supporting" role="status">{note}</Text>}
            </Stack>
            <Stack gap={1}>
                <Button type="button" variant="secondary" density="compact" disabled={!online} aria-disabled={checkingWeb || undefined} onClick={() => { if (!checkingWeb) void runWeb(); }}>
                    {checkingWeb ? "웹 확인 중…" : "웹 업데이트 확인"}
                </Button>
                {webResult && <Text type="supporting" role="status">{webResults[webResult]}</Text>}
            </Stack>
        </Stack>)}
    </>;
}
