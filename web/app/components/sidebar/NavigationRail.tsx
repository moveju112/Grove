import { LayoutPanel } from "@astryxdesign/core/Layout";
import { Stack } from "@astryxdesign/core/Stack";
import type { ReactNode } from "react";
import type { Project, ProjectFolder } from "../../api/generated";
import { Button } from "../../design/Button";
import { groupProjects } from "../../state/projectFolders";
import { ProjectIcon } from "../ProjectIcon";
import { workspaceStyles } from "../workspace.stylex";
import { railStyles } from "./rail.stylex";
import { useCapability } from "../../state/capabilities";
import { openContextMenu } from "../../state/contextMenu";
import { archiveProject } from "../ProjectMenu";
import { useServerBlockReason } from "../pwa/lifecycle";

/** 가로 모드에서 접은 사이드바. 48px 폭에 프로젝트 아이콘, 최근 대화 고리, 사용량, 조작 버튼을 세로로 둔다. 프로젝트는 사이드바와 같은 순서(폴더 다음에 폴더 밖)로 펼쳐 놓는다. */
export function NavigationRail({ toggle, projects, folders, selectedProjectId, onOpenProject, onEditProject, onProjectHistory, warmProject, recent, usage, controls }: {
    toggle: ReactNode; projects: readonly Project[]; folders: readonly ProjectFolder[]; selectedProjectId: string | null | undefined;
    onOpenProject: (project: Project) => void; onEditProject: (project: Project, field: "name" | "icon", trigger: HTMLButtonElement) => void;
    onProjectHistory: (project: Project, trigger: HTMLButtonElement) => void; warmProject: (id: string) => void; recent: ReactNode; usage: ReactNode; controls: ReactNode;
}) {
    const icons = useCapability("project_icons_v1");
    const blocked = Boolean(useServerBlockReason());
    return <LayoutPanel width={48} padding={0} isScrollable={false}
        role="navigation" label="빠른 탐색" data-testid="sidebar-rail" xstyle={[workspaceStyles.navigation, workspaceStyles.rail]}>
        <Stack align="center" gap={0} height="100%" xstyle={railStyles.frame}>
            <Stack align="center" justify="center" minHeight={40}>{toggle}</Stack>
            <Stack gap={0} align="center" role="group" aria-label="프로젝트" xstyle={railStyles.projects} data-testid="rail-projects">
                {groupProjects(projects, folders).flatMap((group) => group.projects).map((project) => <Button key={project.id} type="button" appearance="icon"
                    xstyle={[railStyles.control, railStyles.project]} data-project={project.id}
                    aria-label={project.name} aria-current={selectedProjectId === project.id ? "page" : undefined}
                    title={project.available ? project.name : `${project.name} (경로 없음)`}
                    onPointerDown={() => warmProject(project.id)} onFocus={() => warmProject(project.id)}
                    onClick={() => onOpenProject(project)}
                    onContextMenu={(event) => {
                        const trigger = event.currentTarget;
                        openContextMenu(event, `${project.name} 메뉴`, [
                            { label: "이름 변경", isDisabled: blocked, onClick: () => onEditProject(project, "name", trigger) },
                            ...(icons !== false ? [{ label: "아이콘 변경", isDisabled: blocked, onClick: () => onEditProject(project, "icon", trigger) }] : []),
                            { label: "기록", onClick: () => onProjectHistory(project, trigger) },
                            { label: "보관", isDisabled: blocked, onClick: () => void archiveProject(project).catch((e: unknown) => alert(e instanceof Error ? e.message : "보관 실패")) },
                        ]);
                    }}>
                    <ProjectIcon size={20} project={project} />
                </Button>)}
            </Stack>
            {recent}{usage}{controls}
        </Stack>
    </LayoutPanel>;
}
