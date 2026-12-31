import { useEffect, useRef } from "react";
import { ApiError, api, authGeneration } from "../../api/client";
import type { VoiceStatus } from "../../api/generated";
import { useCapability } from "../../state/capabilities";
import { usePaneVisible } from "../../state/paneVisibility";
import { useQuery } from "../../state/store";
import { VOICE_MAX_SECONDS, voiceWav } from "../../state/voiceWav";
import { fileBase64 } from "../Attachments";
import { Button } from "../../design/Button";
import { Icon } from "../icons";
import { voiceStyles } from "./voice.stylex";

export type VoicePhase = "idle" | "recording" | "transcribing";
export const VOICE_PLACEHOLDER: Record<VoicePhase, string | null> = { idle: null, recording: "듣고 있어요…", transcribing: "글로 바꾸는 중…" };

/// 서버에서 켜고 준비까지 끝났으며 이 브라우저가 마이크를 열 수 있을 때만 버튼을 보인다.
export function useVoiceReady(enabled: boolean): boolean {
    const supported = useCapability("voice_input_v1") === true && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
    const status = useQuery<VoiceStatus>(enabled && supported ? "voice" : null, () => api.getContract("VoiceStatus", "/voice"));
    return enabled && supported && status.data?.state === "ready";
}

export function VoiceInput({ phase, onPhase, disabled, onText, onIssue }: {
    phase: VoicePhase; onPhase: (phase: VoicePhase) => void; disabled: boolean;
    onText: (text: string) => void; onIssue: (issue: string | null) => void;
}) {
    const recorder = useRef<MediaRecorder | null>(null);
    const opening = useRef(false);
    const alive = useRef(true);
    const visible = usePaneVisible();
    // 말을 마치면 녹음한 만큼 글로 바꾼다. 화면을 닫으면 onstop이 결과를 버린다.
    const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; stop(); };
    }, []);
    // 보이지 않는 화면에서 마이크를 계속 열어 두지 않는다.
    useEffect(() => {
        if (!visible) { stop(); return; }
        const hidden = () => { if (document.hidden) stop(); };
        document.addEventListener("visibilitychange", hidden);
        return () => document.removeEventListener("visibilitychange", hidden);
    }, [visible]);

    const transcribe = async (recording: Blob, owner: number) => {
        onPhase("transcribing");
        try {
            const data = await fileBase64(await voiceWav(recording), new AbortController().signal);
            const { text } = await api.post<{ text: string }>("/voice/transcriptions", { data_base64: data });
            if (authGeneration() !== owner) return;
            if (text) onText(text);
            else onIssue("들린 말이 없어요. 다시 말해 주세요.");
        } catch (e) {
            if (authGeneration() === owner) onIssue(e instanceof ApiError ? e.message : "녹음한 소리를 읽지 못했어요. 다시 말해 주세요.");
        } finally {
            onPhase("idle");
        }
    };

    const start = async () => {
        if (opening.current) return;
        opening.current = true;
        onIssue(null);
        const owner = authGeneration();
        let stream: MediaStream | undefined;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
            const opened = stream;
            const release = () => { for (const track of opened.getTracks()) track.stop(); };
            // 권한 창을 보는 동안 화면을 떠났으면 녹음하지 않는다.
            if (!alive.current || document.hidden) { release(); return; }
            const active = new MediaRecorder(opened);
            const chunks: Blob[] = [];
            const limit = setTimeout(() => { if (active.state === "recording") active.stop(); }, VOICE_MAX_SECONDS * 1000);
            active.ondataavailable = (event) => { chunks.push(event.data); };
            active.onstop = () => {
                clearTimeout(limit);
                release();
                recorder.current = null;
                if (alive.current) void transcribe(new Blob(chunks, { type: active.mimeType }), owner);
                else onPhase("idle");
            };
            active.start();
            recorder.current = active;
            onPhase("recording");
        } catch (e) {
            for (const track of stream?.getTracks() ?? []) track.stop();
            onIssue(e instanceof DOMException && e.name === "NotAllowedError"
                ? "마이크 권한이 꺼져 있어요. 브라우저의 사이트 설정에서 마이크를 허용해 주세요."
                : e instanceof DOMException && e.name === "NotFoundError" ? "연결된 마이크가 없어요." : "마이크를 열지 못했어요.");
        } finally {
            opening.current = false;
        }
    };

    const recording = phase === "recording";
    return <Button type="button" variant="secondary" appearance="icon" xstyle={recording && voiceStyles.recording}
        aria-label={recording ? "말하기 끝내기" : "음성 입력"} title={recording ? "말하기 끝내기" : "음성 입력"} aria-pressed={recording}
        disabled={phase === "transcribing" || (disabled && !recording)}
        onClick={() => { if (recording) stop(); else void start(); }}>
        <Icon name={recording ? "stop" : "mic"} />
    </Button>;
}
