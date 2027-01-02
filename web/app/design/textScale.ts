/** iOS의 본문 글자(보통 17px)가 얼마나 커졌는지 재어 `--text-scale`로 알린다. 다른 휴대폰은 CSS의 `env(preferred-text-scale)`이 맡는다. */
export function installTextScale() {
    // macOS Safari도 이 글꼴을 알지만 크기가 늘 13px이라 손가락으로 쓰는 기기에서만 잰다.
    if (!CSS.supports("font", "-apple-system-body") || !matchMedia("(pointer: coarse)").matches) return;
    const probe = document.createElement("span");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:fixed;inset:0 auto auto 0;width:1em;height:1em;visibility:hidden;pointer-events:none;font:-apple-system-body";
    document.documentElement.append(probe);
    new ResizeObserver(() => document.documentElement.style.setProperty("--text-scale", String(parseFloat(getComputedStyle(probe).fontSize) / 17))).observe(probe);
}
