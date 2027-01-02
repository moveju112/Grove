import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Banner } from "./Banner";
import { Card } from "./Card";
import { Kbd } from "./Kbd";
import { Link } from "./Link";
import { List, ListItem } from "./List";
import { ProgressBar } from "./ProgressBar";
import { Table, TableBody, TableCell, TableRow } from "./Table";

test("번호 목록은 시작 번호와 목록 역할을 알린다", () => {
    const html = renderToStaticMarkup(<List listStyle="decimal" start={3}><ListItem label="셋째" /></List>);
    expect(html).toMatch(/^<ol start="3" role="list"/);
    expect(html).toContain("counter-reset:grove-list 2");
});

test("누를 수 있는 줄은 본문만 버튼이고 오른쪽 버튼을 감싸지 않는다", () => {
    const html = renderToStaticMarkup(<List><ListItem label="줄" onClick={() => {}} endContent={<button type="button">삭제</button>} /></List>);
    expect(html).toMatch(/<button type="button"[^>]*><span[^>]*>줄<\/span><\/button><span[^>]*><button type="button">삭제/);
});

test("급한 배너는 버튼을 뺀 문구에만 alert를 둔다", () => {
    const html = renderToStaticMarkup(<Banner status="error" role="alert" title="실패" endContent={<button type="button">다시</button>} />);
    expect(html.match(/role="alert"/g)).toHaveLength(1);
    expect(html.slice(html.indexOf('role="alert"'), html.indexOf("실패"))).not.toContain("<button");
    expect(renderToStaticMarkup(<Banner status="info" role="status" title="안내" />)).toMatch(/^<div [^>]*role="status"/);
});

test("진행 표시는 범위를 벗어난 값을 잘라 알린다", () => {
    const html = renderToStaticMarkup(<ProgressBar label="사용" isLabelHidden value={130} />);
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain("translateX(0%)");
    expect(renderToStaticMarkup(<ProgressBar label="연결" isIndeterminate />)).not.toContain("aria-valuenow");
    expect(renderToStaticMarkup(<ProgressBar label="빈 총량" value={0} max={0} />)).toContain("translateX(-100%)");
});

test("새 탭으로 여는 주소는 연 쪽 정보를 넘기지 않는다", () => {
    const html = renderToStaticMarkup(<Link href="https://example.com" isExternalLink rel="nofollow">문서</Link>);
    expect(html).toContain('target="_blank" rel="noopener noreferrer nofollow"');
    expect(html).toContain("새 탭에서 열기");
});

test("단축키는 기호 대신 이름으로 읽힌다", () => {
    expect(renderToStaticMarkup(<Kbd keys="ctrl+left" />)).toContain('aria-label="Control + 왼쪽 화살표"');
});

test("카드는 안쪽 여백을 표에 알리고 표는 이름을 갖는다", () => {
    expect(renderToStaticMarkup(<Card padding={1.5} />)).toContain("--container-padding-inline-start:var(--spacing-1-5)");
    expect(renderToStaticMarkup(<Table aria-label="사용량"><TableBody><TableRow><TableCell>1</TableCell></TableRow></TableBody></Table>))
        .toMatch(/^<div role="group" aria-label="사용량"/);
});
