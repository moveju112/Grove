import { Stack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { List as GroveList, ListItem as GroveListItem } from "@astryxdesign/core/List";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from "@astryxdesign/core/Table";
import { Link } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { Code } from "@astryxdesign/core/Code";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { contentStyles } from "../design/content.stylex";
import { CodeBlock as DisplayCodeBlock } from "../design/CodeBlock";
// 모델 답 표시(UI-010·011). 문법 트리를 React 요소로만 그린다: HTML 문자열을 넣지 않으므로 답 안의 <script>·onerror 등은 글자로 보인다.
import { Button as GroveButton } from "../design/Button";
import { Fragment, createContext, memo, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { cellBreaks, codeFileRef, fileLink, imageFile, parseMarkdown, type Block, type Inline } from "../state/markdown";
import { ApiError, api } from "../api/client";
import type { FileContent } from "../api/generated";
import { openOrDownloadProjectFile } from "../api/fileOpen";
import { seedQuery } from "../state/store";
import { useCapability } from "../state/capabilities";
import { Icon } from "./icons";
import { FilePreviewDialog } from "./files/FilePreviewDialog";
import { ImageAttachment } from "./Attachments";
import { attachmentStyles } from "./attachments.stylex";
import { BROWSER_MENU } from "../state/contextMenu";

/// 답 안의 `경로:줄` 참조를 눌렀을 때(UI-011). 없으면 평범한 코드로 보인다.
export const FileRefContext = createContext<((path: string, line?: number) => void) | null>(null);
export const FileLinkContext = createContext<{ projectId: string; rootPath: string } | null>(null);

function MarkdownImage({ href, alt, inline = true }: { href: string; alt: string; inline?: boolean }) {
    const project = useContext(FileLinkContext);
    const ref = project ? imageFile(href, project.rootPath) : null;
    if (!project || !ref) return alt || "이미지";
    return <ImageAttachment name={alt || ref.path.split("/").pop() || "이미지"} inline={inline}
        projectFile={{ projectId: project.projectId, ...ref }} />;
}

function FileLinkLabel({ children }: { children: ReactNode }) {
    return <GroveText type="inherit" color="inherit">
        <GroveText type="inherit" color="inherit" xstyle={contentStyles.fileIcon}><Icon name="file" size={15} /></GroveText>
        <GroveText type="inherit" color="inherit" xstyle={contentStyles.fileCaption}>{children}</GroveText>
    </GroveText>;
}

const TEXT_EXT = /\.(md|markdown|txt|log|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|env|xml|html?|css|s[ac]ss|[cm]?[jt]sx?|rs|py|go|java|kt|swift|c|h|cc|cpp|hpp|cs|rb|php|sh|bash|zsh|ps1|sql|proto|graphql|vue|svelte|lua|dart|scala|ex|exs|r|gradle|lock|diff|patch)$/i;

function FileLink({ href, children, code = false }: { href: string; children: ReactNode; code?: boolean }) {
    const project = useContext(FileLinkContext);
    const open = useContext(FileRefContext);
    const localOpen = useCapability("local_file_open_v1");
    const [expanded, setExpanded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const ref = project ? fileLink(href, project.rootPath) : null;
    const label = <FileRefContext.Provider value={null}>{children}</FileRefContext.Provider>;
    if (!ref || !project || !open) return label;
    // 텍스트 파일은 미리보기, 문서·이미지 같은 그 밖의 파일은 서버 PC에서 기본 앱으로 열고 다른 기기에서는 내려받는다.
    // 흔한 소스·문서 확장자는 조회를 기다리지 않고 바로 미리보기를 연다.
    const activate = async () => {
        if (TEXT_EXT.test(ref.path)) { setNotice(null); setExpanded(true); return; }
        if (busy) return;
        setBusy(true);
        setNotice(null);
        const key = `files:${project.projectId}:preview:${ref.path}`;
        const read = () => api.get<FileContent>(`/projects/${project.projectId}/files/content?path=${encodeURIComponent(ref.path)}`);
        try {
            const content = await read();
            if (content.text !== null) seedQuery(key, content, read);
            else {
                try {
                    await openOrDownloadProjectFile(project.projectId, ref.path, localOpen);
                    return;
                } catch (e) {
                    setNotice(e instanceof ApiError ? e.message : "파일을 열거나 내려받지 못했어요.");
                }
            }
        } catch { /* 미리보기 창이 같은 조회의 오류를 보여 준다. */ }
        finally { setBusy(false); }
        setExpanded(true);
    };
    return <>
        <GroveButton {...BROWSER_MENU} appearance="link" xstyle={[contentStyles.inlineFileButton, !code && contentStyles.namedFileButton]} title={`${ref.path} 열기`}
            aria-haspopup="dialog" aria-expanded={expanded} aria-busy={busy || undefined} data-testid={code ? "file-ref" : "file-link"} onClick={() => void activate()}>
            <FileLinkLabel>{label}</FileLinkLabel>
        </GroveButton>
        {expanded && <FilePreviewDialog key={`${project.projectId}:${ref.path}`} projectId={project.projectId} path={ref.path} notice={notice}
            onClose={() => setExpanded(false)} onOpen={() => { setExpanded(false); open(ref.path, ref.line); }}
            renderMarkdown={(text) => <FileLinkContext.Provider value={null}><FileRefContext.Provider value={null}>
                <Markdown text={text} />
            </FileRefContext.Provider></FileLinkContext.Provider>} />}
    </>;
}

/// 표 칸의 긴 식별자·경로에 줄바꿈 자리를 넣는다. wbr이라 복사한 글자는 원문 그대로다.
function breakable(text: string): ReactNode {
    const parts = cellBreaks(text);
    return parts.length < 2 ? text : parts.map((part, k) => <Fragment key={k}>{k > 0 && <wbr />}{part}</Fragment>);
}

function InlineCode({ v, cell }: { v: string; cell: boolean }) {
    const onRef = useContext(FileRefContext);
    const project = useContext(FileLinkContext);
    const r = onRef ? codeFileRef(v, project?.rootPath) : null;
    if (!r || !onRef) return <Code size="inherit" xstyle={[contentStyles.inlineCode, cell && contentStyles.markdownCellCode]}>{cell ? breakable(v) : v}</Code>;
    const label = <Code size="inherit" color="inherit" xstyle={[contentStyles.inlineCode, contentStyles.fileCode, cell && contentStyles.markdownCellCode]}>{cell ? breakable(v) : v}</Code>;
    if (project) return <FileLink href={v.trim()} code>{label}</FileLink>;
    return (
        <GroveButton appearance="link" xstyle={contentStyles.inlineFileButton} data-testid="file-ref" title="파일 열기" onClick={() => onRef(r.path, r.line)}>
            <FileLinkLabel>{label}</FileLinkLabel>
        </GroveButton>
    );
}

function inl(c: Inline[], cell = false): ReactNode[] {
    return c.map((x, k) => {
        switch (x.t) {
            case "text":
                return cell ? <Fragment key={k}>{breakable(x.v)}</Fragment> : x.v;
            case "code":
                return <InlineCode key={k} v={x.v} cell={cell} />;
            case "b":
                return <strong key={k}>{inl(x.c, cell)}</strong>;
            case "i":
                return <em key={k}>{inl(x.c, cell)}</em>;
            case "a": {
                // 새 창으로 열고 opener·referrer를 넘기지 않는다. 그럴듯한 문구로 다른 곳을 여는 일을 막기 위해 실제 목적지를 함께 보인다(UI-031).
                const dest = linkDest(x.href);
                return (
                    <Link type="inherit" hasUnderline key={k} href={x.href} target="_blank" rel="noopener noreferrer nofollow" tooltip={x.href}>
                        {inl(x.c, cell)}
                        <GroveText type="supporting" color="inherit" data-testid="link-dest"> ↗ {cell ? breakable(dest) : dest}</GroveText>
                    </Link>
                );
            }
            case "file":
                if (imageFile(x.href)) return <MarkdownImage key={k} href={x.href} alt={inlineLabel(x.c)} />;
                return <FileLink key={k} href={x.href}>{inl(x.c, cell)}</FileLink>;
            case "image":
                return <MarkdownImage key={k} href={x.href} alt={x.alt} />;
            case "br":
                return <br key={k} />;
        }
    });
}

function inlineLabel(nodes: Inline[]): string {
    return nodes.map((node) => node.t === "text" || node.t === "code" ? node.v
        : node.t === "image" ? node.alt : node.t === "br" ? " " : inlineLabel(node.c)).join("");
}

/// 링크 목적지 표시: http(s)는 host, mailto는 주소.
function linkDest(href: string): string {
    if (href.toLowerCase().startsWith("mailto:")) return href.slice(7);
    try {
        return new URL(href).host;
    } catch {
        return href;
    }
}

function CodeBlock({ lang, text }: { lang: string; text: string }) {
    const [copied, setCopied] = useState(false);
    const diff = lang === "diff" || lang.startsWith("diff-");
    const language = diff ? lang.slice(5) || "plaintext" : lang || "plaintext";
    return <DisplayCodeBlock data-testid="md-code" code={text} language={language} isDiff={diff}
        title={lang || "code"} isWrapped={false} endContent={<GroveButton variant="secondary" density="compact"
            onClick={() => void navigator.clipboard?.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
            }, () => setCopied(false))}>
            {copied ? "복사됨" : "복사"}
        </GroveButton>} />;
}

function block(b: Block, k: number): ReactNode {
    switch (b.t) {
        case "p": {
            const content = b.c.filter((node) => node.t !== "br" && !(node.t === "text" && !node.v.trim()));
            if (content.length && content.every((node) => node.t === "image" || (node.t === "file" && imageFile(node.href)))) {
                return <Stack direction="horizontal" gap={2} xstyle={attachmentStyles.strip} role="list" aria-label="답변 이미지"
                    data-swipe-blocked key={k}>{content.map((node, index) => node.t === "image" || node.t === "file"
                        ? <MarkdownImage key={index} href={node.href} alt={node.t === "image" ? node.alt : inlineLabel(node.c)} inline={false} /> : null)}</Stack>;
            }
            return <GroveText as="p" display="block" type="inherit" color="inherit" key={k}>{inl(b.c)}</GroveText>;
        }
        case "h": {
            const level = Math.min(6, b.level + 2) as 3 | 4 | 5 | 6;
            return <Heading level={level} color="inherit" key={k}>{inl(b.c)}</Heading>;
        }
        case "code":
            return <CodeBlock key={k} lang={b.lang} text={b.text} />;
        case "ul":
            return (
                <GroveList density="compact" edge="flush" listStyle="disc" key={k}>
                    {b.items.map((it, j) => (
                        <GroveListItem key={j} align="first-line" label={inl(it)} />
                    ))}
                </GroveList>
            );
        case "ol":
            return (
                <GroveList density="compact" edge="flush" listStyle="decimal" start={b.start} key={k}>
                    {b.items.map((it, j) => (
                        <GroveListItem key={j} align="first-line" label={inl(it)} />
                    ))}
                </GroveList>
            );
        case "quote":
            return <Stack as="blockquote" gap={2} paddingInlineStart={3} xstyle={contentStyles.quote} key={k}>{b.blocks.map(block)}</Stack>;
        case "table":
            return (
                <ScrollableArea axis="inline" label="답변 표" maxWidth="100%" key={k} data-testid="md-table" xstyle={contentStyles.markdownTableArea}>
                    <Table density="compact" xstyle={contentStyles.markdownTable(b.head.length)}>
                        <TableHeader>
                            <TableRow isHeaderRow>
                                {b.head.map((h, j) => (
                                    <TableHeaderCell scope="col" key={j} xstyle={contentStyles.markdownCell}>{inl(h, true)}</TableHeaderCell>
                                ))}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {b.rows.map((r, j) => (
                                <TableRow key={j}>
                                    {r.map((c, n) => (
                                        <TableCell key={n} xstyle={contentStyles.markdownCell}>{inl(c, true)}</TableCell>
                                    ))}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </ScrollableArea>
            );
        case "hr":
            return <Divider key={k} />;
    }
}

const MarkdownBlock = memo(function MarkdownBlock({ value }: { value: Block }) {
    return block(value, 0);
});

/// 응답이 이어서 도착하면 바뀌지 않은 앞 블록은 이전 객체를 그대로 넘겨 다시 그리지 않는다.
export const Markdown = memo(function Markdown({ text }: { text: string }) {
    const previous = useRef<{ blocks: Block[]; keys: string[] }>({ blocks: [], keys: [] });
    const blocks = useMemo(() => {
        const parsed = parseMarkdown(text);
        const keys = parsed.map((b) => JSON.stringify(b));
        const last = previous.current;
        const stable = parsed.map((b, i) => last.keys[i] === keys[i] ? last.blocks[i]! : b);
        previous.current = { blocks: stable, keys };
        return stable;
    }, [text]);
    return <Stack gap={2} width="100%" maxWidth="100%" xstyle={contentStyles.markdown} data-testid="markdown">
        {blocks.map((b, i) => <MarkdownBlock key={i} value={b} />)}
    </Stack>;
});
