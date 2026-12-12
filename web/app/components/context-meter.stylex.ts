import * as stylex from "@stylexjs/stylex";

export const contextMeterStyles = stylex.create({
    ring: { display: "block", width: "var(--spacing-4)", height: "var(--spacing-4)" },
    track: { opacity: 0.3 },
    card: {
        width: "min(356px, 100vw - 80px)", maxWidth: "calc(100vw - 16px)",
        paddingInline: 0, paddingBlock: 0, borderRadius: 19,
        backgroundColor: "color-mix(in srgb, var(--panel) 94%, var(--text))", borderColor: "color-mix(in srgb, var(--line-strong) 94%, var(--text))",
        "::after": {
            content: '""', position: "absolute", right: 12, bottom: -6, width: 10, height: 10,
            transform: "rotate(45deg)", backgroundColor: "inherit", pointerEvents: "none",
            borderBottom: "1px solid var(--line-strong)", borderRight: "1px solid var(--line-strong)",
        },
        "--muted": "color-mix(in srgb, var(--text) 76%, var(--panel))",
    },
    // HoverCard 안쪽 기본 여백에 더해 화면 폭에 따라 16~19px를 확보한다.
    content: { padding: "clamp(4px, 4vw - 10px, 9px)", rowGap: "clamp(12px, 4vw, 19px)" },
    title: { fontSize: "clamp(16px, 4vw, 19px)", lineHeight: 1.35, fontWeight: 640 },
    body: { columnGap: "clamp(10px, 4.6vw, 22px)" },
    gauge: {
        position: "relative", width: "37.6%", aspectRatio: "1", flexShrink: 0,
        color: "color-mix(in srgb, var(--split-line) 82%, white)", containerType: "inline-size",
    },
    largeRing: { position: "absolute", inset: 0, width: "100%", height: "100%" },
    largeTrack: { stroke: "color-mix(in srgb, var(--line-strong) 94%, var(--text))" },
    percent: { fontSize: "22cqi", fontWeight: 650, letterSpacing: "-0.025em", lineHeight: 1.35 },
    caption: { fontSize: "clamp(12px, 3vw, 14px)", lineHeight: 1.35 },
    stats: { flexGrow: 1, minWidth: 0 },
    name: { fontSize: "clamp(12px, 3.2vw, 15px)", whiteSpace: "nowrap" },
    value: { fontSize: "clamp(13px, 3.4vw, 16px)", lineHeight: 1.9, fontWeight: 570, overflowWrap: "anywhere", textAlign: "end" },
    unit: { marginTop: "var(--spacing-1)", textAlign: "end", fontSize: "clamp(12px, 2.8vw, 13px)" },
    warning: { color: "var(--warn)" },
    compress: {
        minHeight: 46, fontSize: "clamp(14px, 3.4vw, 16px)", fontWeight: 590, borderRadius: 12,
        backgroundColor: { default: "color-mix(in srgb, var(--accent-weak) 86%, var(--split-line))", ":hover": "color-mix(in srgb, var(--accent-weak) 78%, var(--split-line))" },
        color: "color-mix(in srgb, var(--text) 67%, var(--split-line))", borderWidth: 0,
    },
});
