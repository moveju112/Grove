import { type ReactNode, createContext, useCallback, useContext, useMemo, useState } from "react";
import { Button } from "../design/Button";
import type { MainTarget } from "../state/mainChat";
import { PaneVisibility } from "../state/paneVisibility";
import { Stack, StackItem } from "../ui/Stack";
import { Text } from "../ui/Text";
import { Icon } from "./icons";
import { JobIcon } from "./JobIcon";
import { mainStyles } from "./main-chat.stylex";
import { splitStyles } from "./split-layout.stylex";
import { PaneToolsTarget } from "./ui/Controls";
import { SidePanel, SidePanelHost } from "./ui/SidePanel";
import { sidePanelStyles } from "./ui/side-panel.stylex";
import type { Opener } from "./Workspace";

type Peek = { shown: string | null; toggle: (target: MainTarget) => void };
const MainPeek = createContext<Peek | null>(null);

/// 작업 과정을 옆에서 여는 자리. 좁은 화면에는 없으므로 그 대화로 이동한다.
export const useMainPeek = () => useContext(MainPeek);

/// Canopy 옆에 맡긴 일의 작업 과정을 연다.
export function MainPeekHost({ open, visible, session, children }: {
    open: Opener; visible: boolean; session: (target: MainTarget) => ReactNode; children: ReactNode;
}) {
    const [target, setTarget] = useState<MainTarget | null>(null);
    const shown = target?.session_id ?? null;
    const toggle = useCallback((next: MainTarget) => setTarget((current) => current?.session_id === next.session_id ? null : next), []);
    const close = () => setTarget(null);
    const peek = useMemo(() => ({ shown, toggle }), [shown, toggle]);
    return <MainPeek.Provider value={peek}>
        <SidePanelHost>
            {children}
            <SidePanel label={target ? `${target.project_name} ${target.title} 작업 과정` : "작업 과정"} isOpen={!!target} isVisible={visible} subject={shown ?? ""}
                onClose={close} data-testid="main-peek">
                {target && <>
                    <Stack direction="horizontal" align="center" gap={2} xstyle={sidePanelStyles.head}>
                        <JobIcon id={target.project_id} name={target.project_name} size={20} />
                        <Text weight="bold" maxLines={1} xstyle={mainStyles.project}>{target.project_name}</Text>
                        <Text color="secondary" maxLines={1} xstyle={mainStyles.title}>{target.title}</Text>
                        <Button type="button" appearance="icon" aria-label="이 대화로 이동" title="이 대화로 이동" onClick={() => {
                            close();
                            open({ kind: "session", project_id: target.project_id, resource_id: target.session_id, title: target.title });
                        }}><Icon name="expand" size={16} /></Button>
                        <Button type="button" appearance="icon" aria-label="작업 과정 닫기" title="닫기 (Esc)" onClick={close}><Icon name="close" size={16} /></Button>
                    </Stack>
                    <PaneVisibility.Provider value={visible}>
                        <PaneToolsTarget.Provider value={false}>
                            <StackItem key={target.session_id} size="fill" isScrollable xstyle={splitStyles.body} data-testid="pane-body">{session(target)}</StackItem>
                        </PaneToolsTarget.Provider>
                    </PaneVisibility.Provider>
                </>}
            </SidePanel>
        </SidePanelHost>
    </MainPeek.Provider>;
}
