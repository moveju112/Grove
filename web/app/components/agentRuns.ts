import { api } from "../api/client";
import { useQuery } from "../state/store";

export type AgentRun = {
    id: string;
    parent_session_id: string;
    child_session_id: string;
    agent_id: string;
    depth: number;
    status: "running" | "completed" | "failed" | "cancelled" | "interrupted";
    result: string | null;
    created_at: string;
    /// 마지막 자식 턴 상태. 질문만 기다리면 awaiting_input.
    turn_status?: string | null;
};

const LABEL: Record<AgentRun["status"], string> = {
    running: "진행 중",
    completed: "완료",
    failed: "실패",
    cancelled: "취소됨",
    interrupted: "중단됨",
};

/// 진행 중인 자식 작업이 지금 무엇을 하는지(WORKFLOW-007). 승인·답변 대기는 사용자가 자식 대화에서 처리해야 한다.
const WAITING: Record<string, string> = {
    queued: "시작 대기",
    awaiting_approval: "승인 필요",
    awaiting_input: "답변 필요",
};

export function runLabel(r: Pick<AgentRun, "status" | "turn_status">): { text: string; needsUser: boolean } {
    const waiting = r.status === "running" && r.turn_status ? WAITING[r.turn_status] : undefined;
    return waiting
        ? { text: waiting, needsUser: r.turn_status === "awaiting_approval" || r.turn_status === "awaiting_input" }
        : { text: LABEL[r.status], needsUser: false };
}

export function useAgentRuns(sessionId: string) {
    return useQuery<{ runs: AgentRun[]; parent: AgentRun | null }>(`agent-runs:${sessionId}`, () => api.get(`/sessions/${sessionId}/agent-runs`));
}
