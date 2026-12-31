// 알림 소리는 음원 파일 없이 Web Audio로 합성한다.
export const attentionSoundOptions = [
    { value: "chime", label: "차임" },
    { value: "marimba", label: "마림바" },
    { value: "glass", label: "글라스" },
    { value: "warm", label: "웜" },
    { value: "drop", label: "드롭" },
    { value: "harp", label: "하프" },
    { value: "knock", label: "노크" },
] as const;
export type AttentionSound = (typeof attentionSoundOptions)[number]["value"];
export const DEFAULT_ATTENTION_SOUND: AttentionSound = "chime";

/// 배음: [기본음 대비 주파수, 음량, 감쇠 시간 비율].
type Partials = readonly (readonly [ratio: number, gain: number, decay: number])[];
/// 음: [시작(초), 주파수(Hz), 음량, 감쇠 시간 상수(초)].
type Note = readonly [start: number, frequency: number, gain: number, decay: number];
/// volume은 가장 큰 100ms의 RMS를 0.16으로 맞춘 값이다. bend는 음이 시작할 때의 주파수 비율이다.
type Tone = { volume: number; attack: number; bend?: number; partials: Partials; notes: readonly Note[] };

const SOFT: Partials = [[1, 1, 1], [2, 0.18, 0.6], [3, 0.05, 0.4]];
const TONES: Record<AttentionSound, Tone> = {
    chime: {
        volume: 0.241, attack: 0.004, partials: [[1, 1, 1], [2, 0.35, 0.7], [3.01, 0.16, 0.45], [4.2, 0.1, 0.25]],
        notes: [[0, 783.99, 0.8, 0.35], [0.13, 1046.5, 0.8, 0.6]],
    },
    marimba: {
        volume: 0.225, attack: 0.002, partials: [[1, 1, 1], [3.93, 0.28, 0.22], [9.2, 0.06, 0.08]],
        notes: [[0, 523.25, 0.9, 0.22], [0.1, 659.26, 0.9, 0.22], [0.2, 783.99, 0.95, 0.35]],
    },
    glass: {
        volume: 0.381, attack: 0.002, partials: [[1, 1, 1], [2.76, 0.3, 0.5], [5.4, 0.12, 0.25]],
        notes: [[0, 1318.5, 0.6, 0.55], [0.07, 1975.5, 0.28, 0.45]],
    },
    warm: {
        volume: 0.206, attack: 0.05, partials: [[1, 1, 1], [1.004, 0.7, 1], [2, 0.2, 0.7]],
        notes: [[0, 349.23, 0.55, 0.55], [0.06, 440, 0.5, 0.55], [0.12, 523.25, 0.5, 0.65]],
    },
    drop: {
        volume: 0.361, attack: 0.003, bend: 0.58, partials: SOFT,
        notes: [[0, 880, 0.9, 0.09], [0.13, 1174.7, 0.8, 0.14]],
    },
    harp: {
        volume: 0.231, attack: 0.003, partials: SOFT,
        notes: [[0, 523.25, 0.6, 0.45], [0.065, 659.26, 0.6, 0.45], [0.13, 783.99, 0.6, 0.45], [0.195, 987.77, 0.6, 0.45], [0.26, 1174.7, 0.6, 0.45]],
    },
    knock: {
        volume: 0.366, attack: 0.001, bend: 1.25, partials: [[1, 1, 1], [2.6, 0.25, 0.4]],
        notes: [[0, 392, 1, 0.055], [0.13, 523.25, 1, 0.08]],
    },
};
const MAX_SECONDS = 3;
const FADE_SECONDS = 0.03;

/// 소리를 ctx에 예약하고 끝나는 시각을 돌려준다.
export function scheduleAttentionSound(ctx: BaseAudioContext, sound: AttentionSound): number {
    const { volume, attack, bend, partials, notes } = TONES[sound];
    const base = ctx.currentTime;
    const end = base + Math.min(MAX_SECONDS, Math.max(...notes.map(([start, , , decay]) => start + attack + decay * 5)));
    const output = ctx.createGain();
    output.gain.setValueAtTime(volume, base);
    output.gain.setValueAtTime(volume, end - FADE_SECONDS);
    output.gain.linearRampToValueAtTime(0, end);
    output.connect(ctx.destination);
    for (const [start, frequency, level, decay] of notes) for (const [ratio, gain, decayRatio] of partials) {
        const at = base + start;
        const osc = ctx.createOscillator();
        const envelope = ctx.createGain();
        osc.frequency.setValueAtTime(frequency * ratio * (bend ?? 1), at);
        if (bend) osc.frequency.setTargetAtTime(frequency * ratio, at, 0.02);
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(level * gain, at + attack);
        envelope.gain.setTargetAtTime(0, at + attack, decay * decayRatio);
        osc.connect(envelope).connect(output);
        osc.start(at);
        osc.stop(end);
    }
    return end;
}

let playing: AudioContext | null = null;
function stop(ctx: AudioContext) {
    if (playing === ctx) playing = null;
    if (ctx.state !== "closed") void ctx.close();
}

/// 이어서 고르거나 알림이 겹치면 앞 소리를 멈추고 새 소리만 낸다.
export function playAttentionSound(sound: AttentionSound): AudioContextState | "unsupported" {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return "unsupported";
    if (playing) stop(playing);
    const ctx = new Ctx();
    playing = ctx;
    const last = ctx.createOscillator();
    last.onended = () => stop(ctx);
    last.start();
    last.stop(scheduleAttentionSound(ctx, sound));
    return ctx.state;
}
