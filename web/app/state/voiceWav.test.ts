import { describe, expect, it } from "vitest";
import { VOICE_MAX_SECONDS, VOICE_RATE, encodeWav } from "./voiceWav";

describe("encodeWav", () => {
    it("서버가 받는 16kHz mono PCM16 헤더와 값을 만든다", () => {
        const bytes = encodeWav(new Float32Array([0, 1, -1, 2, -2]));
        const view = new DataView(bytes.buffer);
        expect(new TextDecoder().decode(bytes.subarray(0, 16))).toMatch(/^RIFF.{4}WAVEfmt $/s);
        expect([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true), view.getUint32(40, true)])
            .toEqual([46, 1, VOICE_RATE, 16, 10]);
        // 범위를 넘는 큰 소리는 부호가 뒤집히지 않게 자른다.
        expect([0, 1, 2, 3, 4].map((i) => view.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767, -32768]);
    });

    it("녹음 상한을 넘는 부분은 보내지 않는다", () => {
        const limit = VOICE_RATE * VOICE_MAX_SECONDS;
        expect(encodeWav(new Float32Array(limit + 500))).toHaveLength(44 + limit * 2);
    });
});
