import { api } from "../api/client";
import type { Project } from "../api/generated";
import { useQuery } from "../state/store";
import { ProjectIcon } from "./ProjectIcon";

/// 일을 맡은 프로젝트의 아이콘. 프로젝트 정보를 받기 전이나 지운 프로젝트는 이름의 첫 글자로 보인다.
export function JobIcon({ id, name, size }: { id: string; name: string; size: 12 | 16 | 20 }) {
    const project = useQuery<Project>(`project:${id}`, () => api.get(`/projects/${id}`));
    return <ProjectIcon size={size} project={project.data ?? { id, name, icon: null }} />;
}
