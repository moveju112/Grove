import * as stylex from "@stylexjs/stylex";

// 서랍의 수명·포커스·퇴장은 Astryx가 소유한다. 손가락을 따라가는 중간 위치만 앱이 제공한다.
export const mobilePanelStyles = stylex.create({
    // Astryx 서랍의 기본 곡선과 같은 원자 클래스를 앱도 만들면 테마 규칙보다 우선하므로 여기서 직접 지정한다.
    ease: { transitionTimingFunction: "var(--motion-ease)" },
    dragging: (offset: number, progress: number) => ({
        transform: `translateX(${offset}%)`,
        transitionDuration: "0ms",
        "::backdrop": {
            opacity: progress,
            transitionDuration: "0ms",
        },
    }),
});
