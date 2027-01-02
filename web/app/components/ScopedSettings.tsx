import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "../ui/Menu";
import { ProfileModelMenus, useModelCatalog } from "./ModelSelect";
import { catalogModel, effortChoices, modelEfforts } from "./model-catalog";
import { Stack as GroveStack } from "../ui/Stack";
import { Grid } from "../ui/Grid";
import { Switch } from "../ui/Switch";
import { Heading as GroveHeading, Text as GroveText } from "../ui/Text";
import { Button as GroveButton } from "../design/Button";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BooleanSelect } from "./BooleanSelect";
import { Icon } from "./icons";
import { HelpTip, SentenceText } from "./HelpTip";
import { ApiError, api } from "../api/client";
import { useQuery } from "../state/store";
import type { ModelProfile, ModelSelection } from "../api/generated";
import { APPLIES, SCOPE_LABEL } from "./settings/constants";
import { useAutosave } from "./settings/useAutosave";
import { AutosaveStatus } from "./settings/AutosaveStatus";
import type { SettingLinkReady } from "./settings-links/reveal";
import { SettingsGroup } from "./SettingsGroup";
import { TextInput } from "../design/Fields";
import { Select } from "../design/Select";
import { workflowStyles } from "./settings/workflow.stylex";
import { DelegationSetting } from "./settings/DelegationSetting";
import { providerIcon } from "./usage/ProviderMark";
import { VoiceSetup } from "./voice/VoiceSetup";

export type SettingDef = {
    key: string;
    menu: string;
    label: string;
    description: string;
    keywords: string;
    kind: "bool" | "int" | "string" | "enum" | "tool_list" | "model";
    options: string[];
    min: number | null;
    max: number | null;
    default: unknown;
    scopes: string[];
    applies: "immediate" | "next_turn" | "restart";
    advanced: boolean;
};
type Layer = { scope_id: string; value: unknown; revision: number };
export type SettingItem = { key: string; default: unknown; layers: Record<string, Layer>; effective: unknown; source: string };
type Item = SettingItem;

const ENUM_LABEL: Record<string, Record<string, string>> = {
    "output.style": { default: "디폴트", detailed: "디테일", simple: "심플", minimal: "미니멀", "extreme-minimal": "익스트림 미니멀" },
    "display.progress": { expanded: "항상 펼치기", collapse: "완료 후 접기", detailed: "생각·코드 수정까지 보기", hidden: "안 보기" },
    "display.work_flow": { files: "파일 카드", summary: "한 줄 요약", steps: "흐름 막대" },
    "composer.running_send": { queue: "대기열", steer: "합치기", interrupt: "중단 후 전송" },
    "tools.mode": { ask: "ask · 승인 요청", bypass: "bypass · 승인 생략" },
};
const PROFILE_KEYS = new Set(["model.default_profile", "context.summary_profile", "session.title_profile", "memory.profile"]);
export const ROLE_DISABLED = "__role_disabled__";
/// 보조 작업의 계정 한도 소진 시 대체 모델(서버 usage_fallback::KEYS).
export const isFallbackProfile = (key: string) => ["session.title_fallback", "context.summary_fallback", "memory.fallback"].includes(key)
    || key.startsWith("agents.fallback.");
export const isRoleProfile = (key: string) => key !== "model.default_profile"
    && (PROFILE_KEYS.has(key) || key.startsWith("agents.profile.") || isFallbackProfile(key));

export function profileChoiceValue(value: unknown): string {
    if (!value || typeof value !== "object") return String(value ?? "");
    const selected = value as ModelSelection;
    return selected.model ? JSON.stringify([selected.profile_id, selected.model]) : selected.profile_id;
}

export function ProfileChoice({ d, value, disabled, edit, roleEnabled, onEffortChange, workflow, caption = "모델" }: {
    d: SettingDef; value: unknown; disabled: boolean; edit: (value: unknown) => void; roleEnabled?: boolean;
    onEffortChange?: (selection: ModelSelection) => void; workflow?: boolean; caption?: string;
}) {
    const profiles = useModelProfiles();
    const selection = value && typeof value === "object" ? value as ModelSelection : undefined;
    const id = selection?.profile_id ?? String(value ?? "");
    const selected = profiles.data?.find((profile) => profile.id === id);
    const requiresModel = d.key === "session.title_profile" || d.key === "memory.profile";
    const substitute = isFallbackProfile(d.key);
    const fallback = substitute ? "전환 안 함" : d.key === "context.summary_profile" ? "대화 모델로 압축"
        : d.key.startsWith("agents.profile.") ? "부모 대화 모델 사용" : "기기 선택 또는 첫 활성 모델";
    const optionProfile = (workflow || roleEnabled) && onEffortChange && selected?.enabled ? selected : undefined;
    const effortProfile = optionProfile?.capabilities.effort !== false ? optionProfile : undefined;
    const catalog = useModelCatalog(optionProfile && ["codex_cli", "codex_oauth", "claude_code", "anthropic"].includes(optionProfile.protocol) ? optionProfile : undefined);
    const catalogEntry = catalogModel(catalog.data?.models, optionProfile, selection?.model);
    const efforts = modelEfforts(effortProfile, catalogEntry);
    const effort = selection?.effort ?? "auto";
    const fast = selection?.service_tier;
    const fastTier = optionProfile?.capabilities.fast ? catalogEntry?.service_tiers?.find((tier) => tier.id === "priority") : undefined;
    // 모델을 바꾸면 추론 강도·속도는 초기화되고, 둘 중 하나만 바꿀 때는 다른 값을 유지한다.
    const chooseOptions = (next: { effort?: string; service_tier?: string }) => onEffortChange?.({ profile_id: id, model: selection?.model ?? null,
        ...(next.effort && next.effort !== "auto" ? { effort: next.effort } : {}), ...(next.service_tier ? { service_tier: next.service_tier } : {}) });
    return <GroveStack gap={1} width={workflow ? "100%" : 220} maxWidth="100%">
        <Grid gap={workflow ? 2 : 1} xstyle={workflow ? workflowStyles.fields : undefined} data-testid={workflow ? "workflow-fields" : undefined}>
        <GroveStack gap={1} xstyle={workflow ? workflowStyles.field : undefined}>
        {workflow && <GroveText type="supporting" color="secondary">{caption}</GroveText>}
        {isRoleProfile(d.key) ? <DropdownMenu renderTrigger={(props) => <GroveButton {...props} type="button" appearance="disclosure"
            aria-label={d.label} disabled={disabled || !profiles.data} width="100%"
            data-selected-value={roleEnabled === false ? ROLE_DISABLED : profileChoiceValue(value)}>
            <GroveStack as="span" width="100%" direction="horizontal" align="center" justify="between" gap={1.5}>
                <GroveStack as="span" direction="horizontal" align="center" gap={1} xstyle={workflowStyles.field}>
                {roleEnabled !== false && providerIcon(selected?.protocol)}
                <GroveText as="span" type="inherit" maxLines={1}>{roleEnabled === false ? "사용 안 함" : selected ? `${selected.name} · ${selection?.model ?? selected.model}` : id ? "사용 불가 모델" : requiresModel ? "모델 선택" : fallback}</GroveText>
                </GroveStack>
                <Icon name="chevronDown" size={16} />
            </GroveStack>
        </GroveButton>}>
            <DropdownMenuRadioGroup label={d.label} value={roleEnabled === false ? ROLE_DISABLED : id ? undefined : ""} onChange={edit}>
                {roleEnabled !== undefined && <DropdownMenuRadioItem value={ROLE_DISABLED} label="사용 안 함" data-option-value={ROLE_DISABLED} />}
                {!requiresModel && <DropdownMenuRadioItem value="" label={fallback} data-option-value="" />}
            </DropdownMenuRadioGroup>
            <ProfileModelMenus profiles={profiles.data ?? []} profileId={roleEnabled === false ? null : id}
                model={selection?.model} includeDefault onChange={(profile_id, model) => edit(model ? { profile_id, model } : profile_id)} />
        </DropdownMenu> : <Select label={d.label} hideLabel value={roleEnabled === false ? ROLE_DISABLED : id} disabled={disabled || !profiles.data} onChange={edit}
            options={[...(roleEnabled === undefined ? [] : [{ value: ROLE_DISABLED, label: "사용 안 함" }]), { value: "", label: fallback },
                ...(id && profiles.data && !selected ? [{ value: id, label: "사용 불가 모델(삭제됐거나 접근 불가)", disabled: true }] : []),
                ...(profiles.data ?? []).map((profile) => ({ value: profile.id, disabled: profile.enabled === false, icon: providerIcon(profile.protocol),
                    label: `${profile.name} · ${profile.protocol} · ${profile.model}${profile.enabled === false ? " · 비활성" : ""}` }))]} />}
        </GroveStack>
        {effortProfile && onEffortChange && (efforts.length > 0 || effort !== "auto") &&
            <GroveStack direction={workflow ? "vertical" : "horizontal"} align={workflow ? "stretch" : "center"} gap={workflow ? 1 : 1.5}
                xstyle={workflow ? workflowStyles.field : undefined}>
                <GroveText type="supporting" color="secondary">추론 강도</GroveText>
                <Select label={`${d.label} 추론 강도`} hideLabel variant={workflow ? undefined : "ghost"} value={effort} disabled={disabled}
                    onChange={(value) => chooseOptions({ effort: value, service_tier: fast })}
                    options={effortChoices(effort, efforts)} />
            </GroveStack>}
        {optionProfile && (fastTier || fast) && (() => {
            const control = <Switch label={`${d.label} Fast`} isLabelHidden value={!!fast} isDisabled={disabled || (!fast && !fastTier)}
                labelTooltip="켜면 사용량이 늘어날 수 있어요." onChange={(on) => chooseOptions({ effort, service_tier: on ? fastTier?.id : undefined })} />;
            return workflow ? <GroveStack gap={2} xstyle={[workflowStyles.field, workflowStyles.fast]}>
                <GroveText type="supporting" color="secondary">Fast</GroveText>
                <GroveStack as="span" direction="horizontal" align="center" xstyle={workflowStyles.fastControl}>{control}</GroveStack>
            </GroveStack> : <GroveStack direction="horizontal" align="center" gap={1.5}>
                <GroveText type="supporting" color="secondary">Fast</GroveText>{control}
            </GroveStack>;
        })()}
        </Grid>
        {selected && roleEnabled === undefined && !workflow && <GroveText type="supporting" color="secondary"> 전송 대상: {selected.base_url || "서버 설치 CLI"} · {selected.model}</GroveText>}
        {id && profiles.data && (!selected || selected.enabled === false) && <GroveText as="p" display="block" type="supporting" color="warning" role="status">{substitute ? "대체 모델을 사용할 수 없어 한도를 다 써도 전환하지 않아요." : "현재 모델을 사용할 수 없습니다. 다른 모델로 자동 전환하지 않습니다."}</GroveText>}
        {Boolean(profiles.error) && <GroveText as="p" display="block" type="inherit" color="error" role="alert">모델 목록을 읽지 못했습니다. <GroveButton variant="secondary" density="compact" onClick={profiles.reload}>다시 읽기</GroveButton></GroveText>}
    </GroveStack>;
}

/// 연 위치(프로젝트·대화)를 정확히 가리키는 대상 정보. 탭을 열 때 고정되어 pane 전환으로 바뀌지 않는다(CONFIG-005, SETTINGS-024).
export type SettingsTarget = { projectId?: string; projectName?: string; sessionId?: string; sessionTitle?: string };

/// 범위별 설정 편집기.
const SETTING_GROUPS: Record<string, string> = {
    model: "기본 모델", output: "대화·응답", user: "대화·응답", composer: "대화·응답", display: "대화·응답",
    session: "대화·응답", sessions: "대화·응답", context: "컨텍스트", voice: "대화·응답",
    agents: "에이전트 실행", memory: "메모리 정리", tools: "도구·권한", runs: "실행 한도",
    storage: "보관·정리", approval: "승인",
};

export function initialScope(d: SettingDef, target: SettingsTarget) {
    return target.sessionId && d.scopes.includes("session") ? "session"
        : target.projectId && d.scopes.includes("project") ? "project" : "server";
}

export function useEffectiveSettings(target: SettingsTarget, enabled = true) {
    const p = new URLSearchParams();
    if (target.sessionId) p.set("session_id", target.sessionId);
    else if (target.projectId) p.set("project_id", target.projectId);
    return useQuery<{ items: Item[] }>(enabled ? `settings:${target.sessionId ?? target.projectId ?? "-"}` : null, () => api.get(`/settings/effective?${p}`));
}

/// 모델 프로필 목록. 설정 화면 진입 시 항목 정의와 함께 미리 시작하고, 모델 선택 행이 같은 key를 공유한다.
export function useModelProfiles(enabled = true) {
    return useQuery<ModelProfile[]>(enabled ? "profiles" : null, () => api.get("/model-profiles"));
}

export function ScopedSettings({ defs, registry = defs, target, linkedKey, onLinkReady, grouped = false }: {
    defs: SettingDef[]; registry?: SettingDef[]; target: SettingsTarget;
    linkedKey?: string; onLinkReady?: SettingLinkReady; grouped?: boolean;
}) {
    const eff = useEffectiveSettings(target);
    const root = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (!linkedKey || !onLinkReady || !defs.some((definition) => definition.key === linkedKey)) return;
        if (eff.error) return onLinkReady(linkedKey, null);
        if (!eff.data || eff.loading) return;
        // 이 편집기에 속한 실제 행만 조회한다. 키는 CSS selector에 삽입하지 않는다.
        const row = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-setting-key]") ?? [])
            .find((element) => element.dataset.settingKey === linkedKey) ?? null;
        onLinkReady(linkedKey, row);
    }, [linkedKey, onLinkReady, defs, eff.data, eff.error, eff.loading]);
    const groups = new Map<string, SettingDef[]>();
    for (const definition of defs) {
        const title = definition.key.startsWith("agents.profile.") ? "역할별 모델" : SETTING_GROUPS[definition.key.split(".")[0]!] ?? "기본 설정";
        const group = groups.get(title);
        if (group) group.push(definition);
        else groups.set(title, [definition]);
    }
    const renderRow = (d: SettingDef) => {
        const it = eff.data?.items.find((i) => i.key === d.key);
        if (!it) return null;
        const key = `${d.key}:${target.sessionId ?? target.projectId ?? "-"}`;
        const delegation = d.key === "agents.orchestration" ? registry.find((item) => item.key === "agents.delegation") : undefined;
        const delegationItem = delegation && eff.data?.items.find((item) => item.key === delegation.key);
        return delegation && delegationItem
            ? <ScopedRow key={key} d={d} t={target}>{(scope) => <DelegationSetting key={scope.scope} {...scope} t={target} reload={eff.reload}
                orchestration={{ d, it }} delegation={{ d: delegation, it: delegationItem }} />}</ScopedRow>
            : <ScopedRow key={key} d={d} t={target}>{(scope) => <SettingValue key={scope.scope} {...scope} d={d} it={it} t={target} reload={eff.reload} />}</ScopedRow>;
    };
    return (
        <Grid gap={grouped ? 4 : 0} ref={root}>
            {grouped ? Array.from(groups, ([title, definitions]) => <SettingsGroup key={title} title={title}
                scope={[...new Set(definitions.map((definition) => scopeTarget(initialScope(definition, target), target)[1]))].join(" · ")}>
                {definitions.map(renderRow)}
            </SettingsGroup>) : defs.map(renderRow)}
        </Grid>
    );
}

/// 범위 → (저장 경로의 scope_id, 화면 대상명)
export function scopeTarget(scope: string, t: SettingsTarget): [string, string] {
    if (scope === "session") return [t.sessionId!, `대화 “${t.sessionTitle ?? t.sessionId}”`];
    if (scope === "project") return [t.projectId!, `프로젝트 “${t.projectName ?? t.projectId}”`];
    return ["-", "서버 전체"];
}

type ScopeChoice = { scope: string; scopes: string[]; setScope: (scope: string) => void };
function ScopedRow({ d, t, children }: { d: SettingDef; t: SettingsTarget; children: (scope: ScopeChoice) => ReactNode }) {
    const scopes = d.scopes.filter((s) => s === "server" || (s === "project" && t.projectId) || (s === "session" && t.sessionId));
    const [scope, setScope] = useState<string>(initialScope(d, t));
    return children({ scope, scopes, setScope });
}

export function useSettingAutosave({ d, it, t, reload, scope, onSaved }: {
    d: SettingDef; it: Item; t: SettingsTarget; reload: () => void; scope: string; onSaved?: (value: unknown) => void;
}) {
    const layer = it.layers[scope];
    const normalize = (item: Item) => {
        const value = item.layers[scope]?.value ?? item.effective;
        // 이전 간결하게 설정을 다섯 가지 스타일 중 심플로 표시한다.
        if (d.key === "output.style" && value === "concise") return "simple";
        return d.kind === "int" ? String(value ?? "") : value ?? "";
    };
    return useAutosave<unknown>({
        id: `${scope}:${scopeTarget(scope, t)[0]}:${d.key}`, value: normalize(it), revision: layer?.revision ?? 0,
        save: async (value, revision, key) => {
            if (d.kind === "int" && !/^-?\d+$/.test(String(value))) throw new ApiError(422, "invalid_input", "정수를 입력하세요.");
            try {
                const result = await api.put<{ item: Item }>(`/settings/${scope}/${scopeTarget(scope, t)[0]}/${d.key}`,
                    { expected_revision: revision, value: d.kind === "int" ? Number(value) : value }, { key });
                return { value: normalize(result.item), revision: result.item.layers[scope]!.revision };
            } finally { reload(); }
        },
        onSaved,
    });
}

function SettingValue({ d, it, t, reload, scope, scopes, setScope }: {
    d: SettingDef; it: Item; t: SettingsTarget; reload: () => void; scope: string; scopes: string[]; setScope: (scope: string) => void;
}) {
    const state = useSettingAutosave({ d, it, t, reload, scope });
    const value = state.value;
    const edit = state.change;
    const choose = (value: unknown) => { edit(value); state.commit(); };
    const [, target] = scopeTarget(scope, t);
    return (
        <GroveStack as="section" gap={2} padding={3} data-testid={`setting-${d.key}`} data-setting-key={d.key} data-settings-target={target}>
            <GroveStack gap={1.5} direction="horizontal" align="center" wrap="wrap">
            <GroveHeading level={2} color="inherit">{d.label}</GroveHeading>
            <HelpTip label={`${d.label} 도움말`}>
                <SentenceText text={d.description} />
                <GroveText type="inherit" color="inherit">{target} · {APPLIES[d.applies]}</GroveText>
                <GroveText type="inherit" color="inherit">실제 적용값: <code>{JSON.stringify(it.effective)}</code> ({SCOPE_LABEL[it.source]}) · 기본값 <code>{JSON.stringify(it.default)}</code></GroveText>
            </HelpTip>
            </GroveStack>
            <GroveStack direction="horizontal" align="center" wrap="wrap" gap={1.5}>
                {scopes.length > 1 && (
                    <Select disabled={state.phase === "saving" || state.phase === "uncertain"} label={`${d.label} 적용 범위`} hideLabel value={scope}
                        aria-description={scope === "server" ? "모든 기기·프로젝트에 적용" : target}
                        onChange={setScope}
                        options={scopes.map((value) => ({ value, label: SCOPE_LABEL[value] }))} />
                )}
                {d.kind === "bool" && (
                    <BooleanSelect label={d.label} hideLabel value={Boolean(value)} onChange={choose} />
                )}
                {d.kind === "enum" && (
                    <Select label={d.label} hideLabel value={String(value ?? "")} onChange={choose}
                        options={d.options.map((value) => ({ value, label: ENUM_LABEL[d.key]?.[value] ?? value }))} />
                )}
                {d.kind === "int" && (
                    <TextInput type="number" label={d.label} isLabelHidden min={d.min ?? undefined} max={d.max ?? undefined} value={String(value)} onChange={edit} onBlur={state.blur} />
                )}
                {(PROFILE_KEYS.has(d.key) || d.key.startsWith("agents.profile.")) && <ProfileChoice d={d} value={value} disabled={false} edit={choose} />}
                {((d.kind === "string" && !(PROFILE_KEYS.has(d.key) || d.key.startsWith("agents.profile."))) || d.kind === "tool_list") && (
                    <TextInput
                        label={d.label} isLabelHidden
                        placeholder={d.kind === "tool_list" ? "예: web_fetch, shell" : undefined}
                        value={String(value ?? "")}
                        onChange={edit}
                        onBlur={state.blur}
                    />
                )}
            </GroveStack>
            {d.key === "tools.mode" && (value === "bypass" || it.effective === "bypass") && (
                <GroveText as="p" display="block" type="supporting" color="warning">
                    <SentenceText text="파일 변경·명령 실행·외부 요청을 확인 없이 허용해요. 금지한 도구와 위임의 별도 정책은 유지돼요." />
                </GroveText>
            )}
            {d.key === "tools.full_access" && (Boolean(value) || Boolean(it.effective)) && (
                <GroveText as="p" display="block" type="supporting" color="warning">
                    셸이 프로젝트 밖 파일·네트워크·서버 계정의 자격증명에 접근할 수 있어요. 임의 명령을 허용하므로 신뢰하는 작업에만 켜세요.
                </GroveText>
            )}
            {d.key === "voice.enabled" && <VoiceSetup />}
            <AutosaveStatus state={state} applies={APPLIES[d.applies]} />
        </GroveStack>
    );
}
