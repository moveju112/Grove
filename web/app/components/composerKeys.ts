import { mobileNotificationPlatform } from "./AppNotificationPermission";

type EnterKey = Pick<KeyboardEvent, "code" | "keyCode">;

// 터치 기기에 연결한 물리 키보드의 Enter인지 확인한다. Chromium은 scancode가 있는 물리 키에만 code를 채우고 화면 키보드의 Enter는 비워 보낸다.
// IME가 조합을 끝내며 삼킨 Enter(keyCode 229)는 제외한다. iOS·iPadOS와 Firefox는 화면 키보드의 Enter에도 code를 채워 구분할 수 없으므로 물리 키보드로 보지 않는다.
export function hardwareEnter(event: EnterKey, userAgent: string, maxTouchPoints: number): boolean {
    return (event.code === "Enter" || event.code === "NumpadEnter") && event.keyCode !== 229
        && !/Firefox/.test(userAgent) && mobileNotificationPlatform(userAgent, maxTouchPoints) !== "ios";
}
