import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import { ApiError, api, authGeneration, onAuthChange, rawGet } from "../../api/client";
import { prepareTerminalSocket, type TerminalSocket } from "../../api/transport";
import { terminalAction } from "../pwa/terminalAction";
import { NO_MODIFIERS, TerminalInput, type Modifiers } from "./input";
import { EchoPredictor, PredictionLayer } from "./prediction";

type TerminalRow = { id: string; name: string; status: "running" | "exited" | "lost"; exit_code: number | null; reason: string | null; revision: number };

export type LiveState = {
    conn: "connecting" | "open" | "closed" | "readonly" | "missing" | "error";
    err: string | null;
    modifiers: Modifiers;
    inputBlocked: string | null;
};
export const INITIAL_STATE: LiveState = { conn: "connecting", err: null, modifiers: NO_MODIFIERS, inputBlocked: null };

/// 화면에서 뗀 터미널을 연결한 채로 두는 시간. 그 안에 돌아오면 다시 연결하거나 화면을 다시 받지 않는다.
const IDLE_MS = 10 * 60_000;
/// 화면 없이 유지하는 터미널 수. 넘으면 가장 먼저 뗀 것부터 닫는다.
const MAX_IDLE = 4;

const kept = new Map<string, LiveTerminal>();

/// 실행 중이면 일회용 티켓으로 WebSocket에 붙고, 끝났으면 저장된 화면을 읽기 전용으로 보여 준다.
/// 탭을 오가는 동안 xterm 화면과 연결을 유지해, 돌아왔을 때 빈 화면에서 다시 연결하지 않는다.
export class LiveTerminal {
    readonly term = new XTerm({ convertEol: false, cursorBlink: true, fontSize: 13, scrollback: 5000, disableStdin: true });
    readonly keyboard: TerminalInput;
    readonly generation = authGeneration();
    state = INITIAL_STATE;
    private readonly fit = new FitAddon();
    /// 왕복이 느린 연결에서 친 글자를 에코보다 먼저 겹쳐 보인다.
    private readonly prediction = new PredictionLayer(this.term);
    private readonly echo = new EchoPredictor(this.term, () => this.prediction.draw(this.echo.view()));
    private readonly controller = new AbortController();
    private listener: ((state: LiveState) => void) | null = null;
    private host: HTMLElement | null = null;
    private observer: ResizeObserver | null = null;
    private sock: TerminalSocket | null = null;
    private opened = false;
    private started = false;
    private disposed = false;
    private attempt = 0;
    private reconnect: ReturnType<typeof setTimeout> | null = null;
    private idle: ReturnType<typeof setTimeout> | null = null;
    private idleSince = 0;
    private serverBlocked: string | null = null;
    /// 전체 화면(snapshot)을 다시 쓰는 중이면 그 쓰기를 가리킨다.
    private replay: object | null = null;

    constructor(readonly projectId: string, readonly terminalId: string) {
        this.term.loadAddon(this.fit);
        this.keyboard = new TerminalInput((data) => this.send(data), (modifiers) => this.set({ modifiers }));
        this.term.onResize(() => this.echo.reset());
        // 스크롤하면 예측한 줄이 화면에서 벗어난다.
        this.term.onRender(() => this.prediction.draw(this.echo.view()));
        // snapshot에는 예전 프로그램이 보낸 단말 질의(커서 위치·색·단말 종류)가 그대로 들어 있다.
        // 다시 그리는 동안 xterm이 만든 응답을 PTY로 보내면 지금 실행 중인 셸에 입력된다.
        this.term.onData((data) => { if (!this.replay) terminalAction(() => this.keyboard.data(data), this.block); });
    }

    get attached(): boolean { return this.host !== null; }
    /// 화면에서 떼어도 이어 쓸 수 있다: 실행 중인 PTY에 붙었던 화면이 있다.
    /// 아직 붙는 중이면 떼는 즉시 준비를 취소한다. 닫은 탭이 늦게 도착한 티켓으로 연결되지 않아야 한다.
    get keepable(): boolean { return this.state.conn === "open" || this.state.conn === "closed"; }

    subscribe(listener: (state: LiveState) => void): () => void {
        this.listener = listener;
        return () => { if (this.listener === listener) this.listener = null; };
    }

    readonly block = (reason: string) => {
        this.keyboard.reset();
        this.echo.reset();
        this.set({ inputBlocked: reason });
    };

    /// 서버 작업 차단 사유가 바뀌면 이 터미널에서 따로 확인한 차단도 다시 판단한다.
    setServerBlocked(reason: string | null) {
        this.serverBlocked = reason;
        if (reason) { this.keyboard.reset(); this.echo.reset(); }
        this.set({ inputBlocked: null });
        this.syncStdin();
    }

    attach(host: HTMLElement) {
        if (this.idle !== null) clearTimeout(this.idle);
        this.idle = null;
        this.host = host;
        if (this.opened) host.appendChild(this.term.element!);
        else this.term.open(host);
        this.opened = true;
        this.resize();
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(host);
        this.syncStdin();
        if (!this.started) {
            this.started = true;
            this.connect().catch(this.failed);
        } else if (this.state.conn === "closed" && !this.sock) {
            // 떼어 둔 동안 끊긴 연결은 돌아왔을 때 바로 다시 붙인다. 그동안에도 마지막 화면은 보인다.
            if (this.reconnect !== null) clearTimeout(this.reconnect);
            this.reconnect = null;
            this.attempt = 0;
            this.connect().catch(this.failed);
        } else {
            this.term.refresh(0, this.term.rows - 1);
        }
    }

    detach() {
        this.observer?.disconnect();
        this.observer = null;
        this.term.element?.remove();
        this.host = null;
        this.keyboard.reset();
        this.echo.reset();
        this.syncStdin();
        if (!this.keepable || kept.get(this.terminalId) !== this || this.generation !== authGeneration()) { this.dispose(); return; }
        // 화면이 없는 동안에는 끊겨도 다시 붙지 않는다.
        if (this.reconnect !== null) clearTimeout(this.reconnect);
        this.reconnect = null;
        this.idleSince = Date.now();
        this.idle = setTimeout(() => this.dispose(), IDLE_MS);
        const waiting = [...kept.values()].filter((item) => !item.attached).sort((a, b) => a.idleSince - b.idleSince);
        for (const item of waiting.slice(0, Math.max(0, waiting.length - MAX_IDLE))) item.dispose();
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.controller.abort();
        if (this.reconnect !== null) clearTimeout(this.reconnect);
        if (this.idle !== null) clearTimeout(this.idle);
        this.observer?.disconnect();
        this.echo.reset();
        this.listener = null;
        this.host = null;
        this.sock?.close();
        this.sock = null;
        if (kept.get(this.terminalId) === this) kept.delete(this.terminalId);
        this.term.dispose();
    }

    private set(patch: Partial<LiveState>) {
        const next = { ...this.state, ...patch };
        if (next.modifiers.ctrl === this.state.modifiers.ctrl && next.modifiers.alt === this.state.modifiers.alt) next.modifiers = this.state.modifiers;
        if ((Object.keys(next) as (keyof LiveState)[]).every((key) => next[key] === this.state[key])) return;
        this.state = next;
        this.syncStdin();
        this.listener?.(next);
    }

    /// 화면에 붙어 있고 연결·서버 작업이 모두 가능할 때만 입력과 단말 응답을 보낸다.
    private syncStdin() {
        this.term.options.disableStdin = !this.host || this.state.conn !== "open" || !!this.serverBlocked || !!this.state.inputBlocked;
    }

    private send(data: string) {
        const s = this.sock;
        if (s?.readyState === WebSocket.OPEN) {
            terminalAction(() => {
                s.send(JSON.stringify({ type: "input", data }));
                this.echo.sent(data);
            }, this.block);
        }
    }

    private resize() {
        if (!this.host) return;
        this.fit.fit();
        const s = this.sock;
        if (s?.readyState === WebSocket.OPEN) {
            terminalAction(() => s.send(JSON.stringify({ type: "resize", cols: this.term.cols, rows: this.term.rows })), this.block);
        }
    }

    private readonly failed = (e: unknown) => {
        if (this.disposed) return;
        this.keyboard.reset();
        this.set({ err: e instanceof ApiError ? e.message : "연결 실패", conn: "error" });
    };

    private missing() {
        this.set({ err: "터미널이 없습니다(삭제됨)", conn: "missing" });
    }

    private async showSaved() {
        const buf = await rawGet(`/terminals/${this.terminalId}/screen`, { signal: this.controller.signal });
        if (this.disposed) return;
        this.set({ conn: "readonly" });
        this.term.reset();
        this.term.write(new Uint8Array(buf));
    }

    private async connect(): Promise<void> {
        if (this.disposed) return;
        this.set({ conn: "connecting", err: null });
        // 실행 중인 터미널은 티켓 발급이 곧 상태 확인이다. 목록을 먼저 읽지 않고 바로 티켓을 요청하고,
        // 실행 중이 아니라는 응답을 받았을 때만 목록으로 저장 화면·삭제 여부를 구분한다.
        // 릴레이 경유 연결은 왕복이 느리므로 티켓과 암호화 연결 준비를 함께 진행한다.
        const pending = prepareTerminalSocket();
        let url: string;
        try {
            url = (await api.post<{ url: string }>(`/terminals/${this.terminalId}/ticket`, {}, { signal: this.controller.signal })).url;
        } catch (e) {
            pending.cancel();
            if (this.disposed) return;
            if (e instanceof ApiError && e.status === 404) return this.missing();
            if (!(e instanceof ApiError && e.code === "not_running")) throw e;
            const list = await api.get<{ terminals: TerminalRow[] }>(`/projects/${this.projectId}/terminals`, { signal: this.controller.signal });
            if (this.disposed) return;
            const r = list.terminals.find((t) => t.id === this.terminalId) ?? null;
            if (!r) return this.missing();
            if (r.status !== "running") { await this.showSaved(); return; }
            // 목록에서는 실행 중인데 티켓이 거부됐으면 상태가 바뀌는 중이다. 기존처럼 다시 확인한다.
            return this.connect();
        }
        if (this.disposed) { pending.cancel(); return; }
        const ws = pending.open(url);
        ws.binaryType = "arraybuffer";
        this.sock = ws;
        let first = true;
        ws.onopen = () => {
            if (this.disposed || this.sock !== ws) { ws.close(); return; }
            this.attempt = 0;
            terminalAction(() => {}, this.block);
            this.set({ conn: "open" });
            terminalAction(() => ws.send(JSON.stringify({ type: "resize", cols: this.term.cols, rows: this.term.rows })), this.block);
        };
        ws.onmessage = (ev) => {
            if (this.disposed || this.sock !== ws) return;
            if (typeof ev.data === "string") {
                const m = JSON.parse(ev.data) as { type: string; code?: number };
                if (m.type === "reset") first = true;
                if (m.type === "exit") {
                    this.sock = null;
                    ws.close();
                    // 화면 없이 끝난 터미널은 다음에 열 때 저장 화면을 읽는다.
                    if (this.host) void this.connect().catch(this.failed);
                    else this.dispose();
                }
                return;
            }
            const bytes = new Uint8Array(ev.data as ArrayBuffer);
            // 첫 binary(또는 reset 뒤)는 전체 snapshot이다: 화면을 비우고 다시 그린다.
            if (first) {
                first = false;
                const replay = {};
                this.replay = replay;
                this.echo.reset();
                this.term.reset();
                this.term.write(bytes, () => { if (this.replay === replay) this.replay = null; });
            } else {
                this.term.write(bytes, () => { if (!this.disposed) this.echo.parsed(); });
            }
        };
        ws.onclose = () => {
            if (this.sock !== ws || this.disposed) return;
            this.sock = null;
            this.keyboard.reset();
            this.echo.reset();
            this.set({ conn: "closed" });
            if (!this.host) return;
            // 끊기면 잠시 뒤 다시 붙는다(서버가 끝났으면 저장 화면으로 바뀐다).
            this.attempt += 1;
            this.reconnect = setTimeout(() => {
                this.reconnect = null;
                void this.connect().catch(this.failed);
            }, Math.min(8000, 500 * 2 ** this.attempt));
        };
    }
}

function reusable(projectId: string, terminalId: string): LiveTerminal | null {
    const current = kept.get(terminalId);
    // 떼어 둔 동안 끝났거나 실패한 터미널은 이어 쓰지 않고 처음부터 다시 확인한다.
    return current && !current.attached && current.keepable && current.projectId === projectId && current.generation === authGeneration() ? current : null;
}

/// 떼어 둔 터미널의 현재 상태. 돌아온 첫 화면부터 연결 중으로 보이지 않게 한다.
export function keptState(projectId: string, terminalId: string): LiveState {
    return reusable(projectId, terminalId)?.state ?? INITIAL_STATE;
}

/// 같은 터미널을 떼어 둔 것이 있으면 이어 쓴다. 다른 영역에서 이미 보고 있으면 그 화면과 따로 연결한다.
export function acquireTerminal(projectId: string, terminalId: string): LiveTerminal {
    const current = reusable(projectId, terminalId);
    if (current) return current;
    const stale = kept.get(terminalId);
    if (stale && !stale.attached) stale.dispose();
    const live = new LiveTerminal(projectId, terminalId);
    if (!kept.has(terminalId)) kept.set(terminalId, live);
    return live;
}

// 로그아웃·계정 전환 뒤에는 이전 인증으로 연 터미널을 남기지 않는다.
onAuthChange(() => {
    for (const live of [...kept.values()]) if (!live.attached && live.generation !== authGeneration()) live.dispose();
});
