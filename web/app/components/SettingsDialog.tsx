import { lazy, Suspense } from "react";
import { Stack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "../design/Button";
import { CreationDialog } from "./create/CreationDialog";
import { Icon } from "./icons";
import { LoadingBar } from "./LoadingScreen";
import type { OpenTarget } from "./Workspace";
import { ACCOUNT_NAMES } from "../state/accountPanels";

const Settings = lazy(async () => ({ default: (await import("./Settings")).Settings }));
const AgentLogin = lazy(async () => ({ default: (await import("./AgentLogin")).AgentLogin }));

export function SettingsDialog({ target, projectName, onClose }: {
    target: OpenTarget; projectName?: string; onClose: () => void;
}) {
    // agent-login: 로그인 알림의 `로그인`으로 열면 바로 로그인을 시작한다. agent-auth: 계정 상태만 연다.
    const [, opener, protocol] = /^(agent-auth|agent-login):(claude_code|codex_cli)$/.exec(target.resource_id ?? "") ?? [];
    const agent = protocol ? { protocol, name: ACCOUNT_NAMES[protocol]!, autoStart: opener === "agent-login" } : null;
    const label = agent ? `${agent.name} 로그인` : target.title || "설정";
    return <CreationDialog label={label} onClose={onClose} width={agent ? "36em" : "76em"}>
        <Stack as="header" direction="horizontal" align="center" justify="between" gap={2}>
            <Heading level={2}>{label}</Heading>
            <Button type="button" appearance="icon" aria-label={agent ? "로그인 창 닫기" : "설정 닫기"} onClick={onClose}>
                <Icon name="close" size={16} />
            </Button>
        </Stack>
        <Stack height={agent ? undefined : "min(48em, calc(100dvh - 9em))"} isScrollable={Boolean(agent)}>
            <Suspense fallback={<LoadingBar label="설정 여는 중…" />}>
                {agent ? <AgentLogin key={agent.protocol} protocol={agent.protocol} name={agent.name} disabled={false} showName={false} autoStart={agent.autoStart} />
                    : <Settings projectId={target.project_id} projectName={projectName}
                    sessionId={target.resource_id?.startsWith("session:") ? target.resource_id.slice(8) : undefined}
                    initialMenu={target.resource_id === "shortcuts" ? "shortcuts" : undefined} />}
            </Suspense>
        </Stack>
    </CreationDialog>;
}
