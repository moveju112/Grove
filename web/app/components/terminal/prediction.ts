import type { IMarker, Terminal } from "@xterm/xterm";

/// 이보다 빨리 에코가 돌아오는 연결(로컬·같은 망)에서는 예측을 그리지 않는다.
const SHOW_AFTER_MS = 40;
/// 에코가 이만큼 오지 않으면 예측을 거둔다. 측정한 왕복 시간의 네 배를 이 범위로 제한한다.
/// 줄의 첫 에코 전에는 아무것도 그리지 않으므로 늘 최댓값까지 기다린다. 빠르던 연결이 느려져도 새 왕복 시간을 잴 수 있다.
const MIN_WAIT_MS = 1000;
const MAX_WAIT_MS = 3000;
/// 한 번에 이보다 긴 입력은 타이핑이 아니라 붙여넣기로 본다.
const MAX_TYPED = 32;
/// 커서 바로 오른쪽이 이만큼 비어 있어야 줄 끝 입력으로 본다. 줄 중간 삽입은 뒤 글자가 밀려 예측하지 않는다.
const CLEAR_CELLS = 4;

/// text가 null이면 Backspace이고 width는 지우는 칸 수다.
type Typed = { text: string | null; width: number; at: number };
type Cell = { col: number; text: string; width: number };
export type PredictionView = { row: number; from: number; to: number; cells: Cell[]; cursor: number; shift: number };

/// 폭이 확실한 글자만 예측한다. 0이면 예측하지 않는다.
function typedWidth(char: string): number {
    if (/^[ -~]$/.test(char)) return 1;
    return /^[가-힣ㄱ-ㆎ一-鿿ぁ-ヿ]$/.test(char) ? 2 : 0;
}

/// 보낸 글자가 어디에 나타날지 예측한다. xterm buffer는 바꾸지 않으며 서버 출력이 항상 정본이다.
/// 줄마다 서버가 친 글자를 실제로 되돌려 준 것을 확인한 뒤에만 예측을 보인다.
/// 그래서 비밀번호처럼 에코가 꺼진 입력은 화면에 나타나지 않는다.
export class EchoPredictor {
    private pending: Typed[] = [];
    private confirmed = false;
    /// Enter 등으로 줄을 넘긴 뒤 커서가 새 위치로 갈 때까지 이전 줄의 늦은 에코를 확인 근거로 쓰지 않는다.
    private leaving = false;
    /// 마지막으로 확인한 서버 커서. scrollback이 잘려도 줄을 따라가도록 marker를 쓴다.
    private line: IMarker | undefined;
    private col = 0;
    /// 이 줄에서 에코를 확인한 첫 칸. 그 앞의 프롬프트는 Backspace 예측으로 지우지 않는다.
    private start = 0;
    private roundTrip = 0;
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly term: Terminal, private readonly changed: () => void) {}

    /// PTY로 실제로 보낸 입력만 넘긴다.
    sent(data: string) {
        const chars = Array.from(data);
        const erase = data === "\x7f";
        // vim·tmux 같은 전체 화면 프로그램은 같은 키가 글자가 아닐 수 있어 예측하지 않는다.
        if (this.term.buffer.active.type !== "normal" || chars.length > MAX_TYPED || (!erase && chars.some((char) => !typedWidth(char)))) {
            this.reset();
            if (/[\r\n\x03\x04\x1a]/.test(data)) this.leaving = true;
            return;
        }
        if (!this.line || this.line.isDisposed) this.anchor();
        const at = performance.now();
        if (erase) {
            const { cells, cursor } = this.simulate();
            if (!this.confirmed || cursor <= this.start) { this.reset(); return; }
            // 이미 화면에 있는 한글은 두 칸이다. 에코가 오면 그 칸이 비므로 보낼 때 폭을 정한다.
            this.pending.push({ text: null, width: cells.at(-1)?.width ?? (this.cell(cursor - 1)?.getWidth() === 0 ? 2 : 1), at });
        } else {
            if (!this.pending.length && !this.atLineEnd()) { this.reset(); return; }
            for (const text of chars) this.pending.push({ text, width: typedWidth(text), at });
            // 자동 줄바꿈 위치는 프로그램마다 달라 줄 끝에서는 서버 출력을 기다린다.
            if (this.simulate().cursor >= this.term.cols) { this.reset(); return; }
        }
        this.watch();
        this.changed();
    }

    /// xterm이 서버 출력을 buffer에 반영한 뒤 부른다.
    parsed() {
        const buffer = this.term.buffer.active;
        if (buffer.type !== "normal") { this.reset(); return; }
        const cursor = buffer.cursorX;
        const sameLine = !!this.line && !this.line.isDisposed && this.line.line === buffer.baseY + buffer.cursorY;
        if (sameLine && cursor === this.col) return;
        if (!sameLine || cursor < this.col) this.leaving = false;
        const count = !sameLine || this.leaving ? 0 : this.confirmed ? this.echoed(cursor) : this.firstEcho(cursor);
        if (count) {
            const sample = performance.now() - this.pending[count - 1]!.at;
            this.roundTrip = this.roundTrip ? this.roundTrip * 0.7 + sample * 0.3 : sample;
            this.pending.splice(0, count);
            if (!this.confirmed) {
                this.start = this.col;
                this.confirmed = true;
                // 이제 화면에 보이므로 남은 예측의 대기 시간을 측정한 값으로 줄인다.
                if (this.timer !== null) clearTimeout(this.timer);
                this.timer = null;
                this.watch();
            }
        } else if (this.confirmed) {
            // 예측과 다르게 움직였다. 남은 예측을 버리고 다시 확인한다.
            this.confirmed = false;
            this.pending = [];
        }
        this.anchor();
        this.changed();
    }

    reset() {
        this.pending = [];
        this.confirmed = false;
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.changed();
    }

    view(): PredictionView | null {
        const buffer = this.term.buffer.active;
        if (!this.confirmed || !this.pending.length || this.roundTrip < SHOW_AFTER_MS) return null;
        if (!this.line || this.line.isDisposed || buffer.type !== "normal" || buffer.viewportY !== buffer.baseY) return null;
        const { cells, cursor, from } = this.simulate();
        return { row: this.line.line - buffer.baseY, from, to: Math.max(this.col, cursor) + 1, cells, cursor, shift: cursor - this.col };
    }

    private anchor() {
        const buffer = this.term.buffer.active;
        if (!this.line || this.line.isDisposed || this.line.line !== buffer.baseY + buffer.cursorY) {
            this.line?.dispose();
            this.line = this.term.registerMarker(0);
        }
        this.col = buffer.cursorX;
    }

    private cell(col: number) {
        return this.line && this.term.buffer.active.getLine(this.line.line)?.getCell(col);
    }

    private atLineEnd(): boolean {
        for (let col = this.col; col < this.col + CLEAR_CELLS; col++) if (this.cell(col)?.getChars().trim()) return false;
        return true;
    }

    /// 확인한 커서에서 앞 count개 입력을 적용한 모습.
    private simulate(count = this.pending.length) {
        const cells: Cell[] = [];
        let cursor = this.col;
        let from = this.col;
        for (const { text, width } of this.pending.slice(0, count)) {
            if (text !== null) {
                cells.push({ col: cursor, text, width });
                cursor += width;
            } else {
                cells.pop();
                cursor -= width;
                from = Math.min(from, cursor);
            }
        }
        return { cells, cursor, from };
    }

    /// 확인된 줄에서 서버 커서까지 반영된 입력 수. 예측과 다르면 0이다.
    private echoed(cursor: number): number {
        for (let count = 1; count <= this.pending.length; count++) {
            const next = this.simulate(count);
            if (next.cursor === cursor && next.cells.every(({ col, text }) => (this.cell(col)?.getChars() || " ") === text)) return count;
        }
        return 0;
    }

    /// 새로 나타난 글자가 보낸 입력과 이어지면 그 위치까지의 입력 수를 돌려준다.
    /// 프롬프트와 함께 온 앞 글자는 건너뛴다. 공백과 비밀번호 가림 문자는 에코의 증거로 쓰지 않는다.
    private firstEcho(cursor: number): number {
        if (cursor < this.col) return 0;
        const shown = this.term.buffer.active.getLine(this.line!.line)?.translateToString(false, this.col, cursor) ?? "";
        if (!shown.replace(/[\s*•●]/g, "")) return 0;
        const typed = this.pending.map(({ text }) => text ?? "");
        const length = Array.from(shown).length;
        for (let skip = 0; skip + length <= typed.length; skip++) {
            if (typed.slice(skip, skip + length).join("") === shown) return skip + length;
        }
        return 0;
    }

    private watch() {
        if (this.timer !== null || !this.pending.length) return;
        const wait = this.confirmed ? Math.min(MAX_WAIT_MS, Math.max(MIN_WAIT_MS, this.roundTrip * 4)) : MAX_WAIT_MS;
        this.timer = setTimeout(() => {
            this.timer = null;
            if (this.pending.length && performance.now() - this.pending[0]!.at >= wait - 1) this.reset();
            else this.watch();
        }, Math.max(0, this.pending[0]!.at + wait - performance.now()));
    }
}

/// 예측을 xterm 화면 위에 겹쳐 그린다. 입력·선택·복사는 아래의 실제 화면이 받는다.
export class PredictionLayer {
    private readonly layer = document.createElement("div");
    private composition: HTMLElement | null = null;

    constructor(private readonly term: Terminal) {
        this.layer.dataset.testid = "terminal-prediction";
        this.layer.setAttribute("aria-hidden", "true");
        Object.assign(this.layer.style, {
            // 조합 중인 글자(z-index 5)보다는 아래에 둔다.
            position: "absolute", display: "none", zIndex: "4", pointerEvents: "none", overflow: "hidden", whiteSpace: "pre", background: "#000", color: "#fff",
        });
    }

    draw(view: PredictionView | null) {
        if (!view) {
            if (this.layer.style.display === "none") return;
            this.layer.style.display = "none";
            this.layer.replaceChildren();
            if (this.composition) this.composition.style.transform = "";
            return;
        }
        const screen = this.term.element?.querySelector<HTMLElement>(".xterm-screen");
        if (!screen) return;
        if (this.layer.parentElement !== screen) screen.append(this.layer);
        const width = screen.clientWidth / this.term.cols;
        const height = screen.clientHeight / this.term.rows;
        Object.assign(this.layer.style, {
            display: "block", left: `${view.from * width}px`, top: `${view.row * height}px`, width: `${(view.to - view.from) * width}px`, height: `${height}px`,
            fontFamily: this.term.options.fontFamily, fontSize: `${this.term.options.fontSize}px`, lineHeight: `${height}px`,
        });
        const place = (col: number, cells: number, text: string) => {
            const span = document.createElement("span");
            span.textContent = text;
            Object.assign(span.style, { position: "absolute", left: `${(col - view.from) * width}px`, width: `${cells * width}px`, height: "100%" });
            return span;
        };
        const cursor = place(view.cursor, 1, "");
        cursor.style.background = "#fff";
        this.layer.replaceChildren(...view.cells.map((cell) => place(cell.col, cell.width, cell.text)), cursor);
        // xterm은 조합 중인 글자를 아직 앞에 있는 실제 커서에 그린다. 예측한 커서 자리로 옮긴다.
        this.composition ??= screen.querySelector<HTMLElement>(".composition-view");
        if (this.composition) this.composition.style.transform = `translateX(${view.shift * width}px)`;
    }
}
