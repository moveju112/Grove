import { useRef } from "react";
import { Select } from "../../design/Select";
import { Stack } from "../../ui/Stack";
import { Heading, Text } from "../../ui/Text";
import { HelpTip, SentenceText } from "../HelpTip";
import { initialScope, scopeTarget, useSettingAutosave, type SettingDef, type SettingItem, type SettingsTarget } from "../ScopedSettings";
import { AutosaveStatus } from "./AutosaveStatus";
import { APPLIES, SCOPE_LABEL } from "./constants";
import { DELEGATION_OPTIONS, delegationMode, type DelegationMode } from "./delegation";

type Setting = { d: SettingDef; it: SettingItem };

/// 에이전트 위임: 끔·물어보고·자동. 켤 때는 승인 방식을 먼저 저장하고 성공한 뒤 위임을 켠다(중간에 실패하면 꺼진 채 남는다).
export function DelegationSetting({ orchestration, delegation, t, reload, scope, scopes, setScope }: {
    orchestration: Setting; delegation: Setting; t: SettingsTarget; reload: () => void;
    scope: string; scopes: string[]; setScope: (scope: string) => void;
}) {
    const enableAfterSave = useRef(false);
    const enabled = useSettingAutosave({ ...orchestration, t, reload, scope });
    const enable = (value: "solo" | "delegated") => { enabled.change(value); enabled.commit(); };
    const approval = useSettingAutosave({ ...delegation, t, reload, scope, onSaved: () => {
        if (!enableAfterSave.current) return;
        enableAfterSave.current = false;
        enable("delegated");
    } });
    const mode = delegationMode(enabled.value, approval.value);
    const applied = delegationMode(orchestration.it.effective, delegation.it.effective);
    const busy = [enabled.phase, approval.phase].some((phase) => phase === "saving" || phase === "uncertain" || phase === "conflict");
    const choose = (next: DelegationMode) => {
        enableAfterSave.current = false;
        if (next === "off") return enable("solo");
        if (approval.value === next) return enable("delegated");
        enableAfterSave.current = enabled.value !== "delegated";
        approval.change(next);
        approval.commit();
    };
    const { d } = orchestration;
    const [, target] = scopeTarget(scope, t);
    const label = (value: DelegationMode) => DELEGATION_OPTIONS.find((option) => option.value === value)!.label;
    return <Stack as="section" gap={2} padding={3} data-testid={`setting-${d.key}`} data-setting-key={d.key} data-settings-target={target}>
        <Stack gap={1.5} direction="horizontal" align="center" wrap="wrap">
            <Heading level={2} color="inherit">{d.label}</Heading>
            <HelpTip label={`${d.label} 도움말`}>
                <SentenceText text={d.description} />
                <Text type="inherit" color="inherit">{target} · {APPLIES[d.applies]}</Text>
            </HelpTip>
        </Stack>
        <Stack direction="horizontal" align="center" wrap="wrap" gap={1.5}>
            {scopes.length > 1 && <Select disabled={busy} label={`${d.label} 적용 범위`} hideLabel value={scope}
                aria-description={scope === "server" ? "모든 기기·프로젝트에 적용" : target} onChange={setScope}
                options={scopes.map((value) => ({ value, label: SCOPE_LABEL[value] }))} />}
            <Select label={d.label} hideLabel disabled={busy} value={mode} options={[...DELEGATION_OPTIONS]}
                onChange={(value) => { if (value !== mode) choose(value as DelegationMode); }} />
        </Stack>
        {!busy && scope === initialScope(d, t) && applied !== mode && mode !== "off" &&
            <Text as="p" display="block" type="supporting" color="secondary">상위 범위의 제한 때문에 지금은 ‘{label(applied)}’으로 적용돼요.</Text>}
        {/* 두 값을 저장해도 완료 표시는 한 번만 한다. */}
        {(approval.phase !== "saved" || enabled.phase === "idle") && <AutosaveStatus state={approval} applies={APPLIES[d.applies]} />}
        <AutosaveStatus state={enabled} applies={APPLIES[d.applies]} />
    </Stack>;
}
