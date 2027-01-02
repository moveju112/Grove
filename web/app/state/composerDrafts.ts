// 아직 보내지 않은 글과 올려 둔 첨부의 기기 사본. 새로고침·앱 종료 뒤에도 같은 탭에서 이어 쓰게 한다.
// 로그아웃하면 serverStorage의 다른 사본과 함께 지운다.
import { parseAttachments, type Attachment, type MissingUpload, type PendingSend } from "./sendRecovery";

export type Draft = { text: string; attachments: Attachment[]; missing?: MissingUpload[] };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
type Entry = { attachment?: Attachment; file?: File; missing?: MissingUpload };

const PREFIX = "grove.composing.";
const DAY = 24 * 60 * 60 * 1000;
const KEEP = 30 * DAY;
/// 서버는 보내지 않은 첨부를 24시간 뒤 지운다. 그 전에 다시 고르라고 알린다.
const ATTACHMENT_KEEP = DAY - 60 * 60 * 1000;
const keyOf = (resource: string, copy: string) => `${PREFIX}${resource}#${copy}`;

function missingFiles(value: unknown): MissingUpload[] {
    if (!Array.isArray(value)) return [];
    return value.filter((m): m is MissingUpload => m && typeof m.name === "string" && Number.isSafeInteger(m.index) && m.index >= 0
        && Number.isFinite(m.size) && m.size >= 0).slice(0, 8);
}

/// 첨부 목록을 저장할 모양으로 나눈다. 아직 올리지 못한 파일은 이름과 크기만 남긴다.
export function splitEntries(entries: readonly Entry[]): Pick<Draft, "attachments" | "missing"> {
    const attachments = entries.flatMap((entry) => entry.attachment ? [entry.attachment] : []);
    const missing = entries.flatMap((entry, index) => {
        const source = entry.attachment ? undefined : entry.file ?? entry.missing;
        return source ? [{ index, name: source.name, size: source.size }] : [];
    });
    return { attachments, ...(missing.length ? { missing } : {}) };
}

export function composerDrafts(store: Store, now: () => number = Date.now) {
    const keys = (match: (key: string) => boolean) => {
        const found: string[] = [];
        for (let i = 0; i < store.length; i++) {
            const key = store.key(i);
            if (key?.startsWith(PREFIX) && match(key)) found.push(key);
        }
        return found;
    };
    const read = (key: string): (Draft & { at: number }) | null => {
        try {
            const saved = JSON.parse(store.getItem(key) ?? "null") as (Draft & { at: number }) | null;
            if (!saved || typeof saved.text !== "string" || !Number.isFinite(saved.at) || now() - saved.at > KEEP) return null;
            return { text: saved.text, attachments: parseAttachments(saved.attachments), missing: missingFiles(saved.missing), at: saved.at };
        } catch { return null; }
    };
    return {
        load(resource: string, copy: string): Draft | null {
            const saved = read(keyOf(resource, copy));
            if (!saved) return null;
            const { at, ...draft } = saved;
            if (now() - at <= ATTACHMENT_KEEP || !draft.attachments.length) return draft;
            const entries: Entry[] = draft.attachments.map((a) => ({ missing: { index: 0, name: a.name, size: a.size } }));
            for (const file of draft.missing ?? []) entries.splice(file.index, 0, { missing: file });
            return { text: draft.text, ...splitEntries(entries) };
        },
        /// 비었으면 사본을 지운다.
        save(resource: string, copy: string, draft: Draft) {
            const key = keyOf(resource, copy);
            if (!draft.text.trim() && !draft.attachments.length && !draft.missing?.length) store.removeItem(key);
            else store.setItem(key, JSON.stringify({ ...draft, at: now() }));
        },
        has: (copy: string) => keys((key) => key.endsWith(`#${copy}`)).some((key) => read(key) !== null),
        drop(copies: ReadonlySet<string>) {
            for (const key of keys((k) => copies.has(k.slice(k.lastIndexOf("#") + 1)))) store.removeItem(key);
        },
        sweep() { for (const key of keys((k) => read(k) === null)) store.removeItem(key); },
    };
}
export type ComposerDrafts = ReturnType<typeof composerDrafts>;

/// 올리는 도중 끊긴 전송이 있으면 그 원문을 먼저 두고, 그 뒤에 쓰던 글을 잇는다. 나머지는 마지막에 쓰던 내용이 우선한다.
export function initialDraft(pending: PendingSend | null, draft: Draft | null): Draft {
    const sent: Draft = { text: pending?.raw ?? "", attachments: pending?.attachments ?? [], missing: pending?.missing };
    if (!draft) return sent;
    if (!pending?.missing || draft.text.startsWith(pending.raw)) return draft;
    return { ...sent, text: [sent.text, draft.text].filter(Boolean).join("\n") };
}
