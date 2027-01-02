import { List as GroveList, ListItem as GroveListItem } from "@astryxdesign/core/List";
import { Code } from "@astryxdesign/core/Code";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Stack as GroveStack, StackItem } from "@astryxdesign/core/Stack";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Heading as GroveHeading } from "@astryxdesign/core/Heading";
import { Link } from "@astryxdesign/core/Link";
import { Button as GroveButton } from "../design/Button";
import { useEffect, useState } from "react";
import { CreationDialog } from "./create/CreationDialog";
import { When } from "./When";
import { createPortal } from "react-dom";
import { HOSTS_KEY, insecureRemote, loadHosts, markHostOpened, recentHosts, removeHost, saveHost, type Host } from "../state/hosts";
import { currentServer, parseConnectionLink, renameServer, savedServerFor, savedServers, type SavedServer } from "../api/transport";
import { losesInputOnReload } from "../state/composerMemory";
import { forgetServer, switchServer } from "../state/serverStorage";

import { Icon } from "./icons";
import { SentenceText } from "./HelpTip";
import { TextInput } from "../design/Fields";

function pagesServer(): SavedServer | null {
    try { return currentServer(); } catch { return null; }
}

function registeredServers(current: SavedServer): SavedServer[] {
    try { return savedServers(); } catch { return [current]; }
}

/// 전환은 화면을 다시 로드한다. 쓰던 글은 기기에 남지만, 다 올리지 못한 첨부처럼 사라지는 것이 있으면 묻는다.
function openServer(id: string) {
    if (losesInputOnReload() && !confirm("다 올리지 못한 첨부가 사라져요. 데몬을 전환할까요?")) return;
    switchServer(id);
}

/// 사이드바에서 등록한 다른 서버로 바로 옮긴다. 옮길 곳이 없으면 표시하지 않는다.
/// 목록은 그릴 때마다 읽는다. 설정에서 바꾼 목록은 설정 창을 닫을 때 반영된다.
export function HostSwitcher({ compact = false }: { compact?: boolean }) {
    const server = pagesServer();
    const hosts = server ? [] : loadHosts(localStorage);
    const items = server
        ? registeredServers(server).filter((other) => other.id !== server.id).map((other) =>
            <DropdownMenuItem key={other.id} label={other.name} onClick={() => openServer(other.id)} />)
        : recentHosts(hosts).filter((host) => host.origin !== location.origin).map((host) =>
            <DropdownMenuItem key={host.origin} label={host.alias} description={host.origin} href={host.origin + "/"} target="_blank"
                onClick={() => { try { markHostOpened(localStorage, host.origin); } catch { /* 최근 열기 기록만 빠지고 이동은 계속한다. */ } }} />);
    if (items.length === 0) return null;
    const label = server ? "데몬 전환" : "호스트 전환";
    const name = server?.name ?? hosts.find((host) => host.origin === location.origin)?.alias ?? location.host;
    return <DropdownMenu placement="below" alignment="start" renderTrigger={(props) =>
        <GroveButton {...props} type="button" appearance={compact ? "icon" : "navigation"} aria-label={`${label}: ${name}`} title={`${label} · 현재 ${name}`}>
            {compact ? <Icon name="server" /> : <>
                <Icon name="server" size={16} />
                <StackItem as="span" size="fill"><GroveText type="inherit" color="inherit" maxLines={1} hasTruncateTooltip={false}>{name}</GroveText></StackItem>
                <Icon name="chevronDown" size={16} />
            </>}
        </GroveButton>}>
        {items}
    </DropdownMenu>;
}

/// 호스트별 페이지를 별도 탭으로 열어 요청·stream·메모리 상태를 섞지 않는다.
/// 공개 웹의 암호화 연결은 같은 origin이라 등록한 데몬 사이를 다시 로드하며 전환한다.
export function Hosts() {
    const [open, setOpen] = useState(false);
    const [server] = useState(pagesServer);
    if (server) return (
        <>
            <GroveButton type="button" appearance="disclosure" width="min(14em, 100%)" onClick={() => setOpen(true)} title={`현재 데몬: ${server.name}`} aria-label={`데몬 선택: ${server.name}`}>
                <Icon name="server" /><GroveText type="supporting" color="secondary" maxLines={1}>데몬 · {server.name}</GroveText>
            </GroveButton>
            {open && createPortal(<DaemonsDialog current={server} onClose={() => setOpen(false)} />, document.body)}
        </>
    );
    return (
        <>
            <GroveButton type="button" appearance="disclosure" width="min(14em, 100%)" onClick={() => setOpen(true)} title={`현재 호스트: ${location.origin}`} aria-label={`호스트 선택: ${location.origin}`}>
                <Icon name="server" /><GroveText type="supporting" color="secondary" maxLines={1}>호스트 · {location.host}</GroveText>
            </GroveButton>
            {open && createPortal(<HostsDialog onClose={() => setOpen(false)} />, document.body)}
        </>
    );
}

/// 설정 카드에는 목록과 추가 입력을 바로 펼친다. 자리가 좁은 로그인 화면만 버튼으로 창을 연다.
export function HostSettings() {
    const [server] = useState(pagesServer);
    return server ? <DaemonsPanel current={server} /> : <HostsPanel />;
}

function HostsDialog({ onClose }: { onClose: () => void }) {
    return (
        <CreationDialog label="호스트 관리" onClose={onClose}>
            <GroveHeading level={2} color="inherit">호스트</GroveHeading>
            <HostsPanel />
            <GroveButton type="button" variant="secondary" onClick={onClose}>닫기</GroveButton>
        </CreationDialog>
    );
}

function HostsPanel() {
    const [hosts, setHosts] = useState(() => loadHosts(localStorage));
    const [editing, setEditing] = useState<string | undefined>();
    const [alias, setAlias] = useState("");
    const [address, setAddress] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [original, setOriginal] = useState({ alias: "", address: "" });
    useEffect(() => {
        const changed = (e: StorageEvent) => {
            if (e.key === HOSTS_KEY || e.key === null) setHosts(loadHosts(localStorage));
        };
        window.addEventListener("storage", changed);
        return () => window.removeEventListener("storage", changed);
    }, []);

    const reset = () => {
        setEditing(undefined);
        setAlias("");
        setAddress("");
        setError(null);
    };
    const edit = (host: Host) => {
        setEditing(host.origin);
        setAlias(host.alias);
        setAddress(host.origin);
        setOriginal({ alias: host.alias, address: host.origin });
        setError(null);
    };
    const change = (operation: () => Host[]) => {
        try {
            setHosts(operation());
            setError(null);
            return true;
        } catch (e) {
            setError(e instanceof Error ? e.message : "호스트 목록을 저장하지 못했습니다.");
            return false;
        }
    };
    const commitEdit = () => {
        if (!editing || (alias === original.alias && address === original.address)) return true;
        if (!change(() => saveHost(localStorage, address, alias, editing))) return false;
        const origin = new URL(address).origin;
        setEditing(origin);
        setOriginal({ alias, address });
        return true;
    };
    return (
        <GroveStack gap={2}>
            <GroveText as="p" display="block" type="supporting" color="inherit">현재 호스트: <Code>{location.origin}</Code></GroveText>
            <GroveList density="compact" edge="flush" hasDividers aria-label="등록한 호스트">
                {recentHosts(hosts).map((host) => (
                    <GroveListItem key={host.origin} data-testid="host-row" label={<>
                        <strong>{host.alias}</strong>
                        <Code>{host.origin}</Code>
                        {host.origin === location.origin && <GroveText type="supporting" color="inherit">현재 호스트</GroveText>}
                        <GroveText type="supporting" color="secondary">
                            {host.lastOpenedAt === null ? "아직 열지 않음" : <>최근 열기: <When at={new Date(host.lastOpenedAt).toISOString()} /></>}
                        </GroveText>
                        {insecureRemote(host.origin) && <GroveText as="p" display="block" type="supporting" color="warning"><SentenceText text="암호화되지 않은 HTTP입니다. 토큰과 대화가 노출될 수 있으니 HTTPS 또는 신뢰하는 VPN을 사용하세요." /></GroveText>}
                        <GroveStack direction="horizontal" align="center" wrap="wrap" gap={2}>
                            <Link type="inherit" href={host.origin + "/"} target="_blank" rel="noopener noreferrer" onClick={(e) => {
                                if (!change(() => markHostOpened(localStorage, host.origin))) e.preventDefault();
                            }}>새 탭에서 열기</Link>
                            <GroveButton type="button" variant="secondary" density="compact" onClick={() => edit(host)}>수정</GroveButton>
                            <GroveButton type="button" variant="secondary" density="compact" onClick={() => {
                                if (change(() => removeHost(localStorage, host.origin)) && editing === host.origin) reset();
                            }}>삭제</GroveButton>
                        </GroveStack>
                    </>} />
                ))}
            </GroveList>
            {hosts.length === 0 && <GroveText as="p" display="block" type="inherit" color="secondary">등록한 호스트가 없습니다.</GroveText>}
            <GroveStack as="form" gap={2} aria-label={editing ? "호스트 수정" : "호스트 추가"} onSubmit={(e) => {
                e.preventDefault();
                if (editing) commitEdit();
                else if (change(() => saveHost(localStorage, address, alias))) reset();
            }}>
                <TextInput label="별명" value={alias} maxLength={80} isRequired onChange={setAlias} onBlur={() => { if (editing) commitEdit(); }} autoComplete="off" />
                <TextInput label="서버 주소" type="url" value={address} isRequired onChange={setAddress} onBlur={() => { if (editing) commitEdit(); }} placeholder="https://grove.example.com" autoComplete="off" hasSpellCheck={false} />
                <GroveText as="p" display="block" type="supporting" color="secondary"><SentenceText text="서버 주소만 입력하고 비밀번호·토큰·페어링 링크는 넣지 마세요." /></GroveText>
                <GroveStack direction="horizontal" align="center" wrap="wrap" gap={2}>
                    {!editing && <GroveButton type="submit">호스트 추가</GroveButton>}
                    {editing && <GroveButton type="button" variant="secondary" onClick={() => { if (commitEdit()) reset(); }}>수정 마치기</GroveButton>}
                </GroveStack>
            </GroveStack>
            {error && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{error}</GroveText>}
        </GroveStack>
    );
}

function DaemonsDialog({ current, onClose }: { current: SavedServer; onClose: () => void }) {
    return (
        <CreationDialog label="데몬 관리" onClose={onClose}>
            <GroveHeading level={2} color="inherit">데몬</GroveHeading>
            <DaemonsPanel current={current} onAdd={onClose} />
            <GroveButton type="button" variant="secondary" onClick={onClose}>닫기</GroveButton>
        </CreationDialog>
    );
}

function DaemonsPanel({ current, onAdd }: { current: SavedServer; onAdd?: () => void }) {
    const [servers, setServers] = useState(() => registeredServers(current));
    const [editing, setEditing] = useState<string | null>(null);
    const [name, setName] = useState("");
    const [link, setLink] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const editingServer = servers.find((s) => s.id === editing);
    const commitName = () => {
        if (!editingServer || name.trim() === editingServer.name) return true;
        try { setServers(renameServer(editingServer.id, name)); setError(null); return true; }
        catch (e) { setError(e instanceof Error ? e.message : "이름을 저장하지 못했어요."); return false; }
    };
    const remove = async (server: SavedServer) => {
        if (!confirm(`${server.name}을(를) 이 브라우저에서 지울까요? 이 데몬의 로그인과 기기 사본(초안·배치)이 지워져요.`)) return;
        setBusy(true);
        try {
            setServers(await forgetServer(server));
            if (editing === server.id) setEditing(null);
            setError(null);
        } catch (e) { setError(e instanceof Error ? e.message : "데몬을 지우지 못했어요."); }
        finally { setBusy(false); }
    };
    return (
        <GroveStack gap={2} aria-busy={busy}>
            <GroveList density="compact" edge="flush" hasDividers aria-label="등록한 데몬">
                {servers.map((server) => {
                    const here = server.id === current.id;
                    return <GroveListItem key={server.id} data-testid="daemon-row"
                        label={<><strong>{server.name}</strong>{here && <GroveText type="supporting" color="secondary"> · 현재 데몬</GroveText>}</>}
                        endContent={<GroveStack direction="horizontal" align="center" gap={2}>
                            {!here && <GroveButton type="button" density="compact" disabled={busy} onClick={() => openServer(server.id)} aria-label={`${server.name} 열기`}>열기</GroveButton>}
                            <GroveButton type="button" variant="secondary" density="compact" onClick={() => { setEditing(server.id); setName(server.name); setError(null); }} aria-label={`${server.name} 이름 수정`}>수정</GroveButton>
                            {!here && <GroveButton type="button" variant="secondary" density="compact" disabled={busy} onClick={() => void remove(server)} aria-label={`${server.name} 삭제`}>삭제</GroveButton>}
                        </GroveStack>} />;
                })}
            </GroveList>
            {editingServer ? <GroveStack as="form" gap={2} aria-label="데몬 이름 수정" onSubmit={(e) => { e.preventDefault(); if (commitName()) setEditing(null); }}>
                <TextInput label="이름" value={name} maxLength={80} isRequired onChange={setName} onBlur={commitName} autoComplete="off" />
                <GroveStack direction="horizontal"><GroveButton type="submit" variant="secondary">수정 마치기</GroveButton></GroveStack>
            </GroveStack> : <GroveStack as="form" gap={2} aria-label="데몬 추가" onSubmit={(e) => {
                e.preventDefault();
                try {
                    const parsed = parseConnectionLink(link.trim());
                    if (savedServerFor(parsed.connection)) throw new Error("이미 등록한 데몬이에요.");
                    // 공개키 확인 화면을 거쳐 등록한다. 페어링 코드가 있으면 새 데몬에서 이어서 등록한다.
                    onAdd?.();
                    location.hash = new URL(link.trim()).hash;
                } catch (cause) { setError(cause instanceof Error ? cause.message : "연결 링크를 확인하세요."); }
            }}>
                <TextInput label="연결 링크" value={link} isRequired onChange={(value) => { setLink(value); setError(null); }} autoComplete="off" hasSpellCheck={false} />
                <GroveStack direction="horizontal"><GroveButton type="submit">데몬 추가</GroveButton></GroveStack>
            </GroveStack>}
            {error && <GroveText as="p" display="block" type="inherit" color="error" role="alert">{error}</GroveText>}
        </GroveStack>
    );
}
