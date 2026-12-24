import { Heading } from "@astryxdesign/core/Heading";
import { Stack } from "@astryxdesign/core/Stack";
import type { ReactNode } from "react";
import { PaneVisibility } from "../../state/paneVisibility";
import { workspaceStyles } from "../workspace.stylex";
import { dockStyles } from "./dock.stylex";
import { connectedAccounts, SidebarUsage, useAccountUsage } from "./SidebarUsage";

/** 세로 모드의 하단 탐색 패널. 접어도 목록 상태와 스크롤을 유지하도록 마운트한 채 화면 아래로 내린다. */
export function NavigationDock({ open, projects, recent, controls, showUsage, onOpenUsage, onAuthenticate }: {
    open: boolean; projects: ReactNode; recent: ReactNode; controls: ReactNode;
    showUsage: boolean; onOpenUsage: () => void; onAuthenticate: (protocol: string) => void;
}) {
    const usage = useAccountUsage(showUsage);
    const hasUsage = showUsage && (!usage.data || connectedAccounts(usage.data).length > 0);
    return <Stack gap={0} xstyle={[dockStyles.space, open && dockStyles.spaceOpen]}>
        <Stack gap={0} role="complementary" aria-label="탐색" data-testid="sidebar" inert={!open}
            xstyle={[workspaceStyles.navigation, dockStyles.panel, !hasUsage && dockStyles.withoutUsage, !open && dockStyles.closed]}>
            <Stack gap={0} xstyle={[dockStyles.column, dockStyles.projects]}>{projects}</Stack>
            <Stack gap={0} xstyle={[dockStyles.column, dockStyles.divided]}>{recent}</Stack>
            <Stack gap={0} xstyle={[dockStyles.column, dockStyles.divided, hasUsage && dockStyles.usage]}>
                {hasUsage && <Heading level={2} type="navigation" xstyle={[dockStyles.title, dockStyles.usageTitle]}>사용 한도</Heading>}
                {showUsage && <PaneVisibility value={open}>
                    <Stack gap={0} xstyle={dockStyles.usageBody}>
                        <SidebarUsage presentation="dock" onOpen={onOpenUsage} onAuthenticate={onAuthenticate} />
                    </Stack>
                </PaneVisibility>}
                <Stack align="center" gap={0} xstyle={dockStyles.controls}>{controls}</Stack>
            </Stack>
        </Stack>
    </Stack>;
}
