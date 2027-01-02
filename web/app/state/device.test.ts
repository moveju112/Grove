import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultPrefs, loadPrefs } from "./device";

function saved(value: unknown) {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(value) });
}
afterEach(() => vi.unstubAllGlobals());

describe("터미널 여러 줄 붙여넣기 확인의 기기 설정", () => {
    it("기존 기기와 잘못된 저장값은 확인을 켜고 명시적인 끄기만 보존한다", () => {
        saved({ theme: "dark" });
        expect(loadPrefs()).toMatchObject({ confirmTerminalPaste: true, theme: "dark" });
        saved({ confirmTerminalPaste: false });
        expect(loadPrefs().confirmTerminalPaste).toBe(false);
        for (const confirmTerminalPaste of [null, 0, 1, "false", {}, []]) {
            saved({ confirmTerminalPaste });
            expect(loadPrefs().confirmTerminalPaste).toBe(true);
        }
        expect(defaultPrefs.confirmTerminalPaste).toBe(true);
    });
});

describe("없애거나 기본값으로 고정한 설정", () => {
    it("예전 저장값을 읽지도 다시 저장하지도 않는다", () => {
        const removed = { clock: "12h", timeStyle: "relative", notifyVibrate: false, showSidebarUsage: false, noticeErrorSeconds: 0 };
        saved({ theme: "dark", ...removed });
        const prefs = loadPrefs();
        expect(prefs.theme).toBe("dark");
        for (const key of Object.keys(removed)) expect(prefs).not.toHaveProperty(key);
    });
});

describe("없어진 디자인 선택", () => {
    it("예전에 저장한 디자인 값은 버리고 다른 설정은 그대로 읽는다", () => {
        for (const design of ["current", "ink", null, {}]) {
            saved({ design, theme: "dark" });
            expect(loadPrefs()).not.toHaveProperty("design");
            expect(loadPrefs().theme).toBe("dark");
        }
    });
});

describe("화면 배치의 기기 설정", () => {
    it("기존 기기와 알 수 없는 저장값은 가로 모드로 읽고 고른 세로 모드만 보존한다", () => {
        saved({ theme: "dark" });
        expect(loadPrefs()).toMatchObject({ navigationLayout: "landscape", theme: "dark" });
        saved({ navigationLayout: "portrait" });
        expect(loadPrefs().navigationLayout).toBe("portrait");
        for (const navigationLayout of [null, true, "bottom", {}]) {
            saved({ navigationLayout });
            expect(loadPrefs().navigationLayout).toBe("landscape");
        }
    });
});

describe("최근 시간 범위의 기기 설정", () => {
    it("기존 전체 선택은 기본 시간 범위로 읽고 다른 설정은 보존한다", () => {
        saved({ recentWindow: "all", recentWindows: ["30m", "12h"], theme: "dark" });
        expect(loadPrefs()).toMatchObject({ recentWindow: "4h", recentWindows: ["30m", "12h"], theme: "dark" });
    });
    it("시간 범위 선택은 유지한다", () => {
        saved({ recentWindow: "12h" });
        expect(loadPrefs().recentWindow).toBe("12h");
    });
});

describe("키보드 단축키의 기기 설정", () => {
    it("기존 저장값은 기본 프리셋을 사용하고 사용자 지정과 해제를 보존한다", () => {
        saved({ theme: "dark" });
        expect(loadPrefs().keyboardShortcuts).toEqual({ preset: "default", bindings: {} });
        saved({ keyboardShortcuts: { preset: "custom", bindings: { newSession: "Alt+KeyK", closeTab: null } } });
        expect(loadPrefs().keyboardShortcuts).toEqual({ preset: "custom", bindings: { newSession: "Alt+KeyK", closeTab: null } });
        saved({ keyboardShortcuts: { preset: "off", bindings: {} } });
        expect(loadPrefs().keyboardShortcuts.preset).toBe("off");
    });
});

describe("실행 중 보내기 방식의 기기 설정", () => {
    it("저장된 방식이 없으면 합치기를 기본으로 쓰고 다른 설정을 보존한다", () => {
        vi.stubGlobal("localStorage", { getItem: () => null });
        expect(loadPrefs().runningSendMode).toBe("steer");
        saved({ theme: "dark", fontSize: 15 });
        expect(loadPrefs()).toMatchObject({ theme: "dark", fontSize: 15, runningSendMode: "steer" });
    });
    it("지원하는 선택을 유지하며 잘못된 값은 합치기로 읽는다", () => {
        for (const runningSendMode of ["queue", "steer", "interrupt"]) {
            saved({ runningSendMode });
            expect(loadPrefs().runningSendMode).toBe(runningSendMode);
        }
        for (const runningSendMode of [null, 7, "", "cancel", {}, []]) {
            saved({ runningSendMode });
            expect(loadPrefs().runningSendMode).toBe("steer");
        }
    });
});

describe("알림의 기기 설정", () => {
    it("저장된 선택이 없는 알림은 모두 켜고 저장된 끄기는 보존한다", () => {
        vi.stubGlobal("localStorage", { getItem: () => null });
        const enabled = { notifyDone: true, notifyApproval: true, notifyServer: true, notifyPush: true };
        expect(loadPrefs()).toMatchObject({ ...enabled, notifySound: "chime" });
        for (const key of Object.keys(enabled)) {
            saved({ theme: "dark", [key]: false });
            expect(loadPrefs()).toMatchObject({ ...enabled, theme: "dark", [key]: false });
        }
    });
});

describe("알림 소리의 기기 설정", () => {
    it("예전 켜기·끄기를 이어받고 고른 소리는 보존하며 모르는 값은 기본 소리로 읽는다", () => {
        for (const [stored, expected] of [[true, "chime"], [false, "off"], ["off", "off"], ["chime", "chime"], ["knock", "knock"], ["bowl", "chime"], [null, "chime"]]) {
            saved({ theme: "dark", notifySound: stored });
            expect(loadPrefs()).toMatchObject({ theme: "dark", notifySound: expected });
        }
    });
});

describe("상단 알림의 기기 설정", () => {
    it("저장값이 없거나 잘못되면 20초로 읽고 표시 안 함과 고른 시간은 보존한다", () => {
        vi.stubGlobal("localStorage", { getItem: () => null });
        expect(loadPrefs().noticeSeconds).toBe(20);
        for (const [noticeSeconds, expected] of [[0, 0], [60, 60], [7, 20], ["20", 20], [null, 20]]) {
            saved({ noticeSeconds, noticeErrorSeconds: 5 });
            expect(loadPrefs().noticeSeconds).toBe(expected);
        }
    });
    it("종류마다 따로 두던 시간은 가장 긴 값으로 합치고 모두 껐을 때만 끈다", () => {
        saved({ noticeErrorSeconds: 0, noticeQuestionSeconds: 60, noticeDoneSeconds: 5 });
        expect(loadPrefs().noticeSeconds).toBe(60);
        saved({ noticeErrorSeconds: 10, noticeQuestionSeconds: 10, noticeDoneSeconds: 10 });
        expect(loadPrefs().noticeSeconds).toBe(10);
        saved({ noticeErrorSeconds: 0, noticeQuestionSeconds: 0, noticeDoneSeconds: 0 });
        expect(loadPrefs().noticeSeconds).toBe(0);
        saved({ noticeErrorSeconds: 0 });
        expect(loadPrefs().noticeSeconds).toBe(20);
    });
});

describe("진행 중 표시의 기기 설정", () => {
    it("기존 기기에서는 기본 길이·속도로 켜고 다른 설정을 보존한다", () => {
        saved({ theme: "dark", fontSize: 15 });
        expect(loadPrefs()).toMatchObject({
            theme: "dark", fontSize: 15, activityDisplay: "animatedAll", sessionVineLength: "medium", sessionVineSpeed: "normal", sessionVineSize: "normal", sessionVineStyle: "orbit", sessionVineGroups: 2,
        });
    });
    it("세 표시 모드를 보존하고 이전 켜기·끄기 설정을 읽는다", () => {
        for (const activityDisplay of ["animatedAll", "static", "hidden"]) {
            saved({ activityDisplay, sessionVines: false });
            expect(loadPrefs().activityDisplay).toBe(activityDisplay);
        }
        saved({ sessionVines: true });
        expect(loadPrefs().activityDisplay).toBe("animatedAll");
        saved({ sessionVines: false });
        expect(loadPrefs().activityDisplay).toBe("hidden");
    });
    it("없앤 절약 모드 저장값은 애니메이션으로 읽고 다른 잎 설정은 보존한다", () => {
        saved({ activityDisplay: "animated", sessionVineStyle: "grow", sessionVineGroups: 4 });
        expect(loadPrefs()).toMatchObject({ activityDisplay: "animatedAll", sessionVineStyle: "grow", sessionVineGroups: 4 });
        saved({ activityDisplay: "animated", sessionVines: false });
        expect(loadPrefs().activityDisplay).toBe("animatedAll");
    });
    it("숨김 상태에서도 길이·속도 선택을 유지한다", () => {
        for (const sessionVineLength of ["short", "medium", "long"]) {
            for (const sessionVineSpeed of ["slow", "normal", "fast"]) {
                saved({ activityDisplay: "hidden", sessionVineLength, sessionVineSpeed });
                expect(loadPrefs()).toMatchObject({ activityDisplay: "hidden", sessionVineLength, sessionVineSpeed });
            }
        }
        for (const sessionVineStyle of ["orbit", "grow"]) {
            saved({ activityDisplay: "hidden", sessionVineStyle });
            expect(loadPrefs()).toMatchObject({ activityDisplay: "hidden", sessionVineStyle });
        }
        for (const sessionVineSize of ["xsmall", "small", "normal", "large", "xlarge"]) {
            saved({ activityDisplay: "hidden", sessionVineSize });
            expect(loadPrefs()).toMatchObject({ activityDisplay: "hidden", sessionVineSize });
        }
    });
    it("잘못된 저장값은 기본값으로 읽는다", () => {
        for (const value of [null, 7, "", {}, []]) {
            saved({ activityDisplay: value, sessionVines: value, sessionVineLength: value, sessionVineSpeed: value, sessionVineSize: value, sessionVineStyle: value });
            expect(loadPrefs()).toMatchObject({ activityDisplay: "animatedAll", sessionVineLength: "medium", sessionVineSpeed: "normal", sessionVineSize: "normal", sessionVineStyle: "orbit" });
        }
    });
    it("잎 무리는 2~7개를 유지하고 범위 밖 값은 기존 기본값 2개로 읽는다", () => {
        for (const sessionVineGroups of [2, 3, 4, 5, 6, 7]) {
            saved({ sessionVineGroups });
            expect(loadPrefs().sessionVineGroups).toBe(sessionVineGroups);
        }
        for (const sessionVineGroups of [null, 0, 1, 8, 2.5, "3", {}, []]) {
            saved({ sessionVineGroups });
            expect(loadPrefs().sessionVineGroups).toBe(2);
        }
    });
});
