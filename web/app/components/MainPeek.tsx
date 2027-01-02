import { type ReactNode, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "../design/Button";
import type { MainTarget } from "../state/mainChat";
import { PaneVisibility } from "../state/paneVisibility";
import { closeOnEscape } from "../ui/layer/escape";
import { Stack, StackItem } from "../ui/Stack";
import { Text } from "../ui/Text";
import { Icon } from "./icons";
import { JobIcon } from "./JobIcon";
import { mainStyles } from "./main-chat.stylex";
import { splitStyles } from "./split-layout.stylex";
import { PaneToolsTarget } from "./ui/Controls";
import type { Opener } from "./Workspace";

/// 대화와 작업 과정을 나란히 놓을 수 있는 최소 폭.
const BESIDE_WIDTH = 900;

type Peek = { shown: string | null; toggle: (target: MainTarget) => void };
const MainPeek = createContext<Peek | null>(null);

/// 작업 과정을 옆에서 여는 자리. 좁은 화면에는 없으므로 그 대화로 이동한다.
export const useMainPeek = () => useContext(MainPeek);

/// Canopy 옆에 맡긴 일의 작업 과정을 연다. 대화는 내리지 않으므로 닫으면 읽던 자리로 돌아온다.
export function MainPeekHost({ open, visible, session, children }: {
    open: Opener; visible: boolean; session: (target: MainTarget) => ReactNode; children: ReactNode;
}) {
    const host = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
    const before = useRef<HTMLElement | null>(null);
    const [target, setTarget] = useState<MainTarget | null>(null);
    const [covers, setCovers] = useState(false);
    useLayoutEffect(() => {
        const node = host.current!;
        // 숨긴 배치의 폭 0으로 모양을 바꾸지 않는다.
        const measure = () => { if (node.clientWidth) setCovers(node.clientWidth < BESIDE_WIDTH); };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const shown = target?.session_id ?? null;
    const toggle = useCallback((next: MainTarget) => {
        before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setTarget((current) => current?.session_id === next.session_id ? null : next);
    }, []);
    useEffect(() => shown && visible ? closeOnEscape(() => setTarget(null)) : undefined, [shown, visible]);
    useLayoutEffect(() => {
        if (!shown) return;
        panel.current?.focus({ preventScroll: true });
        return () => {
            // 사용자가 옮겨 둔 초점은 그대로 둔다.
            const active = document.activeElement;
            if (active && active !== document.body && !panel.current?.contains(active)) return;
            requestAnimationFrame(() => before.current?.focus({ preventScroll: true }));
        };
    }, [shown]);
    const peek = useMemo(() => ({ shown, toggle }), [shown, toggle]);
    return <MainPeek.Provider value={peek}>
        <Stack ref={host} direction="horizontal" gap={2} xstyle={mainStyles.host}>
            <Stack direction="horizontal" gap={0} xstyle={mainStyles.chat} inert={!!target && covers}>{children}</Stack>
            {target && <Stack as="aside" ref={panel} gap={0} tabIndex={-1} aria-label={`${target.project_name} ${target.title} 작업 과정`}
                data-testid="main-peek" data-covers={covers || undefined} xstyle={[mainStyles.panel, covers && mainStyles.cover]}>
                <Stack direction="horizontal" align="center" gap={2} xstyle={mainStyles.panelHead}>
                    <JobIcon id={target.project_id} name={target.project_name} size={20} />
                    <Text weight="bold" maxLines={1} xstyle={mainStyles.project}>{target.project_name}</Text>
                    <Text color="secondary" maxLines={1} xstyle={mainStyles.title}>{target.title}</Text>
                    <Button type="button" appearance="icon" aria-label="이 대화로 이동" title="이 대화로 이동" onClick={() => {
                        setTarget(null);
                        open({ kind: "session", project_id: target.project_id, resource_id: target.session_id, title: target.title });
                    }}><Icon name="expand" size={16} /></Button>
                    <Button type="button" appearance="icon" aria-label="작업 과정 닫기" title="닫기 (Esc)" onClick={() => setTarget(null)}><Icon name="close" size={16} /></Button>
                </Stack>
                <PaneVisibility.Provider value={visible}>
                    <PaneToolsTarget.Provider value={false}>
                        <StackItem key={target.session_id} size="fill" isScrollable xstyle={splitStyles.body} data-testid="pane-body">{session(target)}</StackItem>
                    </PaneToolsTarget.Provider>
                </PaneVisibility.Provider>
            </Stack>}
        </Stack>
    </MainPeek.Provider>;
}
