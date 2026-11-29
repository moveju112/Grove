import { Text as GroveText } from "@astryxdesign/core/Text";
import "@xterm/xterm/css/xterm.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { guardComposition } from "./terminal/input";
import { acquireTerminal, keptState, type LiveState, type LiveTerminal } from "./terminal/liveTerminal";
import { TerminalKeys } from "./terminal/TerminalKeys";
import { LoadingBar } from "./LoadingScreen";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { useServerBlockReason } from "./pwa/lifecycle";
import { terminalAction } from "./pwa/terminalAction";
import { Stack } from "@astryxdesign/core/Stack";
import { usePaneVisible } from "../state/paneVisibility";
import { terminalLayout } from "./terminal/terminal-layout.stylex";
import { useTerminalClipboard } from "./terminal/useTerminalClipboard";

/// 터미널 탭. 연결과 xterm 화면은 LiveTerminal이 쥐고, 이 컴포넌트는 그것을 화면에 붙였다 뗀다.
export function TerminalView({ projectId, terminalId, focused }: { projectId: string; terminalId: string; focused: boolean }) {
    const serverBlocked = useServerBlockReason();
    const visible = usePaneVisible();
    const host = useRef<HTMLDivElement>(null);
    const live = useRef<LiveTerminal | null>(null);
    const blocked = useRef(serverBlocked);
    blocked.current = serverBlocked;
    const [{ conn, err, modifiers, inputBlocked }, setState] = useState<LiveState>(() => keptState(projectId, terminalId));
    const [retry, setRetry] = useState(0);
    const blockedReason = serverBlocked ?? inputBlocked;
    const onBlocked = useCallback((reason: string) => live.current?.block(reason), []);
    const { bindClipboard, clipboardUI } = useTerminalClipboard(focused, conn === "open", blockedReason, onBlocked);

    useEffect(() => {
        const element = host.current!;
        const terminal = acquireTerminal(projectId, terminalId);
        live.current = terminal;
        setState(terminal.state);
        const unsubscribe = terminal.subscribe(setState);
        terminal.setServerBlocked(blocked.current);
        terminal.attach(element);
        const removeCompositionGuard = guardComposition(element);
        const removeClipboard = bindClipboard(element, terminal.term, terminal.keyboard);
        return () => {
            unsubscribe();
            removeClipboard();
            removeCompositionGuard();
            live.current = null;
            terminal.detach();
        };
    }, [projectId, terminalId, retry, bindClipboard]);

    useEffect(() => { live.current?.setServerBlocked(serverBlocked); }, [serverBlocked]);
    useEffect(() => {
        if (focused && conn === "open" && !blockedReason) live.current?.term.focus();
    }, [focused, conn, blockedReason]);

    const connecting = conn === "connecting" || conn === "closed";
    return (
        <Stack gap={1.5} height="100%" minHeight={0} data-testid="terminal-view" data-conn={conn}>
            {connecting && visible && <LoadingBar label="터미널 연결 중…" />}
            {err && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{err}</GroveText>}
            {blockedReason && <GroveText as="p" display="block" type="inherit" color="warning" role="status" data-testid="terminal-blocked">
                {blockedReason} 터미널 입력·크기 전송을 멈췄습니다. PTY를 종료하지 않았으며 차단 중 입력은 복구 후 다시 보내지 않습니다.
            </GroveText>}
            {(conn === "missing" || conn === "error") && <ServerActionButton variant="secondary" density="compact" onClick={() => setRetry((n) => n + 1)}>터미널 다시 확인</ServerActionButton>}
            <Stack gap={0} padding={1} xstyle={terminalLayout.host} ref={host} />
            {clipboardUI}
            {/* 연결을 기다리는 동안에도 자리를 지켜, 연결 직후 터미널 크기가 한 번 더 바뀌지 않게 한다. */}
            {(connecting || conn === "open") && (
                <TerminalKeys modifiers={modifiers} blockedReason={blockedReason ?? (conn === "open" ? null : "터미널을 연결하는 중입니다.")}
                    onToggle={(key) => { terminalAction(() => live.current?.keyboard.toggle(key), onBlocked); live.current?.term.focus(); }}
                    onReset={() => { live.current?.keyboard.reset(); live.current?.term.focus(); }}
                    onKey={(data) => { terminalAction(() => live.current?.keyboard.data(data), onBlocked); live.current?.term.focus(); }} />
            )}
        </Stack>
    );
}
