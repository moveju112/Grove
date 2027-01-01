import { Stack } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import type { ReactNode } from "react";
import { api } from "../api/client";
import { useQuery } from "../state/store";
import type * as L from "../state/layout";
import { Button } from "../design/Button";
import type { Opener } from "./Workspace";

type TerminalRow = { id: string; name: string; status: "running" | "exited" | "lost" };

/// 모바일 오른쪽 서랍의 터미널 목록. 열린 터미널 탭과 탭 없이 실행 중인 터미널을 함께 보이고, 없으면 표시하지 않는다.
export function MobileTerminals({ projectId, tabs, renderTab, open }: {
    projectId: string;
    tabs: L.Tab[];
    renderTab: (tab: L.Tab) => ReactNode;
    open: Opener;
}) {
    const list = useQuery<{ terminals: TerminalRow[] }>(`terminals:${projectId}`, () => api.get(`/projects/${projectId}/terminals`));
    const detached = (list.data?.terminals ?? []).filter((t) => t.status === "running" && !tabs.some((tab) => tab.resource_id === t.id));
    if (!tabs.length && !detached.length) return null;
    return <Stack as="section" gap={1} padding={2} aria-label="터미널" data-testid="mobile-terminals">
        <GroveText type="supporting" color="secondary" weight="medium">터미널</GroveText>
        {tabs.map(renderTab)}
        {detached.map((t) => <Button key={t.id} type="button" appearance="navigation" data-testid="mobile-terminal"
            onClick={() => open({ kind: "terminal", project_id: projectId, resource_id: t.id, title: t.name })}>
            {t.name}
        </Button>)}
    </Stack>;
}
