import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { List, ListItem } from "@astryxdesign/core/List";
import { Stack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { api } from "../api/client";
import type { CliEditPreview, FileChangeRef } from "../api/generated";
import { Button } from "../design/Button";
import { CodeBlock } from "../design/CodeBlock";

const LABEL: Record<string, string> = { created: "추가", modified: "수정", deleted: "삭제" };

const previewStyle = stylex.create({
    block: {
        margin: 0, maxWidth: "100%", overflowX: "auto", overscrollBehaviorX: "contain",
        fontFamily: "var(--font-family-code)", fontSize: "0.75rem", lineHeight: 1.5,
        border: "1px solid var(--color-border)", borderRadius: "0.5rem",
    },
    code: { display: "block", minWidth: "max-content", fontFamily: "inherit", whiteSpace: "pre" },
    line: { display: "block", paddingInlineEnd: "0.5rem" },
    added: { backgroundColor: "var(--color-syntax-added)" },
    removed: { backgroundColor: "var(--color-syntax-removed)" },
    number: {
        display: "inline-block", minWidth: "4ch", paddingInline: "0.5rem", textAlign: "end",
        color: "var(--color-text-secondary)", fontVariantNumeric: "tabular-nums", userSelect: "none",
    },
    sign: { display: "inline-block", minWidth: "2ch" },
});

export function CliInlineEdit({ edit }: { edit: CliEditPreview }) {
    return <Stack gap={1} width="100%" maxWidth="100%">
        <Text type="supporting" maxLines={1}><span title={edit.path}>{edit.path}</span></Text>
        <Text type="supporting" color="secondary" data-testid="cli-inline-stats">
            {`+${edit.added} −${edit.removed}`}{edit.truncated && " · 일부 줄 표시"}
        </Text>
        <pre {...stylex.props(previewStyle.block)} tabIndex={0} role="region" aria-label={`${edit.path} 변경 미리보기`} data-testid="cli-inline-diff">
            <code {...stylex.props(previewStyle.code)}>{edit.lines.map(({ number, text }, index) => {
                const sign = text[0];
                return <span key={index} {...stylex.props(previewStyle.line,
                    sign === "+" && previewStyle.added, sign === "-" && previewStyle.removed)}>
                    <span {...stylex.props(previewStyle.number)} aria-hidden="true">{number}</span>
                    <span {...stylex.props(previewStyle.sign)}>{sign}</span>{text.slice(1)}
                </span>;
            })}</code>
        </pre>
    </Stack>;
}

function CliFileChange({ change }: { change: FileChangeRef }) {
    const [diff, setDiff] = useState<string>();
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const toggle = async () => {
        if (open) { setOpen(false); return; }
        if (diff !== undefined) { setOpen(true); return; }
        setPending(true);
        setFailed(false);
        try {
            const result = await api.get<{ diff: string | null; unavailable?: string }>(`/file-changes/${encodeURIComponent(change.id)}/diff`);
            setDiff(result.diff ?? (result.unavailable === "binary" ? "텍스트가 아닌 파일" : "내용이 보관되지 않았어요."));
            setOpen(true);
        } catch {
            setFailed(true);
        } finally {
            setPending(false);
        }
    };
    return <ListItem align="first-line" data-testid="cli-file-change"
        label={<Stack gap={1} width="100%" maxWidth="100%">
            <Text type="supporting" maxLines={1}><span title={change.path}>{change.path}</span></Text>
            <Text type="supporting" color="secondary">{LABEL[change.op] ?? change.op}</Text>
            {open && <CodeBlock data-testid="cli-change-diff" code={diff} language="plaintext" isDiff isWrapped={false} />}
            {failed && <Text type="supporting" role="alert" color="error">변경 내용을 불러오지 못했어요.</Text>}
        </Stack>}
        endContent={<Button type="button" variant="secondary" density="compact" aria-expanded={open} disabled={pending}
            aria-label={`${change.path} 변경 내용`} onClick={() => void toggle()}>{pending ? "불러오는 중" : "diff"}</Button>} />;
}

export function CliFileChanges({ changes }: { changes: readonly FileChangeRef[] }) {
    return <Stack gap={1} width="100%" maxWidth="100%">
        <Text type="supporting" color="secondary">턴 종료 시 파일 변경</Text>
        <List density="compact" edge="flush" aria-label="파일 변경 결과">
            {changes.map((change) => <CliFileChange change={change} key={change.id} />)}
        </List>
    </Stack>;
}
