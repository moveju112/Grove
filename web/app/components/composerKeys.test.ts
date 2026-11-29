import { describe, expect, it } from "vitest";
import { hardwareEnter } from "./composerKeys";

const android = "Mozilla/5.0 (Linux; Android 14; SM-X910) Chrome/140.0";
const desktopSite = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0";

describe("hardwareEnter", () => {
    it("code가 있는 Enter만 물리 키보드로 본다", () => {
        expect(hardwareEnter({ code: "Enter", keyCode: 13 }, android, 5)).toBe(true);
        // Android Chrome은 숫자 키패드 Enter의 keyCode를 0으로 보낸다.
        expect(hardwareEnter({ code: "NumpadEnter", keyCode: 0 }, android, 5)).toBe(true);
        expect(hardwareEnter({ code: "Enter", keyCode: 13 }, desktopSite, 5)).toBe(true);
        expect(hardwareEnter({ code: "", keyCode: 13 }, android, 5)).toBe(false);
        expect(hardwareEnter({ code: "", keyCode: 229 }, desktopSite, 5)).toBe(false);
    });

    it("IME가 조합을 끝내며 삼킨 Enter는 물리 키보드로 보지 않는다", () => {
        expect(hardwareEnter({ code: "Enter", keyCode: 229 }, android, 5)).toBe(false);
    });

    it("화면 키보드에도 code를 채우는 iOS·iPadOS와 Firefox는 물리 키보드로 보지 않는다", () => {
        expect(hardwareEnter({ code: "Enter", keyCode: 13 }, "Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0", 5)).toBe(false);
        expect(hardwareEnter({ code: "Enter", keyCode: 13 }, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", 5)).toBe(false);
        expect(hardwareEnter({ code: "Enter", keyCode: 13 }, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 5)).toBe(false);
    });
});
