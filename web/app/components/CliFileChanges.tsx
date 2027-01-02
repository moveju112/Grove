import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Stack } from "../ui/Stack";
import { Text } from "../ui/Text";
import { api } from "../api/client";
import type { CliEditPreview, FileChangeRef } from "../api/generated";
import { Button } from "../design/Button";
import { CodeBlock } from "../design/CodeBlock";
import { Icon } from "./icons";

const OP: Record<string, string> = { created: "새 파일", deleted: "삭제" };
const touch = { default: 32, "@media (pointer: coarse)": 44 };

const styles = stylex.create({
    block: {
        margin: 0, maxWidth: "100%", overflowX: "auto", overscrollBehaviorX: "contain",
        fontFamily: "var(--font-family-code)", fontSize: "0.75rem", lineHeight: 1.5,
        border: "1px solid var(--color-border)", borderRadius: "0.5rem",
    },
    code: { display: "block", minWidth: "max-content", fontFamily: "inherit", whiteSpace: "pre" },
    line: { paddingInlineEnd: "var(--spacing-2)" },
    added: { backgroundColor: "var(--color-syntax-added)" },
    removed: { backgroundColor: "var(--color-syntax-removed)" },
    number: {
        display: "inline-block", minWidth: "4ch", paddingInline: "var(--spacing-2)", userSelect: "none",
    },
    sign: { display: "inline-block", minWidth: "2ch" },
    row: { width: "100%", height: touch, minHeight: touch, paddingInline: 0, backgroundColor: "transparent" },
    plain: { minHeight: touch },
    name: { flexShrink: 1, minWidth: 0, fontSize: 13, fontWeight: 600 },
    end: { display: "inline-flex", flexShrink: 0, marginInlineStart: "auto" },
    fixed: { flexShrink: 0 },
    plus: { color: "var(--color-text-success)" },
    minus: { color: "var(--color-text-error)" },
});

/// 추가·삭제한 줄 수. 0인 쪽은 적지 않는다.
export function LineStats({ added, removed }: { added: number; removed: number }) {
    if (!added && !removed) return null;
    return <Text type="supporting" color="inherit" hasTabularNumbers xstyle={styles.fixed} data-testid="cli-inline-stats">
        {added > 0 && <Text type="inherit" color="inherit" xstyle={styles.plus}>{`+${added}`}</Text>}{added > 0 && removed > 0 && " "}
        {removed > 0 && <Text type="inherit" color="inherit" xstyle={styles.minus}>{`−${removed}`}</Text>}
    </Text>;
}

function EditLines({ edit }: { edit: CliEditPreview }) {
    return <pre {...stylex.props(styles.block)} tabIndex={0} role="region" aria-label={`${edit.path} 변경 미리보기`} data-testid="cli-inline-diff">
        <code {...stylex.props(styles.code)}>{edit.lines.map(({ number, text }, index) => {
            const sign = text[0];
            return <Text key={index} type="inherit" color="inherit" display="block"
                xstyle={[styles.line, sign === "+" && styles.added, sign === "-" && styles.removed]}>
                <Text type="inherit" color="secondary" justify="end" hasTabularNumbers xstyle={styles.number} aria-hidden="true">{number}</Text>
                <Text type="inherit" color="inherit" xstyle={styles.sign}>{sign}</Text>{text.slice(1)}
            </Text>;
        })}</code>
    </pre>;
}

/// 고친 파일 한 줄. CLI가 알려 준 바뀐 줄은 펼쳐 두고, 없거나 잘렸으면 보관된 전체 변경을 눌러서 연다.
export function CliFileEdit({ path, edit, change, status }: { path: string; edit?: CliEditPreview; change?: FileChangeRef; status?: string }) {
    const [open, setOpen] = useState(!!edit);
    const [diff, setDiff] = useState<string>();
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const load = async () => {
        if (!change || pending || diff !== undefined) return;
        setPending(true);
        setFailed(false);
        try {
            const result = await api.get<{ diff: string | null; unavailable?: string }>(`/file-changes/${encodeURIComponent(change.id)}/diff`);
            setDiff(result.diff ?? (result.unavailable === "binary" ? "텍스트가 아닌 파일" : "내용이 보관되지 않았어요."));
        } catch {
            setFailed(true);
        } finally {
            setPending(false);
        }
    };
    const toggle = () => {
        setOpen(!open);
        if (!open && !edit) void load();
    };
    const head = <>
        <Text type="supporting" color="inherit" maxLines={1} xstyle={styles.name}>{path.split("/").at(-1)}</Text>
        {edit ? <LineStats added={edit.added} removed={edit.removed} />
            : change?.added !== undefined && <LineStats added={change.added} removed={change.removed ?? 0} />}
        {!edit && change && OP[change.op] && <Text type="supporting" color="secondary" xstyle={styles.fixed}>{OP[change.op]}</Text>}
        {status && <Text type="supporting" color="secondary" xstyle={styles.fixed}>{status}</Text>}
    </>;
    return <Stack gap={1} width="100%" maxWidth="100%" data-testid="cli-file-edit">
        {edit || change ? <Button type="button" appearance="navigation" xstyle={styles.row} aria-expanded={open} title={path}
            aria-label={`${path} 변경 내용`} onClick={toggle}>{head}<Text type="inherit" color="secondary" xstyle={styles.end}><Icon name={open ? "chevronDown" : "chevronRight"} size={14} /></Text></Button>
            : <Stack direction="horizontal" align="center" gap={2} xstyle={styles.plain}>{head}</Stack>}
        {open && (diff !== undefined ? <CodeBlock data-testid="cli-change-diff" code={diff} language="plaintext" isDiff isWrapped={false} />
            : edit ? <EditLines edit={edit} /> : pending && <Text type="supporting" color="secondary" role="status">불러오는 중…</Text>)}
        {open && failed && <Text type="supporting" role="alert" color="error">변경 내용을 불러오지 못했어요.</Text>}
        {open && edit?.truncated && change && diff === undefined && <Button type="button" appearance="link" disabled={pending}
            aria-label={`${path} 전체 변경 보기`} onClick={() => void load()}>전체 변경 보기</Button>}
    </Stack>;
}
