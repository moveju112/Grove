/// 서버가 받는 형식: 16kHz mono PCM16, 44바이트 헤더의 WAV.
export const VOICE_RATE = 16_000;
export const VOICE_MAX_SECONDS = 60;

export function encodeWav(samples: Float32Array): Uint8Array<ArrayBuffer> {
    const length = Math.min(samples.length, VOICE_RATE * VOICE_MAX_SECONDS);
    const bytes = new Uint8Array(44 + length * 2);
    const view = new DataView(bytes.buffer);
    const ascii = (at: number, text: string) => { for (let i = 0; i < text.length; i++) bytes[at + i] = text.charCodeAt(i); };
    ascii(0, "RIFF");
    view.setUint32(4, 36 + length * 2, true);
    ascii(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, VOICE_RATE, true);
    view.setUint32(28, VOICE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, length * 2, true);
    for (let i = 0; i < length; i++) {
        const value = Math.max(-1, Math.min(1, samples[i]!));
        view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    }
    return bytes;
}

/// 브라우저마다 다른 녹음 형식(webm·mp4)을 같은 WAV로 바꾼다. 서버에는 변환 도구가 필요 없다.
export async function voiceWav(recording: Blob): Promise<File> {
    const audio = await new OfflineAudioContext(1, 1, VOICE_RATE).decodeAudioData(await recording.arrayBuffer());
    const mono = audio.getChannelData(0).slice();
    for (let channel = 1; channel < audio.numberOfChannels; channel++) {
        const data = audio.getChannelData(channel);
        for (let i = 0; i < mono.length; i++) mono[i]! += data[i]!;
    }
    if (audio.numberOfChannels > 1) for (let i = 0; i < mono.length; i++) mono[i]! /= audio.numberOfChannels;
    return new File([encodeWav(mono)], "voice.wav", { type: "audio/wav" });
}
