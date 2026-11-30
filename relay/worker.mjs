// 릴레이는 암호문만 전달한다. 여러 데몬이 한 Worker를 같이 쓰며 방 ID는 각 데몬 공개키(Ed25519)의 SHA-256이다.
// 데몬 연결은 그 공개키의 서명으로만 열린다. 방을 만들거나 등록하는 비밀은 없다.
// 이전 단일 방 배포의 ROOM·DAEMON_TOKEN secret이 남아 있으면 그 방 하나에서만 기존 Bearer 인증도 받는다.
// 브라우저 Origin은 운영 Pages 하나만 허용한다. 스테이징·로컬 스택은 PAGES_ORIGIN 변수로 자기 화면 주소 하나를 지정한다.
const PAGES = "https://grove.choondoggy.com";
const ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/;
const pagesOrigin = (env) => ORIGIN.test(env.PAGES_ORIGIN ?? "") ? env.PAGES_ORIGIN : PAGES;
const HEX = /^[0-9a-f]{64}$/;
const CLIENT_PATH = /^\/api\/e2ee\/([0-9a-f]{64})$/;
const DAEMON_PATH = /^\/relay\/([0-9a-f]{64})\/(control|data\/[0-9a-f-]+)$/;
// 데몬 서명: "<공개키 hex>.<unix 초>.<nonce 32 hex>.<서명 hex>". 서명 대상은 경로·시각·nonce를 묶은 아래 문자열이다.
// E2EE handshake 서명(grove-e2ee-*)과 접두어가 달라 서로 재사용할 수 없다.
const SIGNED = /^([0-9a-f]{64})\.(\d{1,12})\.([0-9a-f]{32})\.([0-9a-f]{128})$/;
const SIGNATURE_LABEL = "grove-relay-v1";
// 데몬 PC 시계 오차를 허용하는 범위. 제어 연결 nonce는 이 범위의 두 배 동안 기억한다.
const SKEW_SECONDS = 300;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_FRAME = 32 * 1024 * 1024;
// 서버의 20초 heartbeat 세 번을 놓쳐도 여유를 둔다. 로그인·페어링 수명과는 무관하다.
const CONTROL_LEASE_MS = 70_000;
// 새 제어 연결에 자리를 넘긴 연결에 보내는 close code. 서버는 이 code로 교체를 구분한다.
const REPLACED = 4000;
const fail = (status) => new Response(null, { status });
const close = (ws, code = 1008, reason = "relay disconnected") => { if (ws.readyState !== 3) ws.close(code, reason); };

const bytes = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const signedMessage = (path, time, nonce) => `${SIGNATURE_LABEL}\n${path}\n${time}\n${nonce}`;

// 서명이 있으면 서명만 본다. 잘못된 서명은 Bearer로 넘어가지 않는다.
async function authorized(request, env, room, path) {
    const signed = request.headers.get("Grove-Relay-Auth");
    if (signed !== null) {
        const parts = SIGNED.exec(signed);
        if (!parts) return false;
        const [, key, time, nonce, signature] = parts;
        if (Math.abs(Date.now() / 1000 - Number(time)) > SKEW_SECONDS) return false;
        if (hex(await crypto.subtle.digest("SHA-256", bytes(key))) !== room) return false;
        try {
            const publicKey = await crypto.subtle.importKey("raw", bytes(key), { name: "Ed25519" }, false, ["verify"]);
            return await crypto.subtle.verify("Ed25519", publicKey, bytes(signature),
                new TextEncoder().encode(signedMessage(path, time, nonce)));
        } catch { return false; }
    }
    return room === env.ROOM && legacyAuthorized(request, env);
}

async function legacyAuthorized(request, env) {
    const value = request.headers.get("Authorization") ?? "";
    if (!HEX.test(env.DAEMON_TOKEN ?? "") || !/^Bearer [0-9a-f]{64}$/.test(value)) return false;
    const digest = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
    const [a, b] = await Promise.all([digest(value), digest(`Bearer ${env.DAEMON_TOKEN}`)]);
    let different = 0;
    for (let i = 0; i < a.length; i++) different |= a[i] ^ b[i];
    return different === 0;
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (request.method !== "GET" || url.search) return fail(404);
        const client = CLIENT_PATH.exec(url.pathname);
        const daemon = DAEMON_PATH.exec(url.pathname);
        if (!client && !daemon) return fail(404);
        // Durable Object 호출 전에 거절한다. 무료 플랜 요청 한도는 계정 전체가 같이 쓴다.
        if (env.ADMISSION) {
            const { success } = await env.ADMISSION.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
            if (!success) return fail(429);
        }
        const room = (client ?? daemon)[1];
        if (client) {
            if (request.headers.get("Origin") !== pagesOrigin(env)) return fail(403);
        } else if (!await authorized(request, env, room, url.pathname)) return fail(403);
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return fail(426);
        return env.RELAY.getByName(room).fetch(request);
    },
};

export class GroveRelay {
    constructor(ctx) {
        this.ctx = ctx;
        ctx.blockConcurrencyWhile(async () => {
            this.expireControls();
            await this.scheduleAlarm();
        });
    }
    sockets(tag) {
        // close 완료를 기다리지 않는다. 네트워크가 끊겨도 OPEN으로 남는 소켓은 재접속을 막으면 안 된다.
        return this.ctx.getWebSockets(tag).filter((ws) => ws.readyState === 1 && !ws.deserializeAttachment().retired);
    }
    expireControls() {
        const now = Date.now();
        for (const ws of this.sockets("control")) {
            const state = ws.deserializeAttachment();
            if (state.leaseUntil === undefined) {
                // 배포 이전 연결에는 한 번만 유예한다. 이후 재기동·hibernation은 만료 시각을 연장하지 않는다.
                ws.serializeAttachment({ ...state, leaseUntil: now + CONTROL_LEASE_MS });
            } else if (state.leaseUntil <= now) this.disconnect(ws);
        }
    }
    async scheduleAlarm() {
        let deadline = Infinity;
        for (const ws of this.sockets("control")) deadline = Math.min(deadline, ws.deserializeAttachment().leaseUntil);
        for (const ws of this.sockets("client")) {
            const state = ws.deserializeAttachment();
            if (state.pending) deadline = Math.min(deadline, state.deadline);
        }
        const scheduled = await this.ctx.storage.getAlarm();
        if (deadline !== Infinity) {
            if (scheduled !== deadline) await this.ctx.storage.setAlarm(deadline);
        } else if (scheduled !== null) await this.ctx.storage.deleteAlarm();
    }
    fetch(request) {
        // 만료 확인부터 새 연결 등록까지 직렬화해 동시 재접속이 제어 연결을 두 개 만들지 않게 한다.
        return this.ctx.blockConcurrencyWhile(async () => {
            const response = await this.admit(request);
            await this.scheduleAlarm();
            return response;
        });
    }
    async admit(request) {
        this.expireControls();
        const path = new URL(request.url).pathname;
        const role = path.includes("/api/e2ee/") ? "client" : path.endsWith("/control") ? "control" : "data";
        let id = role === "data" ? path.split("/").at(-1) : crypto.randomUUID();
        if (role === "data" && (!ID.test(id) || this.sockets(`data:${id}`).length || !this.sockets(`client:${id}`).length)) return fail(409);
        // 제어 연결은 데몬 서명으로만 열린다. 끊김을 감지하지 못해 OPEN으로 남은 이전 연결이
        // lease 만료까지 재접속을 막지 않도록, 새 연결이 이전 세대를 즉시 대체한다.
        // 그래서 같은 서명을 다시 보내 진짜 데몬을 밀어내지 못하게 제어 연결 nonce는 한 번만 받는다.
        if (role === "control") {
            if (!await this.acceptNonce(request.headers.get("Grove-Relay-Auth"))) return fail(403);
            for (const old of this.sockets("control")) this.disconnect(old, REPLACED, "control replaced");
        }
        if (role === "client") {
            if (!this.sockets("control").length) return fail(503);
            if (this.sockets("client").length >= 64) return fail(429);
            const now = Math.floor(Date.now() / 60000);
            const rate = await this.ctx.storage.get("admission") ?? { minute: now, count: 0 };
            if (rate.minute !== now) { rate.minute = now; rate.count = 0; }
            if (rate.count >= 600) return fail(429);
            rate.count++;
            await this.ctx.storage.put("admission", rate);
            this.expireControls();
            if (!this.sockets("control").length || this.sockets("client").length >= 64) return fail(503);
        }
        const [client, server] = Object.values(new WebSocketPair());
        const generation = role === "control" ? id : role === "client"
            ? this.sockets("control")[0].deserializeAttachment().id
            : this.sockets(`client:${id}`)[0].deserializeAttachment().generation;
        this.ctx.acceptWebSocket(server, [role, `${role}:${id}`, `generation:${generation}`]);
        server.serializeAttachment({ role, id, generation, pending: role === "client", deadline: Date.now() + 10000,
            ...(role === "control" ? { leaseUntil: Date.now() + CONTROL_LEASE_MS } : {}) });
        if (role === "client") {
            const control = this.sockets("control")[0];
            try { control.send(JSON.stringify({ type: "open", id })); }
            catch { this.disconnect(control); return fail(503); }
        }
        if (role === "data") {
            const peer = this.sockets(`client:${id}`)[0];
            const state = peer.deserializeAttachment();
            if (state.hello) server.send(state.hello);
            peer.serializeAttachment({ ...state, pending: false, hello: undefined });
        }
        return new Response(null, { status: 101, webSocket: client });
    }
    async acceptNonce(signed) {
        if (signed === null) return true; // 이전 단일 방의 Bearer 인증. 토큰 자체가 재사용 가능한 비밀이다.
        const [, , time, nonce] = SIGNED.exec(signed);
        const now = Date.now() / 1000;
        const seen = Object.fromEntries(Object.entries(await this.ctx.storage.get("controlNonces") ?? {})
            .filter(([, at]) => at > now - 2 * SKEW_SECONDS));
        if (Object.hasOwn(seen, nonce)) return false;
        seen[nonce] = Number(time);
        await this.ctx.storage.put("controlNonces", seen);
        return true;
    }
    webSocketMessage(ws, message) {
        const state = ws.deserializeAttachment();
        if (state.retired) { close(ws); return; }
        if (state.role === "control") {
            return this.ctx.blockConcurrencyWhile(async () => {
                this.expireControls();
                const current = ws.deserializeAttachment();
                if (!current.retired && message === "ping") {
                    ws.serializeAttachment({ ...current, leaseUntil: Date.now() + CONTROL_LEASE_MS });
                    try { ws.send("pong"); } catch { this.disconnect(ws); }
                } else this.disconnect(ws);
                await this.scheduleAlarm();
            });
        }
        const size = typeof message === "string" ? new TextEncoder().encode(message).length : message.byteLength;
        if (size > MAX_FRAME) { this.disconnect(ws); return; }
        const peer = this.sockets(`${state.role === "client" ? "data" : "client"}:${state.id}`)
            .find((peer) => peer.deserializeAttachment().generation === state.generation);
        if (peer) {
            try { peer.send(message); } catch { this.disconnect(ws); }
        } else if (state.role === "client" && state.pending && !state.hello && typeof message === "string" && size <= 256) {
            // 초기 공개키 handshake 한 개만 연결 대기 중 보관한다. API 본문·자격증명은 받지 않는다.
            ws.serializeAttachment({ ...state, hello: message });
        } else this.disconnect(ws);
    }
    disconnect(ws, code, reason) {
        const state = ws.deserializeAttachment();
        if (state.retired) { close(ws); return; }
        const peers = state.role === "control" ? this.ctx.getWebSockets(`generation:${state.id}`) :
            this.ctx.getWebSockets(`${state.role === "client" ? "data" : "client"}:${state.id}`);
        ws.serializeAttachment({ ...state, retired: true });
        for (const peer of peers) {
            const attachment = peer.deserializeAttachment();
            // 제어 연결은 자기 세대 tag에도 속한다. 자신은 아래에서 지정한 code로 닫는다.
            // hibernation 뒤에는 객체 동일성이 보장되지 않아 attachment로 구분한다.
            if (attachment.role === state.role && attachment.id === state.id) continue;
            if (attachment.generation !== state.generation) continue;
            peer.serializeAttachment({ ...attachment, retired: true });
            close(peer);
        }
        close(ws, code, reason);
    }
    webSocketClose(ws) {
        return this.ctx.blockConcurrencyWhile(async () => {
            this.disconnect(ws);
            await this.scheduleAlarm();
        });
    }
    webSocketError(ws) { return this.webSocketClose(ws); }
    alarm() {
        return this.ctx.blockConcurrencyWhile(async () => {
            this.expireControls();
            for (const ws of this.sockets("client")) {
                const state = ws.deserializeAttachment();
                if (state.pending && state.deadline <= Date.now()) this.disconnect(ws);
            }
            await this.scheduleAlarm();
        });
    }
}
