// 열린 탭의 입력을 메모리에 두고, 글과 첨부는 기기 사본(composerDrafts)에도 남긴다.
import { splitEntries, type ComposerDrafts, type Draft } from "./composerDrafts";

const SAVE_DELAY_MS = 300;
type Update<T> = T | ((value: T) => T);

class Cell<T> {
    private listeners = new Set<() => void>();
    constructor(private value: T, readonly active: () => boolean, private readonly changed?: () => void) {}
    read = () => this.value;
    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    set = (update: Update<T>) => {
        if (!this.active()) return;
        const next = typeof update === "function" ? (update as (value: T) => T)(this.value) : update;
        if (Object.is(next, this.value)) return;
        this.value = next;
        this.changed?.();
        for (const listener of this.listeners) listener();
    };
}

const mounted = new Set<ComposerMemory>();

/// 화면이 쓰는 동안 등록한다. 반환한 함수로 해제한다.
export function trackComposerMemory(memory: ComposerMemory) {
    mounted.add(memory);
    return () => { mounted.delete(memory); };
}

/// 지금까지의 입력을 기기에 남긴다. 다 올리지 못한 첨부처럼 다시 로드하면 사라지는 내용이 있으면 true.
/// 가려져 화면에 없는 탭도 포함한다.
export const losesInputOnReload = () => [...mounted].filter((memory) => !memory.flush() || memory.uploading()).length > 0;

export class ComposerMemory {
    private cells = new Map<string, { copyId: string; cell: Cell<unknown>; location: { key: string } }>();
    private copies: ReadonlySet<string> = new Set();
    private dirty = new Map<string, [resource: string, copyId: string]>();
    private timer: ReturnType<typeof setTimeout> | undefined;

    /// drafts는 로그인한 동안에만 저장소를 돌려준다. 없으면 메모리에만 둔다.
    constructor(private readonly drafts: () => ComposerDrafts | null = () => null) {}

    cell<T>(resource: string, copyId: string, field: string, initial: () => T): Cell<T> {
        const key = JSON.stringify([resource, copyId, field]);
        const existing = this.cells.get(key);
        if (existing) return existing.cell as Cell<T>;
        const location = { key };
        const saved = field === "text" || field === "attachments";
        const cell: Cell<T> = new Cell(initial(), () => this.cells.get(location.key)?.cell === cell, saved ? () => {
            const [owner, copy] = JSON.parse(location.key) as [string, string];
            this.touch(owner, copy);
        } : undefined);
        this.cells.set(key, { copyId, cell: cell as Cell<unknown>, location });
        return cell;
    }

    /// 지난 화면에서 이 입력창에 쓰던 내용.
    draft(resource: string, copyId: string): Draft | null {
        try { return this.drafts()?.load(resource, copyId) ?? null; }
        catch { return null; }
    }

    sweep() {
        try { this.drafts()?.sweep(); } catch { /* 다음에 다시 정리한다. */ }
    }

    private read(resource: string, copyId: string): Draft {
        const value = (field: string) => this.cells.get(JSON.stringify([resource, copyId, field]))?.cell.read();
        const text = value("text");
        const files = value("attachments");
        return { text: typeof text === "string" ? text : "", ...splitEntries(Array.isArray(files) ? files : []) };
    }

    private touch(resource: string, copyId: string) {
        this.dirty.set(JSON.stringify([resource, copyId]), [resource, copyId]);
        const { text, attachments, missing } = this.read(resource, copyId);
        // 방금 보낸 글이 다시 살아나지 않도록 비운 것은 바로 반영한다.
        if (!text.trim() && !attachments.length && !missing) this.flush();
        else this.timer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
    }

    /// 미룬 저장을 끝낸다. 저장하지 못한 입력이 남으면 false.
    flush(): boolean {
        clearTimeout(this.timer);
        this.timer = undefined;
        if (!this.dirty.size) return true;
        try {
            const drafts = this.drafts();
            if (!drafts) return false;
            for (const [key, [resource, copyId]] of [...this.dirty]) {
                drafts.save(resource, copyId, this.read(resource, copyId));
                this.dirty.delete(key);
            }
            return true;
        } catch { return false; /* 저장 공간이 없으면 메모리의 입력을 그대로 쓰고 다음 변경 때 다시 저장한다. */ }
    }

    move(from: string, to: string, copyId: string) {
        for (const [key, entry] of [...this.cells]) {
            const [resource, copy, field] = JSON.parse(key) as string[];
            if (resource !== from || copy !== copyId) continue;
            this.cells.delete(key);
            entry.location.key = JSON.stringify([to, copyId, field]);
            this.cells.set(entry.location.key, entry);
        }
        for (const resource of [from, to]) this.dirty.set(JSON.stringify([resource, copyId]), [resource, copyId]);
        this.flush();
    }

    /// 원본 파일이 이 화면에만 있는 첨부가 있다.
    uploading(): boolean {
        return [...this.cells].some(([key, { cell }]) => {
            const value = cell.read();
            return (JSON.parse(key) as string[])[2] === "attachments" && Array.isArray(value)
                && value.some((item) => item?.file && !item.attachment);
        });
    }

    /// 이 탭에 쓴 글·첨부나 아직 끝나지 않은 전송·업로드가 없다.
    pristine(copyId: string): boolean {
        try { if (this.drafts()?.has(copyId)) return false; } catch { /* 저장소를 못 읽으면 메모리만 본다. */ }
        return ![...this.cells].some(([key, entry]) => {
            if (entry.copyId !== copyId) return false;
            const field = (JSON.parse(key) as string[])[2]!;
            const value = entry.cell.read();
            if (field === "text") return typeof value === "string" && value.trim() !== "";
            if (field === "attachments" || field === "queue") return Array.isArray(value) && value.length > 0;
            return ["busy", "pending", "pendingInvalid"].includes(field) && !!value;
        });
    }

    retain(copies: ReadonlySet<string>) {
        for (const [key, entry] of this.cells) if (!copies.has(entry.copyId)) this.cells.delete(key);
        for (const [key, [, copyId]] of this.dirty) if (!copies.has(copyId)) this.dirty.delete(key);
        // 닫은 탭의 사본만 지운다. 다른 창이나 다른 화면 폭의 탭은 이 목록에 없었으므로 건드리지 않는다.
        const closed = new Set([...this.copies].filter((copy) => !copies.has(copy)));
        this.copies = copies;
        if (closed.size) try { this.drafts()?.drop(closed); } catch { /* 30일이 지나면 정리된다. */ }
    }
}
