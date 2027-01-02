import { Stack as GroveStack } from "../ui/Stack";
import { Popover, PopoverSurface, useDisclosure } from "../ui/Popover";
import * as stylex from "@stylexjs/stylex";
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuDivider, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSubMenu } from "../ui/Menu";
import { Text as GroveText } from "../ui/Text";
import { Kbd } from "../ui/Kbd";
import { Button } from "../design/Button";
import { Icon, type IconName } from "./icons";
import { composerStyles } from "./composer.stylex";
import type { AvailableModel, ModelCatalog, ModelFavorite, ModelProfile } from "../api/generated";
import { api } from "../api/client";
import { useQuery } from "../state/store";
import { useCapability } from "../state/capabilities";
import { setSharedPref, useSharedPrefs } from "../state/sharedPrefs";
import { latestModels, prefetchProfiles, readRecentProfiles, rememberRecentProfile, sortModels, stepEffort, effortLabel } from "./model-catalog";
import type { SendOptions } from "../state/sendOptions";
import { FavoriteChips, FavoriteStar, useModelFavorites } from "./ModelFavorites";
import { providerIcon } from "./usage/ProviderMark";

export function useModelCatalog(profile: ModelProfile | undefined, bound = false) {
    const supported = useCapability("turn_model_selection_v1");
    return useQuery<ModelCatalog>(supported === false || bound || !profile?.enabled ? null : `models:${profile.id}:${profile.revision}`,
        () => api.getContract("ModelCatalog", `/model-profiles/${profile!.id}/available-models`, { requires: ["turn_model_selection_v1"], timeoutMs: 35_000 }));
}

/// 모델 설정을 여는 동안 하위 메뉴와 같은 cache key로 목록을 미리 받아 둔다.
function CatalogPrefetch({ profile }: { profile: ModelProfile }) {
    useModelCatalog(profile);
    return null;
}

function isAutomatic(profile: ModelProfile | undefined) {
    return profile?.model === "default" && ["codex_oauth", "codex_cli", "claude_code"].includes(profile.protocol);
}

type ProfileModelChoice = {
    profileId: string | null; model?: string | null; includeDefault?: boolean;
    onChange: (profileId: string, model: string | null) => void;
};

export function ProfileModelMenus({ profiles, ...choice }: ProfileModelChoice & { profiles: ModelProfile[] }) {
    const [menus, setMenus] = useState<{ open: string | null; versions: Record<string, number> }>({ open: null, versions: {} });
    const onOpenChange = (id: string, expanded: boolean) => setMenus((current) => {
        const previous = current.open;
        if (!expanded) return previous === id ? { ...current, open: null } : current;
        if (previous === id) return current;
        // 하위 메뉴는 자체적으로 열리므로 이전 메뉴만 다시 마운트해 닫는다.
        const versions = previous === null ? current.versions
            : { ...current.versions, [previous]: (current.versions[previous] ?? 0) + 1 };
        return { open: id, versions };
    });
    return profiles.map((profile) => <ProfileModels key={`${profile.id}:${menus.versions[profile.id] ?? 0}`}
        profile={profile} {...choice} expanded={menus.open === profile.id}
        onOpenChange={(expanded) => onOpenChange(profile.id, expanded)} />);
}

function ProfileModels({ profile, profileId, model, onChange, includeDefault = false, expanded, onOpenChange }: ProfileModelChoice & {
    profile: ModelProfile; expanded: boolean; onOpenChange: (expanded: boolean) => void;
}) {
    const { showAllModels } = useSharedPrefs("showAllModels");
    const supported = useCapability("turn_model_selection_v1");
    const catalog = useModelCatalog(profile, !expanded);
    const automatic = isAutomatic(profile);
    const accountModel = ["codex_oauth", "codex_cli", "claude_code"].includes(profile.protocol);
    const models: AvailableModel[] = (catalog.data?.models ?? []).filter((item) => !accountModel || item.id !== "default");
    if (!automatic && !models.some((item) => item.id === profile.model)) {
        models.unshift({ id: profile.model, name: profile.model });
    }
    const selected = profileId === profile.id
        ? model ?? (automatic ? models.find((item) => item.is_default)?.id : profile.model)
        : undefined;
    const sorted = sortModels(models);
    // 이전 버전을 숨겨도 지금 고른 모델과 연결 기본 모델은 목록에 남긴다.
    const latest = latestModels(sorted, [selected, profile.model]);
    const older = sorted.length - latest.length;
    return <DropdownMenuSubMenu label={profile.name} icon={providerIcon(profile.protocol)} isDisabled={!profile.enabled}
        data-profile-id={profile.id} onOpenChange={onOpenChange} hasSpinner={catalog.loading}
        menuDataTestId={`model-profile-models-${profile.id}`}>
        <DropdownMenuRadioGroup label={`${profile.name} 모델`} value={includeDefault && !model && profileId === profile.id ? "__profile_default__" : selected}
            onChange={(id) => onChange(profile.id, id === "__profile_default__" || !includeDefault && !automatic && id === profile.model ? null : id)}>
            {includeDefault && <DropdownMenuRadioItem value="__profile_default__" label={`연결 기본 모델 · ${profile.model}`} data-option-value={profile.id} />}
            {(showAllModels ? sorted : latest).map((item) => <DropdownMenuRadioItem key={item.id} value={item.id} label={item.name}
                data-option-value={!includeDefault && !automatic && item.id === profile.model
                    ? profile.id : JSON.stringify([profile.id, item.id])} />)}
        </DropdownMenuRadioGroup>
        {older > 0 && <DropdownMenuDivider />}
        {older > 0 && <DropdownMenuCheckboxItem label="전체 모델 보기" value={showAllModels}
            endContent={showAllModels ? undefined : <GroveText as="span" type="supporting" color="secondary">+{older}</GroveText>}
            onChange={(next) => setSharedPref("showAllModels", next)} />}
        {!catalog.loading && !catalog.error && models.length === 0 && <DropdownMenuItem
            label={supported === false ? "이 서버는 모델 목록 조회를 지원하지 않아요." : "사용 가능한 모델이 없어요."} isDisabled />}
        {catalog.error instanceof Error && <DropdownMenuItem isDisabled
            label={<GroveText type="supporting" color="error" role="alert">{catalog.error.message}</GroveText>} />}
        {supported !== false && <DropdownMenuItem label="모델 목록 새로고침"
            isDisabled={catalog.loading} hasCloseOnSelect={false} onClick={() => catalog.reload()} />}
    </DropdownMenuSubMenu>;
}

export type ModelLabel = { icon: IconName; full: string; short: string };

function ModelSummary({ name, label, protocol, fast, measuring = false }: {
    name: string; label?: ReactNode; protocol?: string; fast: boolean; measuring?: boolean;
}) {
    return <GroveStack as="span" direction="horizontal" align="center" wrap="wrap" gap={1} xstyle={composerStyles.modelName}>
        {label ?? providerIcon(protocol)}
        <GroveText as="span" type="inherit" data-testid={measuring ? undefined : "model-summary"}>{name}</GroveText>
        {fast && <GroveStack as="span" direction="horizontal" align="center" gap={0} role="img" aria-label="Fast 켜짐">
            <Icon name="fast" size={14} color="blue" />
        </GroveStack>}
    </GroveStack>;
}

/// 추론 칸 고르기의 공통 상태. 목록에 없는 현재 값은 이름만 남기고 손잡이를 auto 칸에 둔다. 열기만 해서는 값을 바꾸지 않는다.
function useEffortStops(effort: string, stops: string[], onChange: (value: string) => void) {
    const [focusRing, setFocusRing] = useState(false);
    const known = stops.includes(effort);
    const at = Math.max(0, stops.indexOf(effort));
    const last = stops.length - 1;
    const pick = (next: string | undefined) => { if (next && next !== effort) onChange(next); };
    const label = known ? effortLabel(effort) : `${effortLabel(effort)} · 미지원`;
    // 보이지 않는 native range가 끌기·탭·키보드·보조 기술을 맡는다.
    const input = {
        type: "range", "aria-label": "추론", "aria-valuetext": label, min: 0, max: last, step: 1, value: at, disabled: known && last === 0,
        "data-stops": stops.join(" "),
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => pick(stops[Number(event.currentTarget.value)]),
        // 손잡이가 이미 놓인 칸을 눌러도(미지원 값의 auto) 그 칸을 고른다.
        onClick: (event: React.MouseEvent<HTMLInputElement>) => pick(stops[Number(event.currentTarget.value)]),
        onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
            const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
            if (!direction || event.ctrlKey || event.metaKey || event.shiftKey) return;
            // 방향키는 직접 옮긴다. Alt+←가 브라우저 뒤로 가기가 되지 않고, 미지원 값에서도 ←로 auto에 닿는다.
            event.preventDefault();
            pick(stepEffort(effort, stops.slice(1), direction));
        },
        onFocus: (event: React.FocusEvent<HTMLInputElement>) => setFocusRing(event.currentTarget.matches(":focus-visible")),
        onBlur: () => setFocusRing(false),
    } as const;
    return { known, at, idle: known && last === 0, label, focusRing, input, place: (index: number) => last > 0 ? index / last : 0 };
}

/// 칩 옆의 추론 단계 막대. auto부터 오름차순인 칸을 가로로 놓고, 현재 영역의 Alt+←/→와 같은 값을 바꾼다.
/// 공용 Slider로는 굵은 알약 막대를 만들 수 없어, 보이지 않는 native range 위에 직접 그린다.
function EffortBar({ effort, stops, shortcut, onChange }: {
    effort: string; stops: string[]; shortcut: boolean; onChange: (value: string) => void;
}) {
    const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    const { at, idle, label, focusRing, input, place } = useEffortStops(effort, stops, onChange);
    return <Popover label="추론" placement="above" alignment="start" width={264} padding={4} content={
        <div {...stylex.props(composerStyles.effortPanel)}>
            <div {...stylex.props(composerStyles.effortHead)}>
                <GroveText as="span" weight="semibold" data-testid="effort-name" xstyle={composerStyles.effortName}>{label}</GroveText>
                {shortcut && !touch && <GroveStack direction="horizontal" align="center" gap={1} aria-hidden="true" data-testid="effort-shortcut"
                    xstyle={composerStyles.effortKeys}>
                    <Kbd keys="alt" /><Kbd keys="left" /><Kbd keys="right" />
                </GroveStack>}
            </div>
            <div {...stylex.props(composerStyles.effortSlider, idle && composerStyles.effortSliderIdle)}>
                <div aria-hidden="true" {...stylex.props(composerStyles.effortRail)}>
                    <div {...stylex.props(composerStyles.effortFill, composerStyles.effortFillAt(place(at)))} />
                    {stops.map((stop, index) => index === at ? null : <i key={stop}
                        {...stylex.props(composerStyles.effortDot, index < at && composerStyles.effortDotFilled, composerStyles.effortDotAt(place(index)))} />)}
                </div>
                <input {...input} data-testid="effort-slider" {...stylex.props(composerStyles.effortInput)} />
                <div aria-hidden="true" {...stylex.props(composerStyles.effortThumb, composerStyles.effortThumbAt(place(at)), focusRing && composerStyles.effortThumbFocus)} />
            </div>
        </div>}>
        <Button type="button" appearance="disclosure" aria-label="추론"
            aria-keyshortcuts={shortcut ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
            data-selected-value={effort} data-testid="model-effort" xstyle={composerStyles.effortTrigger}>
            <GroveText as="span" type="inherit" color="secondary">{effortLabel(effort)}</GroveText>
            <Icon name="chevronDown" size={14} />
        </Button>
    </Popover>;
}

/// 모델 설정 팝오버의 추론 눈금 막대. 가는 선 위의 칸과 그 아래 모든 단계 이름을 보이고, 이름이나 칸을 눌러 고른다.
/// 입력의 손잡이 폭(36px)을 칸 여백과 맞춰 native range의 누른 위치가 그 칸 이름과 일치한다.
export function EffortScale({ effort, stops, onChange }: { effort: string; stops: string[]; onChange: (value: string) => void }) {
    const { known, at, idle, label, focusRing, input, place } = useEffortStops(effort, stops, onChange);
    return <div {...stylex.props(composerStyles.scale)}>
        <div {...stylex.props(composerStyles.scaleHead)}>
            <GroveText type="inherit" color="secondary">추론</GroveText>
            {!known && <GroveText as="span" type="inherit" color="secondary" data-testid="effort-scale-name">{label}</GroveText>}
        </div>
        <div {...stylex.props(composerStyles.scaleBody, idle && composerStyles.effortSliderIdle)}>
            <div aria-hidden="true" {...stylex.props(composerStyles.scaleTrack)}>
                <div {...stylex.props(composerStyles.scaleLine)} />
                <div {...stylex.props(composerStyles.scaleLine, composerStyles.scaleFill, composerStyles.scaleFillAt(place(at)))} />
                {stops.map((stop, index) => index === at ? null : <i key={stop}
                    {...stylex.props(composerStyles.scaleTick, index < at && composerStyles.scaleTickOn, composerStyles.scaleAt(place(index)))} />)}
                <div {...stylex.props(composerStyles.scaleKnob, composerStyles.scaleAt(place(at)), focusRing && composerStyles.effortThumbFocus)} />
            </div>
            <div aria-hidden="true" {...stylex.props(composerStyles.scaleNames)}>
                {stops.map((stop, index) => <span key={stop}
                    {...stylex.props(composerStyles.scaleName, known && index === at && composerStyles.scaleNameOn, composerStyles.scaleAt(place(index)))}>{effortLabel(stop)}</span>)}
            </div>
            <input {...input} aria-description="AUTO는 모델 기본값" data-testid="effort-scale" data-selected-value={effort}
                {...stylex.props(composerStyles.scaleInput)} />
        </div>
    </div>;
}

export function ModelSelect({ label, profiles, profileId, model, effort, fast = false, ready, save, onChange, onFavorite, children, onExpandedChange, effortStops, effortShortcut = false, onEffort }: {
    profiles: ModelProfile[]; profileId: string | null; model?: string | null;
    effort?: SendOptions["effort"]; fast?: boolean;
    effortStops?: string[]; effortShortcut?: boolean; onEffort?: (value: string) => void;
    ready: boolean; save: boolean;
    onChange: (profileId: string, model: string | null) => void;
    onFavorite: (favorite: ModelFavorite) => void;
    children?: ReactNode;
    /// 모델 이름 앞의 이름표. 공급자 기호를 대신한다.
    label?: ModelLabel;
    onExpandedChange: (expanded: boolean) => void;
}) {
    const settingsId = useId();
    const [isOpen, setOpen] = useState(false);
    const disclosure = useDisclosure(isOpen, setOpen);
    const [menuClearance, setMenuClearance] = useState(0);
    const trigger = useRef<HTMLButtonElement>(null);
    const measurement = useRef<HTMLSpanElement>(null);
    const shortMeasurement = useRef<HTMLSpanElement>(null);
    const [shortLabel, setShortLabel] = useState(false);
    const profile = profiles.find((p) => p.id === profileId);
    const catalog = useModelCatalog(profile);
    const automatic = isAutomatic(profile);
    const value = save ? "__save__" : model ? JSON.stringify([profileId, model]) : profileId ?? "";
    const selected = catalog.data?.models.find((m) => m.id === (model ?? profile?.model))
        ?? (automatic && !model ? catalog.data?.models.find((m) => m.is_default) : undefined);
    const summary = save ? "메시지만 저장" : selected?.name ?? model
        ?? (automatic ? "모델 선택" : profile?.model)
        ?? (profileId ? "선택한 프로필 없음" : "모델 선택");
    const detail = save || !profile || automatic && !selected && !model
        ? summary : `${summary} · ${profile.name}`;
    const shownEffort = save ? undefined : effort;
    const shownFast = !save && fast;
    const shownProtocol = save ? undefined : profile?.protocol;
    const favorites = useModelFavorites(ready);
    const concreteModel = selected?.id ?? model ?? (!automatic ? profile?.model : null);
    const currentFavorite = !save && profile?.enabled && concreteModel
        ? { profile_id: profile.id, model: concreteModel, effort: effort ?? "auto", fast: shownFast } : null;
    // 하위 메뉴를 열기 전, 최근 사용·즐겨찾기 공급자의 모델 목록을 병렬로 받아 둔다.
    const prefetch = isOpen && ready
        ? prefetchProfiles(profiles, profileId, readRecentProfiles(), favorites.state.value.map((item) => item.profile_id)) : [];
    const choose = (id: string, next: string | null) => {
        rememberRecentProfile(id);
        onChange(id, next);
    };
    const description = [summary, shownEffort, shownFast ? "Fast" : null].filter(Boolean).join(" · ");
    // 버튼의 자연 폭으로 판단한다. 두 줄 배치에서도 같은 폭을 재므로 크기 경계에서 왕복하지 않는다.
    useLayoutEffect(() => {
        const probe = measurement.current;
        const bar = probe?.closest<HTMLElement>('[data-testid="composer-bar"]');
        if (!probe || !bar) return;
        const composer = bar.closest<HTMLElement>('[data-testid="composer"]');
        const measure = () => {
            // 메뉴는 도구 줄이 아니라 입력 카드 위에 간격을 두고 띄운다.
            if (composer && trigger.current) setMenuClearance(Math.max(0,
                trigger.current.getBoundingClientRect().top - composer.getBoundingClientRect().top));
            const fixed = [...bar.querySelectorAll<HTMLElement>("[data-composer-fixed]")];
            const gap = parseFloat(getComputedStyle(bar).columnGap);
            const available = bar.clientWidth - fixed.reduce((sum, node) => sum + node.getBoundingClientRect().width, 0) - gap * fixed.length;
            const effortWidth = effortTrigger()?.getBoundingClientRect().width ?? 0;
            const full = probe.getBoundingClientRect().width + effortWidth;
            const short = shortMeasurement.current ? shortMeasurement.current.getBoundingClientRect().width + effortWidth : full;
            const expanded = short > available;
            const width = expanded ? bar.clientWidth : available;
            // 이름표를 먼저 줄이고, 그래도 넘치면 모델을 윗줄로 올려 전체 폭을 쓴다. 윗줄에도 넘치는 이름은 이름표 아래로 내려간다.
            setShortLabel(full > width && short <= width);
            onExpandedChange(expanded);
        };
        const effortTrigger = () => bar.querySelector<HTMLElement>('[data-testid="model-effort"]');
        const observer = new ResizeObserver(measure);
        observer.observe(bar);
        observer.observe(probe);
        const effortNode = effortTrigger();
        if (effortNode) observer.observe(effortNode);
        if (composer) observer.observe(composer);
        measure();
        return () => observer.disconnect();
    }, [summary, shownProtocol, shownEffort, shownFast, onExpandedChange]);
    const labelText = (text: string, measuring = false) => label && <GroveStack as="span" direction="horizontal" align="center" gap={1} xstyle={composerStyles.modelLabel} data-testid={measuring ? undefined : "model-label"}>
        <Icon name={label.icon} size={16} />{text}
    </GroveStack>;
    const probe = (ref: RefObject<HTMLSpanElement | null>, text = "") => <GroveText as="span" type="inherit" ref={ref} aria-hidden="true" xstyle={composerStyles.modelMeasurement}>
        <ModelSummary name={summary} label={labelText(text, true)} protocol={shownProtocol} fast={shownFast} measuring />
    </GroveText>;
    return <GroveStack direction="horizontal" align="center" gap={0} width="fit-content" maxWidth="100%" xstyle={composerStyles.modelControl}>
        <Button {...disclosure} ref={trigger} aria-haspopup="dialog" aria-expanded={isOpen} aria-controls={isOpen ? settingsId : undefined} type="button" appearance="disclosure" aria-label={label ? `${label.full} 설정` : "모델 설정"} title={label ? `${label.full} · ${description}` : description} xstyle={composerStyles.modelTrigger}>
            <ModelSummary name={summary} label={label && labelText(shortLabel ? label.short : label.full)} protocol={shownProtocol} fast={shownFast} />
            {probe(measurement, label?.full)}
            {label && probe(shortMeasurement, label.short)}
        </Button>
        {shownEffort && effortStops && onEffort && <EffortBar effort={shownEffort} stops={effortStops} shortcut={effortShortcut} onChange={onEffort} />}
        {prefetch.map((item) => <CatalogPrefetch key={item.id} profile={item} />)}
        {isOpen && <PopoverSurface id={settingsId} label="모델 설정" anchor={() => trigger.current} onClose={() => setOpen(false)}
            placement="above" gap={2} offset={menuClearance} width="min(304px, calc(100vw - 2 * var(--spacing-3)))" padding={3}>
            <GroveStack gap={1} data-testid="model-settings">
                <FavoriteChips favorites={favorites} current={currentFavorite} profiles={profiles} currentName={summary}
                    labelFor={(item) => (item.profile_id === profileId ? catalog.data?.models.find((m) => m.id === item.model)?.name : undefined) ?? item.model}
                    onApply={(favorite) => { rememberRecentProfile(favorite.profile_id); onFavorite(favorite); }} />
                <GroveStack direction="horizontal" align="center" justify="between" gap={2} minHeight={44}>
                    <GroveText type="inherit" color="secondary">모델</GroveText>
                    <GroveStack direction="horizontal" align="center" justify="end" gap={1} xstyle={composerStyles.modelControl}>
                    <DropdownMenu placement="above" alignment="end"
                        renderTrigger={(props) => <Button {...props} type="button" appearance="disclosure" density="touch"
                            xstyle={composerStyles.profileTrigger} title={detail}
                            aria-label="모델 프로필" data-selected-value={value} data-selected-profile={profileId ?? ""}
                            disabled={!ready}>
                            {providerIcon(shownProtocol)}
                            <GroveText type="inherit" maxLines={1}>{summary}</GroveText>
                            {detail !== summary && <GroveStack gap={0} maxWidth="35%" xstyle={composerStyles.profileDetail}>
                                <GroveText type="supporting" color="secondary" maxLines={1}>{" · "}{profile!.name}</GroveText>
                            </GroveStack>}
                            <Icon name="chevronDown" size={16} />
                        </Button>}>
                        <ProfileModelMenus profiles={profiles} profileId={profileId} model={model} onChange={choose} />
                    </DropdownMenu>
                    <FavoriteStar favorites={favorites} current={currentFavorite} profiles={profiles} />
                    </GroveStack>
                </GroveStack>
                {catalog.error instanceof Error && <GroveText type="supporting" color="error" role="alert">{catalog.error.message}</GroveText>}
                {children}
            </GroveStack>
        </PopoverSurface>}
    </GroveStack>;
}
