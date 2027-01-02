import { HintText } from "../../design/HintText";
import { VisuallyHidden } from "../../ui/VisuallyHidden";
import { Stack } from "../../ui/Stack";
import { Text as GroveText } from "../../ui/Text";
import { Button as GroveButton } from "../../design/Button";
import { api } from "../../api/client";
import type { Project, Session } from "../../api/generated";
import type { Layout } from "../../state/layout";
import { useQuery } from "../../state/store";
import { rememberedProjectName } from "../../state/workspaceStartup";
import type { Opener } from "../Workspace";
import { Icon } from "../icons";
import { MAIN_PROJECT, MAIN_TITLE, useMainJobs } from "../../state/mainChat";
import { navigationContext, projectTarget, resourceLabel } from "./context";
import { navigationStyles } from "./navigation.stylex";

export type NavigationContextProps = {
    layout?: Layout;
    projects: Project[];
    splitProject?: Project;
    open: Opener;
    onBrowseProjects: () => void;
    sidebarOpen: boolean;
    narrow?: boolean;
};

/// 맡긴 일이 있으면 몇 개가 남았는지, 없으면 맡는 범위를 보인다.
function MainSummary() {
    const states = useMainJobs();
    const asking = states.filter(({ state }) => state === "asking").length, rest = states.length - asking;
    return <>{asking > 0 && <GroveText type="inherit" color="warning" weight="semibold">답변 필요 {asking}</GroveText>}
        {asking > 0 && rest > 0 && " · "}{rest > 0 && `진행 중 ${rest}`}{!states.length && "모든 프로젝트"}</>;
}

export function NavigationContext({ layout, projects, splitProject, open, onBrowseProjects, sidebarOpen, narrow = false }: NavigationContextProps) {
    const selected = navigationContext(layout, projects);
    const session = useQuery<Session>(selected.sessionId ? `session:${selected.sessionId}` : null,
        () => api.get(`/sessions/${selected.sessionId}`));
    const tabContext = navigationContext(layout, projects, session.data);
    // 빈 탭 영역도 포커스된 프로젝트 분할에 속한다.
    const context = splitProject ? { ...tabContext, projectId: splitProject.id, project: splitProject } : tabContext;
    const parentProject = projectTarget(context);
    const projectName = context.project?.name ?? rememberedProjectName(context.projectId) ?? `프로젝트 ${context.projectId}`;
    const projectLabel = `프로젝트: ${projectName} (${context.projectId})`;
    const sessionName = context.session?.title ?? `세션 ${context.sessionId}`;
    const sessionLabel = `세션: ${sessionName} (${context.sessionId})${session.error ? " · 조회 실패" : ""}`;
    const tab = context.tab;
    const projectCurrent = tab?.kind === "project";
    const sessionCurrent = tab?.kind === "session";
    // 메인 대화는 한 프로젝트에 속하지 않으므로 프로젝트 화면으로 가는 링크 대신 맡는 범위를 보인다.
    if (context.projectId === MAIN_PROJECT) return <Stack as="nav" direction={narrow ? "vertical" : "horizontal"} align={narrow ? undefined : "center"} justify={narrow ? "center" : undefined}
        gap={narrow ? 0 : 2} xstyle={navigationStyles.root} aria-label="현재 위치" data-testid="navigation-context" data-project-id={context.projectId} data-session-id={context.sessionId}>
        <GroveText type="inherit" color="inherit" maxLines={1} aria-current="page" data-ui="location-title">{MAIN_TITLE}</GroveText>
        <GroveText type={narrow ? "inherit" : "supporting"} color={narrow ? "inherit" : "secondary"} maxLines={1} data-ui="location-project"><MainSummary /></GroveText>
    </Stack>;
    const browseProjects = <GroveButton type="button" appearance="link" onClick={onBrowseProjects}
        aria-label="프로젝트 탐색" aria-expanded={sidebarOpen}>Grove</GroveButton>;
    if (narrow) return <Stack as="nav" gap={0} justify="center" xstyle={navigationStyles.root}
        aria-label="현재 위치" data-testid="navigation-context"
        data-project-id={context.projectId} data-session-id={context.sessionId}>
        {tab ? <GroveText type="inherit" color="inherit" maxLines={1} aria-current="page" data-ui="location-title">
            {sessionCurrent ? context.session?.title ?? tab.title : projectCurrent ? "새 대화" : resourceLabel(tab)}
        </GroveText> : browseProjects}
        {parentProject && (projectCurrent
            ? <GroveText type="inherit" color="inherit" maxLines={1} data-ui="location-project">{projectName}</GroveText>
            : <GroveButton type="button" appearance="link" density="compact" data-ui="location-project"
                aria-label={`${projectLabel} 프로젝트 화면으로`} onClick={() => open(parentProject)}>{projectName}</GroveButton>)}
    </Stack>;
    return <Stack as="nav" direction="horizontal" align="center" gap={splitProject ? 1 : 0} xstyle={navigationStyles.root}
        aria-label="현재 위치" data-testid="navigation-context"
        data-project-id={context.projectId} data-session-id={context.sessionId}>
        {splitProject && <>{browseProjects}<Icon name="chevronRight" size={12} /><Icon name="folder" size={14} /></>}
        {parentProject ? projectCurrent
            ? <HintText type="inherit" color="inherit" maxLines={1} xstyle={navigationStyles.project}
                aria-current="page" aria-label={projectLabel} hint={projectLabel}>{projectName}</HintText>
            : <GroveButton type="button" appearance="link" xstyle={navigationStyles.project}
            aria-label={`${projectLabel} 프로젝트 화면으로`}
            title={`${projectLabel} 프로젝트 화면으로`} onClick={() => open(parentProject)}>
            <HintText type="inherit" color="inherit" maxLines={1} hint={projectLabel}>{projectName}</HintText>
        </GroveButton> : browseProjects}
        {!projectCurrent && <VisuallyHidden>
            <GroveText as="span" aria-current="page" aria-label={sessionCurrent ? sessionLabel : undefined}>
                {sessionCurrent ? `세션 · ${sessionName}${session.error ? " · 조회 실패" : ""}`
                    : tab ? resourceLabel(tab) : layout ? "빈 영역" : "배치 불러오는 중…"}
            </GroveText>
        </VisuallyHidden>}
    </Stack>;
}
