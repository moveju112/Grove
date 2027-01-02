import { useEffect, useMemo, useState } from "react";
import { type Token, tokenizeLines } from "./tokenize";

const AT_ONCE = 2000;
const SLICE_MS = 8;

/** 줄별 색칠 조각. 긴 코드는 먼저 글자로 보이고, 화면을 막지 않게 나눠 분석한 뒤 칠한다. */
export function useTokens(code: string, language: string): Token[][] {
    const quick = useMemo(() => code.length < AT_ONCE ? [...tokenizeLines(code, language)] : null, [code, language]);
    const [slow, setSlow] = useState<{ code: string; language: string; lines: Token[][] } | null>(null);
    useEffect(() => {
        if (code.length < AT_ONCE) return;
        const pending = tokenizeLines(code, language), lines: Token[][] = [];
        let timer = 0;
        const work = () => {
            const until = performance.now() + SLICE_MS;
            while (performance.now() < until) {
                const next = pending.next();
                if (next.done) return setSlow({ code, language, lines });
                lines.push(next.value);
            }
            timer = window.setTimeout(work);
        };
        timer = window.setTimeout(work);
        return () => clearTimeout(timer);
    }, [code, language]);
    return quick ?? (slow?.code === code && slow.language === language ? slow.lines : NONE);
}
const NONE: Token[][] = [];
