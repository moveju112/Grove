import { Stack } from "@astryxdesign/core/Stack";
import { terminalLayout } from "./terminal-layout.stylex";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Button as GroveButton } from "../../design/Button";
import { AUXILIARY_KEYS, type Modifiers } from "./input";

type Props = {
    modifiers: Modifiers;
    blockedReason?: string | null;
    onToggle: (key: keyof Modifiers) => void;
    onReset: () => void;
    onKey: (data: string) => void;
};

export function TerminalKeys({ modifiers, blockedReason, onToggle, onReset, onKey }: Props) {
    const active = modifiers.ctrl || modifiers.alt;
    return (
        <Stack gap={2} xstyle={terminalLayout.keys}>
            <Stack direction="horizontal" wrap="wrap" gap={1} role="group" aria-label="보조 키"
                onPointerDown={(event) => event.preventDefault()}>
                {(["ctrl", "alt"] as const).map((key) => (
                    <GroveButton key={key} appearance="choice" density="touch"
                        disabled={!!blockedReason} title={blockedReason ?? undefined}
                        aria-pressed={modifiers[key]}
                        onClick={() => onToggle(key)}>{key === "ctrl" ? "Ctrl" : "Alt"}</GroveButton>
                ))}
                {AUXILIARY_KEYS.map(([label, seq]) => (
                    <GroveButton key={label} appearance="choice" density="touch"
                        disabled={!!blockedReason} title={blockedReason ?? undefined}
                        aria-label={label === "↑" ? "위 화살표" : label === "↓" ? "아래 화살표"
                            : label === "←" ? "왼쪽 화살표" : label === "→" ? "오른쪽 화살표" : label}
                        onClick={() => onKey(seq)}>{label}</GroveButton>
                ))}
            </Stack>
            <Stack direction="horizontal" align="center" justify="between" gap={2}>
                <GroveText type="supporting" color="secondary" role="status">
                    {active ? `${[modifiers.ctrl && "Ctrl", modifiers.alt && "Alt"].filter(Boolean).join("+")} · 다음 키 한 번에 적용` : "보조키는 다음 키 한 번에 적용"}
                </GroveText>
                {/* 자리를 항상 차지해, 보조키를 켜고 끌 때 줄이 늘어 터미널 크기가 바뀌지 않게 한다. */}
                <GroveButton appearance="choice" density="touch" xstyle={!active && terminalLayout.unused} onClick={onReset}>보조키 해제</GroveButton>
            </Stack>
        </Stack>
    );
}
