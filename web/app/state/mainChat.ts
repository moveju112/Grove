import { api } from "../api/client";
import type { MainChat, MainJob, ModelSelection } from "../api/generated";
import { useCapability } from "./capabilities";
import { useQuery } from "./store";
import type { Attachment } from "./sendRecovery";

/// 모든 프로젝트를 맡는 메인 대화가 속한 숨은 프로젝트(src/main_chat.rs의 PROJECT).
export const MAIN_PROJECT = "main";
export const MAIN_TITLE = "Canopy";

/// 메인 대화가 일을 맡긴 대화. 답변 머리줄과 이어서 말하기의 대상으로 쓴다.
export type MainTarget = { project_id: string; project_name: string; session_id: string; title: string };
export type MainAnswer = Omit<MainTarget, "session_id"> & {
    type: "main_answer"; job_id: string; session_id: string | null; status: string; text: string; attachments?: Attachment[]; error?: string; notice?: string; model?: ModelSelection;
};

export const targetLabel = (target: Pick<MainTarget, "project_name" | "title">) => `${target.project_name} · ${target.title}`;

/// 이 서버가 메인 대화를 지원할 때만 읽는다.
export function useMainChat() {
    const supported = useCapability("main_chat_v1") === true;
    return useQuery<MainChat>(supported ? "main" : null, () => api.get("/main"));
}

/// 끝나지 않은 일과 그 상태. running은 일하는 중, queued는 차례를 기다리는 중, asking은 내 답변이나 승인을 기다리는 중이다.
export function useMainJobs() {
    return (useMainChat().data?.jobs ?? []).map((job) => ({ job, state: job.asking ? "asking" as const : job.status === "queued" ? "queued" as const : "running" as const }));
}

/// 기다리는 이유. 같은 프로젝트의 앞선 일이 있으면 차례를, 없으면 그 대화의 진행 중인 요청을 기다린다.
export function waitingLabel(job: MainJob, jobs: readonly MainJob[]): string {
    const ahead = jobs.slice(0, jobs.indexOf(job)).some((other) => other.project_id === job.project_id);
    return ahead ? "앞선 일이 끝나면 시작" : "곧 시작";
}
