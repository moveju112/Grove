import { useState } from "react";
import { api } from "../api/client";
import type { Definition, Session } from "../api/generated";
import { Button } from "../design/Button";
import { Select } from "../design/Select";
import { useQuery } from "../state/store";
import { Stack } from "../ui/Stack";
import { Heading, Text } from "../ui/Text";
import { CreationDialog } from "./create/CreationDialog";
import { Icon } from "./icons";
import { useServerBlockReason } from "./pwa/lifecycle";
import { ServerActionButton } from "./pwa/ServerActionButton";
import { ActionMenu } from "./ui/Controls";
import { Divider } from "../ui/Divider";
import { WorktreeSelect } from "./WorktreesPanel";
import type { Opener } from "./Workspace";

/// 도구 패널 머리줄의 대화 메뉴. 가끔 쓰는 대화 관리와 프로젝트 파일의 진입점이다.
export function SessionMenu({ session: s, close, open, act, onError, fork, forking }: {
    session: Session; close: () => void; open: Opener; act: (run: () => Promise<unknown>) => Promise<void>; onError: (message: string) => void;
    fork: (inherit: boolean) => Promise<unknown>; forking: boolean;
}) {
    const [placing, setPlacing] = useState(false);
    const archived = !!s.archived_at;
    const patch = (change: object) => act(() => api.patch(`/sessions/${s.id}`, { expected_revision: s.revision, ...change }));
    return <>
        <ActionMenu label="대화 메뉴">
            <ServerActionButton type="button" appearance="navigation" density="touch" onClick={() => {
                const title = prompt("대화 이름", s.title);
                if (title && title !== s.title) void patch({ title });
            }}>이름 바꾸기</ServerActionButton>
            {!archived && <ServerActionButton type="button" appearance="navigation" density="touch" title="모델로 짧은 제목을 만듭니다(모델 비용 발생)" onClick={() => void act(async () => {
                const r = await api.post<{ applied: boolean; message?: string }>(`/sessions/${s.id}/title`, {});
                if (!r.applied) onError(`제목을 바꾸지 않았습니다: ${r.message ?? ""}`);
            })}>제목 새로 짓기</ServerActionButton>}
            <ServerActionButton type="button" appearance="navigation" density="touch" disabled={archived || forking} onClick={() => {
                const inherit = confirm("모델 컨텍스트도 이어받을까요?\n확인: 대화와 컨텍스트 계승 / 취소: 대화 기록만 표시하고 새 컨텍스트");
                void act(() => fork(inherit));
            }}>{forking ? "분기 중…" : "분기"}</ServerActionButton>
            <Divider />
            <Button type="button" appearance="navigation" density="touch" onClick={() => open({ kind: "file", project_id: s.project_id, title: "파일" })}>프로젝트 파일</Button>
            <Button type="button" appearance="navigation" density="touch" onClick={() => setPlacing(true)}>작업 위치·워크플로우</Button>
            <Button type="button" appearance="navigation" density="touch" onClick={() => {
                close();
                open({ kind: "settings", project_id: s.project_id, resource_id: `session:${s.id}`, title: `설정 · ${s.title}` });
            }}>대화 설정</Button>
            <Divider />
            <ServerActionButton type="button" appearance="navigation" density="touch" onClick={() => void patch({ archived: !archived })}>{archived ? "복원" : "보관"}</ServerActionButton>
            {archived && <ServerActionButton type="button" appearance="navigation" density="touch" onClick={() => {
                const t = prompt(`영구 삭제는 되돌릴 수 없습니다. 메시지·실행 기록이 모두 지워집니다.\n확인하려면 대화 제목을 그대로 입력하세요: ${s.title}`);
                if (t === null) return;
                void act(() => api.post(`/sessions/${s.id}/delete`, { expected_revision: s.revision, confirm_title: t }));
            }}><Text type="inherit" color="error">영구 삭제</Text></ServerActionButton>}
        </ActionMenu>
        {placing && <PlaceDialog session={s} onClose={() => setPlacing(false)} patch={patch} />}
    </>;
}

function PlaceDialog({ session: s, onClose, patch }: { session: Session; onClose: () => void; patch: (change: object) => Promise<void> }) {
    const blocked = useServerBlockReason();
    const workflows = useQuery<Definition[]>("definitions:workflow", () => api.get("/definitions?kind=workflow"));
    const [error, setError] = useState<string | null>(null);
    const archived = !!s.archived_at;
    return <CreationDialog label="작업 위치·워크플로우" onClose={onClose}>
        <Stack as="header" direction="horizontal" align="center" justify="between" gap={3}><Heading level={2}>작업 위치·워크플로우</Heading>
            <Button type="button" variant="secondary" appearance="icon" aria-label="닫기" onClick={onClose}><Icon name="close" /></Button>
        </Stack>
        <Stack gap={3}>
            <WorktreeSelect projectId={s.project_id} sessionId={s.id} current={s.worktree_id} disabled={archived || !!s.active_turn || !!blocked} onError={setError} />
            {s.active_turn && <Text type="supporting" color="secondary">작업 위치는 실행이 끝난 뒤 바꿀 수 있어요.</Text>}
            <Select label="워크플로우" value={s.workflow_id ?? "default"}
                disabled={archived || !!blocked} disabledMessage={blocked ?? undefined}
                onChange={(value) => void patch({ workflow_id: value === "default" ? null : value })}
                options={(workflows.data ?? []).filter((w) => w.enabled || w.id === s.workflow_id)
                    .map((w) => ({ value: w.id, label: `${w.name}${!w.enabled ? " (꺼짐 · 다음 요청은 기본 워크플로우)" : ""}` }))} />
            {error && <Text color="error" role="alert">{error}</Text>}
        </Stack>
    </CreationDialog>;
}
