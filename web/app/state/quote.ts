/// 선택한 글을 Markdown 인용 블록으로 바꾼다. 빈 줄도 인용 안에 남겨 한 블록으로 이어지게 한다.
export function quoteBlock(text: string): string {
    const body = text.replace(/\r\n?/g, "\n").trim();
    return body && body.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
}

/// 쓰던 글은 그대로 두고 뒤에 인용을 붙인 다음, 이어 쓸 빈 줄을 둔다.
export function appendQuote(draft: string, text: string): string {
    const block = quoteBlock(text);
    if (!block) return draft;
    const kept = draft.trimEnd();
    return `${kept ? `${kept}\n\n` : ""}${block}\n\n`;
}
