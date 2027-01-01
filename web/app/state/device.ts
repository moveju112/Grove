import { attentionSoundOptions, DEFAULT_ATTENTION_SOUND, type AttentionSound } from "./attentionSounds";
import { useRef, useSyncExternalStore } from "react";
import { DEFAULT_RECENT_WINDOW, DEFAULT_RECENT_WINDOWS, isRecentWindow, normalizeRecentWindows, type RecentWindow } from "./recentWindow";
import type { FollowKind } from "./sendOptions";
import { DEFAULT_SHORTCUTS, normalizeShortcuts, type KeyboardShortcuts } from "./shortcuts";
// 기기 식별(레이아웃·초안 사본용)과 기기 로컬 설정. 서버 비밀은 저장하지 않는다.

const ID_KEY = "grove.device.id";
const PREF_KEY = "grove.device.prefs";

export function deviceId(): string {
    let id = localStorage.getItem(ID_KEY);
    if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
        id = "d-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
        localStorage.setItem(ID_KEY, id);
    }
    return id;
}

export function isNarrow(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
}

/// `useSyncExternalStore(subscribeNarrow, isNarrow)`로 좁은 화면 전환을 따라간다.
export function subscribeNarrow(notify: () => void) {
    const media = window.matchMedia("(max-width: 760px)");
    media.addEventListener("change", notify);
    return () => media.removeEventListener("change", notify);
}

/// 레이아웃은 넓은 화면과 좁은 화면을 따로 저장한다(PC 분할을 폰에 강제로 복사하지 않음).
export function layoutKey(): string {
    return `${deviceId()}${isNarrow() ? "-narrow" : ""}`;
}

export function deviceName(): string {
    const ua = navigator.userAgent;
    const os = /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : /Mac/.test(ua) ? "Mac" : "기기";
    const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "브라우저";
    return `${br} · ${os}`;
}

export const VINE_GROUPS = [2, 3, 4, 5, 6, 7] as const;
// 예전 절약 모드 저장값 "animated"는 loadPrefs가 애니메이션("animatedAll")으로 읽는다.
export const activityDisplayOptions = [
    { value: "animatedAll", label: "애니메이션" },
    { value: "static", label: "정지 표시" },
    { value: "hidden", label: "숨김" },
] as const;

export const vineSizeOptions = [
    { value: "xsmall", label: "아주 작게" },
    { value: "small", label: "작게" },
    { value: "normal", label: "기본" },
    { value: "large", label: "크게" },
    { value: "xlarge", label: "아주 크게" },
] as const;

// "orbit"은 기존 잎 무리, "grow"는 줄기가 자라며 잎이 피었다 지는 모양이다.
export const vineStyleOptions = [
    { value: "orbit", label: "잎 무리" },
    { value: "grow", label: "자라는 줄기" },
] as const;

export const progressVisibilityOptions = [
    { value: "expanded", label: "항상 펼치기" },
    { value: "collapse", label: "완료 후 접기" },
    { value: "detailed", label: "도구 작업까지 보기" },
    { value: "hidden", label: "안 보기" },
] as const;

// 넓은 화면에서 탐색 영역을 두는 자리. 가로 모드는 왼쪽 사이드바, 세로 모드는 하단 패널이다.
export const navigationLayoutOptions = [
    { value: "landscape", label: "가로 모드" },
    { value: "portrait", label: "세로 모드" },
] as const;

export function isActivityAnimated(display: Prefs["activityDisplay"]): boolean {
    return display === "animatedAll";
}

// 화면 위쪽 알림을 띄워 두는 시간(초). 0이면 그 종류를 띄우지 않는다.
export const NOTICE_SECONDS = [0, 5, 10, 20, 30, 60] as const;
export type NoticeSeconds = (typeof NOTICE_SECONDS)[number];
export const topNoticeKinds = [
    ["noticeErrorSeconds", "오류 알림"],
    ["noticeQuestionSeconds", "질문 알림"],
    ["noticeDoneSeconds", "답변 완료 알림"],
] as const;

// 화면 디자인. "ink"(먹)는 배치와 색을 함께 바꾸며 표현은 design/ink.css가 소유한다.
export const designOptions = [
    { value: "ink", label: "먹" },
    { value: "current", label: "현재" },
] as const;

/// 이 기기 표시 설정.
export type Prefs = {
    initialSetupComplete?: true;
    design: (typeof designOptions)[number]["value"];
    theme: (typeof themeOptions)[number]["value"];
    fontSize: number;
    navigationLayout: (typeof navigationLayoutOptions)[number]["value"];
    enterToSend: boolean;
    confirmTerminalPaste: boolean;
    keyboardShortcuts: KeyboardShortcuts;
    runningSendMode: FollowKind;
    progressVisibility: (typeof progressVisibilityOptions)[number]["value"];
    activityDisplay: (typeof activityDisplayOptions)[number]["value"];
    sessionVineLength: "short" | "medium" | "long";
    sessionVineSpeed: "slow" | "normal" | "fast";
    sessionVineSize: (typeof vineSizeOptions)[number]["value"];
    sessionVineStyle: (typeof vineStyleOptions)[number]["value"];
    sessionVineGroups: (typeof VINE_GROUPS)[number];
    clock: "system" | "24h" | "12h";
    timeStyle: "absolute" | "relative";
    notifyDone: boolean;
    notifyApproval: boolean;
    notifyServer: boolean;
    notifySound: AttentionSound | "off";
    notifyVibrate: boolean;
    notifyPush: boolean;
    noticeErrorSeconds: NoticeSeconds;
    noticeQuestionSeconds: NoticeSeconds;
    noticeDoneSeconds: NoticeSeconds;
    recentWindows: RecentWindow[];
    recentWindow: RecentWindow;
    /// 모델 목록에 계열별 최신 버전 외의 이전 모델도 보인다.
    showAllModels: boolean;
    /// 탐색 영역 아래쪽에 Claude·Codex 사용 한도 요약을 보인다.
    showSidebarUsage: boolean;
};

// 예전 클라이언트는 작업 공간을 연 뒤에만 배치용 기기 ID를 만들었다.
export function hasLocalSetup(): boolean {
    try {
        return loadPrefs().initialSetupComplete === true || /^[A-Za-z0-9_-]{1,64}$/.test(localStorage.getItem(ID_KEY) ?? "");
    } catch { return false; }
}

export const themeOptions = [
    { value: "system", label: "시스템" },
    { value: "light", label: "밝게" },
    { value: "dark", label: "어둡게" },
    { value: "soft", label: "부드럽게" },
    { value: "light-gray", label: "밝은 회색" },
    { value: "charcoal", label: "차콜" },
] as const;

export const themeAppearance = {
    system: { name: "grove", mode: "system" },
    light: { name: "grove", mode: "light", background: "#f7f7f8" },
    dark: { name: "grove", mode: "dark", background: "#14161b" },
    soft: { name: "grove-soft", mode: "light", background: "#e9ebee" },
    "light-gray": { name: "grove-comfort", mode: "light", background: "#d4d4d4" },
    charcoal: { name: "grove-comfort", mode: "dark", background: "#242830" },
} as const satisfies Record<Prefs["theme"], { name: string; mode: "system" | "light" | "dark"; background?: string }>;
export const defaultPrefs: Prefs = {
    design: "ink", theme: "system", fontSize: 14, navigationLayout: "landscape", enterToSend: false, confirmTerminalPaste: true, clock: "system", timeStyle: "absolute",
    notifyDone: true, notifyApproval: true, notifyServer: true, notifySound: DEFAULT_ATTENTION_SOUND, notifyVibrate: true, notifyPush: true,
    noticeErrorSeconds: 20, noticeQuestionSeconds: 20, noticeDoneSeconds: 20,
    recentWindows: [...DEFAULT_RECENT_WINDOWS], recentWindow: DEFAULT_RECENT_WINDOW,
    showAllModels: false,
    showSidebarUsage: true,
    runningSendMode: "steer",
    progressVisibility: "collapse",
    keyboardShortcuts: DEFAULT_SHORTCUTS,
    activityDisplay: "animatedAll", sessionVineLength: "medium", sessionVineSpeed: "normal", sessionVineSize: "normal", sessionVineStyle: "orbit", sessionVineGroups: 2,
};
const CLOCKS: readonly Prefs["clock"][] = ["system", "24h", "12h"];
const TIME_STYLES: readonly Prefs["timeStyle"][] = ["absolute", "relative"];
const RUNNING_SEND_MODES: readonly FollowKind[] = ["queue", "steer", "interrupt"];
const VINE_LENGTHS: readonly Prefs["sessionVineLength"][] = ["short", "medium", "long"];
const VINE_SPEEDS: readonly Prefs["sessionVineSpeed"][] = ["slow", "normal", "fast"];
const PREFS_EVENT = "grove-prefs";

export function loadPrefs(): Prefs {
    try {
        const { reasoning: _legacyReasoning, sessionVines, ...saved } = JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}") as Partial<Prefs> & { reasoning?: unknown; sessionVines?: unknown };
        const prefs = { ...defaultPrefs, ...saved };
        if (!designOptions.some(({ value }) => value === prefs.design)) prefs.design = defaultPrefs.design;
        if (!themeOptions.some(({ value }) => value === prefs.theme)) prefs.theme = defaultPrefs.theme;
        if (!navigationLayoutOptions.some(({ value }) => value === prefs.navigationLayout)) prefs.navigationLayout = defaultPrefs.navigationLayout;
        // 다른 버전이 남긴 알 수 없는 시간 형식은 기본값으로 읽는다(저장값은 사용자가 바꿀 때까지 그대로 둔다).
        if (!CLOCKS.includes(prefs.clock)) prefs.clock = defaultPrefs.clock;
        if (!TIME_STYLES.includes(prefs.timeStyle)) prefs.timeStyle = defaultPrefs.timeStyle;
        if (!RUNNING_SEND_MODES.includes(prefs.runningSendMode)) prefs.runningSendMode = defaultPrefs.runningSendMode;
        if (!progressVisibilityOptions.some(({ value }) => value === prefs.progressVisibility)) prefs.progressVisibility = defaultPrefs.progressVisibility;
        prefs.keyboardShortcuts = normalizeShortcuts(prefs.keyboardShortcuts);
        if (typeof prefs.confirmTerminalPaste !== "boolean") prefs.confirmTerminalPaste = defaultPrefs.confirmTerminalPaste;
        if (typeof prefs.notifyPush !== "boolean") prefs.notifyPush = defaultPrefs.notifyPush;
        // 켜기·끄기만 있던 때의 저장값은 끄기만 그대로 두고 나머지는 기본 소리로 읽는다.
        if ((saved.notifySound as unknown) === false) prefs.notifySound = "off";
        else if (prefs.notifySound !== "off" && !attentionSoundOptions.some(({ value }) => value === prefs.notifySound)) prefs.notifySound = defaultPrefs.notifySound;
        for (const [key] of topNoticeKinds) if (!NOTICE_SECONDS.includes(prefs[key])) prefs[key] = defaultPrefs[key];
        if (typeof prefs.showAllModels !== "boolean") prefs.showAllModels = defaultPrefs.showAllModels;
        if (typeof prefs.showSidebarUsage !== "boolean") prefs.showSidebarUsage = defaultPrefs.showSidebarUsage;
        // 없앤 절약 모드("animated")를 쓰던 기기는 모든 분할 영역이 움직이는 애니메이션으로 옮긴다.
        if ((saved.activityDisplay as string | undefined) === "animated") prefs.activityDisplay = "animatedAll";
        else if (!activityDisplayOptions.some(({ value }) => saved.activityDisplay === value)) {
            prefs.activityDisplay = sessionVines === false ? "hidden" : defaultPrefs.activityDisplay;
        }
        if (!VINE_LENGTHS.includes(prefs.sessionVineLength)) prefs.sessionVineLength = defaultPrefs.sessionVineLength;
        if (!VINE_SPEEDS.includes(prefs.sessionVineSpeed)) prefs.sessionVineSpeed = defaultPrefs.sessionVineSpeed;
        if (!vineSizeOptions.some(({ value }) => value === prefs.sessionVineSize)) prefs.sessionVineSize = defaultPrefs.sessionVineSize;
        if (!vineStyleOptions.some(({ value }) => value === prefs.sessionVineStyle)) prefs.sessionVineStyle = defaultPrefs.sessionVineStyle;
        if (!VINE_GROUPS.includes(prefs.sessionVineGroups)) prefs.sessionVineGroups = defaultPrefs.sessionVineGroups;
        prefs.recentWindows = normalizeRecentWindows(Array.isArray(prefs.recentWindows) ? prefs.recentWindows : []);
        if (!isRecentWindow(prefs.recentWindow)) prefs.recentWindow = defaultPrefs.recentWindow;
        return prefs;
    } catch {
        return defaultPrefs;
    }
}

export function savePrefs(p: Prefs) {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
    applyPrefs(p);
    window.dispatchEvent(new Event(PREFS_EVENT));
}

// 설정 변경 한 번당 저장소를 한 번 읽는다. 시간 표시·입력창처럼 많이 뜨는 화면은 쓰는 필드만 구독한다.
const prefListeners = new Set<() => void>();
let snapshot = defaultPrefs;
function refreshPrefs() {
    const next = { ...loadPrefs() };
    // 정규화가 매번 만드는 두 객체도 내용이 같으면 구독 중인 참조를 보존한다.
    if (JSON.stringify(next.keyboardShortcuts) === JSON.stringify(snapshot.keyboardShortcuts)) next.keyboardShortcuts = snapshot.keyboardShortcuts;
    if (next.recentWindows.join() === snapshot.recentWindows.join()) next.recentWindows = snapshot.recentWindows;
    snapshot = next;
    for (const listener of prefListeners) listener();
}

function storageChanged(event: StorageEvent) {
    if (event.key === null || event.key === PREF_KEY) refreshPrefs();
}
function subscribePrefs(listener: () => void) {
    if (!prefListeners.size) {
        window.addEventListener(PREFS_EVENT, refreshPrefs);
        window.addEventListener("storage", storageChanged);
        refreshPrefs();
    }
    prefListeners.add(listener);
    return () => {
        prefListeners.delete(listener);
        if (!prefListeners.size) {
            window.removeEventListener(PREFS_EVENT, refreshPrefs);
            window.removeEventListener("storage", storageChanged);
        }
    };
}

export function usePrefs(): Prefs;
export function usePrefs<K extends keyof Prefs>(...keys: K[]): Pick<Prefs, K>;
export function usePrefs(...keys: (keyof Prefs)[]): Prefs {
    const previous = useRef<Prefs | null>(null);
    const selected = () => {
        if (!previous.current || !keys.length || keys.some(key => previous.current![key] !== snapshot[key])) previous.current = snapshot;
        return previous.current;
    };
    return useSyncExternalStore(subscribePrefs, selected, () => defaultPrefs);
}

/// 실제 적용되는 테마(system이면 OS 설정).
function effectiveTheme(t: Prefs["theme"]): Exclude<Prefs["theme"], "system"> {
    if (t !== "system") return t;
    return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

// Astryx는 시스템 모드에서 data-theme을 지우므로 주소창 색에 쓸 선택을 보존한다.
let appliedTheme = defaultPrefs.theme;
let appliedDesign = defaultPrefs.design;
// 먹은 기본 테마의 바탕색만 따로 쓴다. 휴대폰은 상단 바가 본문과 같은 면이라 본문 색을 쓴다(값은 design/ink.css와 같다).
const INK_BACKGROUND = { light: { wide: "#ebebe8", narrow: "#ffffff" }, dark: { wide: "#101010", narrow: "#1a1a19" } } as const;

function browserBackground(): string {
    const theme = effectiveTheme(appliedTheme);
    return appliedDesign === "ink" && (theme === "light" || theme === "dark")
        ? INK_BACKGROUND[theme][isNarrow() ? "narrow" : "wide"] : themeAppearance[theme].background;
}
let osWatch: MediaQueryList | null = null;

export function applyPrefs(p: Prefs) {
    appliedTheme = p.theme;
    appliedDesign = p.design;
    document.documentElement.dataset.design = p.design;
    document.documentElement.dataset.theme = p.theme;
    document.documentElement.dataset.astryxTheme = themeAppearance[p.theme].name;
    // 브라우저 주소창·PWA 상단 색도 테마에 맞춘다. system이면 OS 전환을 따라간다.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", browserBackground());
    if (!osWatch && typeof matchMedia === "function") {
        osWatch = matchMedia("(prefers-color-scheme: dark)");
        osWatch.addEventListener("change", () => {
            if (appliedTheme === "system") {
                document.querySelector('meta[name="theme-color"]')?.setAttribute("content", browserBackground());
            }
        });
    }
    document.documentElement.style.setProperty("--font-size", `${p.fontSize}px`);
}
