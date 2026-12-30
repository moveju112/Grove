import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cellBreaks, codeFileRef, fileLink, fileRef, imageFile, parseInline, parseMarkdown, safeHref } from "./markdown";
import { FileLinkContext, FileRefContext, Markdown } from "../components/Markdown";

const html = (s: string) => renderToStaticMarkup(createElement(Markdown, { text: s }));

describe("markdown", () => {
    it("parses blocks", () => {
        const b = parseMarkdown("# 제목\n\n문단 1\n둘째 줄\n\n- a\n- **b**\n\n1. x\n2. y\n\n```rust\nfn main() {}\n```\n\n> 인용\n\n---");
        expect(b.map((x) => x.t)).toEqual(["h", "p", "ul", "ol", "code", "quote", "hr"]);
        expect(b[1]).toEqual({ t: "p", c: [{ t: "text", v: "문단 1" }, { t: "br" }, { t: "text", v: "둘째 줄" }] });
        expect(b[4]).toEqual({ t: "code", lang: "rust", text: "fn main() {}" });
    });

    it("keeps blank-separated ordered items together and honors the starting number", () => {
        expect(parseMarkdown("7. 첫째\n\n1. 둘째\n \n9. 셋째\n\n본문\n\n3) 새 목록\n\n1) 다음 항목\n\n1. 점으로 시작"))
            .toMatchObject([
                { t: "ol", start: 7, items: [[{ v: "첫째" }], [{ v: "둘째" }], [{ v: "셋째" }]] },
                { t: "p", c: [{ v: "본문" }] },
                { t: "ol", start: 3, items: [[{ v: "새 목록" }], [{ v: "다음 항목" }]] },
                { t: "ol", start: 1, items: [[{ v: "점으로 시작" }]] },
            ]);
    });

    it("parses tables and unterminated fences", () => {
        const b = parseMarkdown("| a | b |\n|---|:-:|\n| 1 | `2` |\n\n```\n끝나지 않은 코드");
        expect(b[0]).toMatchObject({ t: "table", head: [[{ t: "text", v: "a" }], [{ t: "text", v: "b" }]] });
        expect((b[0] as { rows: unknown[][] }).rows[0]![1]).toEqual([{ t: "code", v: "2" }]);
        expect(b[1]).toEqual({ t: "code", lang: "", text: "끝나지 않은 코드" });
    });

    it("starts a table right after a paragraph line without a blank line", () => {
        const b = parseMarkdown("**최종 상태**\n| 항목 | 결과 |\n|---|---|\n| a | b |\n\n앞 문단\n\n| c |\n|---|\n| d |");
        expect(b.map((x) => x.t)).toEqual(["p", "table", "p", "table"]);
        expect(b[0]).toEqual({ t: "p", c: [{ t: "b", c: [{ t: "text", v: "최종 상태" }] }] });
        expect(b[1]).toMatchObject({ head: [[{ t: "text", v: "항목" }], [{ t: "text", v: "결과" }]], rows: [[[{ t: "text", v: "a" }], [{ t: "text", v: "b" }]]] });
        expect(html("**최종 상태**\n| 항목 | 결과 |\n|---|---|\n| a | b |")).toContain("<table");
        // 머리글 칸 수가 구분선과 달라도(코드 안의 `|`) 표로 남는다.
        expect(parseMarkdown("| `a|b` | 값 |\n|---|---|\n| 1 | 2 |").map((x) => x.t)).toEqual(["table"]);
    });

    it("leaves a line with pipes above a plain rule as text when the column counts differ", () => {
        expect(parseMarkdown("설명\nA | B 중 하나\n---\n끝").map((x) => x.t)).toEqual(["p"]);
        expect(parseMarkdown("A | B 중 하나\n---\n끝").map((x) => x.t)).toEqual(["p"]);
    });

    it("keeps escaped pipes inside table cells and fits every row to the header columns", () => {
        const source = [
            "| 항목 | 사실 | 판단 |",
            "|---|---|---|",
            "| 가드 | matcher가 `^(Bash\\|Edit\\|Read)$`라서 | **우회** |",
            "| 이어가기 | SessionStart(resume\\|compact) | 중복 |",
            "| 정규식 | 없음 | `a|b`가 든 파일 |",
            "| 끊긴 줄 | 함",
            "| 빈 칸 | 남음 | 끝 | |",
        ].join("\n");
        const [table] = parseMarkdown(source) as [{ t: "table"; head: unknown[]; rows: unknown[][] }];
        expect(table.rows.map((row) => row.length)).toEqual([3, 3, 3, 3, 3]);
        expect(table.rows[0]![1]).toEqual([{ t: "text", v: "matcher가 " }, { t: "code", v: "^(Bash|Edit|Read)$" }, { t: "text", v: "라서" }]);
        expect(table.rows[1]![1]).toEqual([{ t: "text", v: "SessionStart(resume|compact)" }]);
        // 구분하지 않은 `|`로 칸이 넘치면 버리지 않고 마지막 칸에 원문대로 잇는다.
        expect(table.rows[2]![2]).toEqual([{ t: "code", v: "a|b" }, { t: "text", v: "가 든 파일" }]);
        expect(table.rows[3]).toEqual([[{ t: "text", v: "끊긴 줄" }], [{ t: "text", v: "함" }], []]);
        expect(table.rows[4]![2]).toEqual([{ t: "text", v: "끝" }]);
        expect(html(source).match(/<td/g)).toHaveLength(15);
    });

    it("closes code spans only on a backtick run of the same length", () => {
        expect(parseInline("정규식 `` `{3,}|~{3,} `` 과 `a`")).toEqual([
            { t: "text", v: "정규식 " }, { t: "code", v: "`{3,}|~{3,}" }, { t: "text", v: " 과 " }, { t: "code", v: "a" },
        ]);
        expect(parseInline("`a``b` ``c``")).toEqual([{ t: "code", v: "a``b" }, { t: "text", v: " " }, { t: "code", v: "c" }]);
        // 짝이 없는 백틱 묶음은 통째로 글자이고, 그 안에서 더 짧은 구간을 열지 않는다.
        expect(parseInline("``짝 없음 `a`")).toEqual([{ t: "text", v: "``짝 없음 " }, { t: "code", v: "a" }]);
        const table = parseMarkdown("| 항목 | 값 |\n|---|---|\n| 펜스 | 정규식(`` `{3,}|~{3,} ``)이 든 파일 |")[0] as { rows: unknown[][] };
        expect(table.rows[0]).toEqual([[{ t: "text", v: "펜스" }], [{ t: "text", v: "정규식(" }, { t: "code", v: "`{3,}|~{3,}" }, { t: "text", v: ")이 든 파일" }]]);
    });

    it("parses fence variants without hanging", () => {
        // 백틱 4개 펜스 안의 백틱 3개는 닫는 줄이 아니다.
        expect(parseMarkdown("````md\n```js\nx\n```\n````\n끝")).toEqual([
            { t: "code", lang: "md", text: "```js\nx\n```" },
            { t: "p", c: [{ t: "text", v: "끝" }] },
        ]);
        expect(parseMarkdown("````\n닫히지 않음")).toEqual([{ t: "code", lang: "", text: "닫히지 않음" }]);
        expect(parseMarkdown("~~~~\na\n~~~\n~~~~")).toEqual([{ t: "code", lang: "", text: "a\n~~~" }]);
        expect(parseMarkdown("```js title=\"a.js\"\nx\n```")).toEqual([{ t: "code", lang: "js", text: "x" }]);
        expect(parseMarkdown("```{.py}\nx\n```")).toEqual([{ t: "code", lang: "py", text: "x" }]);
        // info에 백틱이 있으면 펜스가 아니라 문단의 인라인 코드다.
        expect(parseMarkdown("```foo```")).toMatchObject([{ t: "p" }]);
        expect(parseMarkdown("문단\n```a``` 계속")).toMatchObject([{ t: "p" }]);
    });

    it("parses inline", () => {
        expect(parseInline("a **b** *c* `d` [e](https://x.y)")).toEqual([
            { t: "text", v: "a " },
            { t: "b", c: [{ t: "text", v: "b" }] },
            { t: "text", v: " " },
            { t: "i", c: [{ t: "text", v: "c" }] },
            { t: "text", v: " " },
            { t: "code", v: "d" },
            { t: "text", v: " " },
            { t: "a", href: "https://x.y", c: [{ t: "text", v: "e" }] },
        ]);
        // snake_case 안의 _는 기울임이 아니다
        expect(parseInline("file_name_here")).toEqual([{ t: "text", v: "file_name_here" }]);
    });

    // SEC-020: 모델·도구 출력의 HTML·스크립트·위험 URL은 실행되지 않고 글자로 보인다.
    it("never emits raw html or unsafe links", () => {
        expect(safeHref("javascript:alert(1)")).toBeNull();
        expect(safeHref("data:text/html,x")).toBeNull();
        expect(safeHref("https://ok.example/a?b=1")).toBe("https://ok.example/a?b=1");
        const out = html('<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](https://ok.example)');
        expect(out).not.toContain("<script");
        expect(out).not.toContain("<img");
        expect(out).toContain("&lt;script&gt;");
        expect(out).not.toContain('href="javascript');
        expect(out).toContain('href="https://ok.example"');
        expect(out).toContain('rel="noopener noreferrer nofollow"');
    });

    it("detects project file references only", () => {
        expect(fileRef("src/app.ts")).toEqual({ path: "src/app.ts" });
        expect(fileRef("src/app.ts:42")).toEqual({ path: "src/app.ts", line: 42 });
        expect(fileRef("web/app/x.test.ts:3:7")).toEqual({ path: "web/app/x.test.ts", line: 3 });
        expect(fileRef("Cargo.toml")).toBeNull();
        expect(fileLink("Cargo.toml")).toEqual({ path: "Cargo.toml" });
        expect(fileRef("dist/a.7z")).toEqual({ path: "dist/a.7z" });
        expect(fileRef("dist/legacy.com")).toEqual({ path: "dist/legacy.com" });
        expect(fileRef("legacy.com:2")).toEqual({ path: "legacy.com", line: 2 });
        for (const no of ["/etc/passwd", "../secret.txt", "a/../b.txt", "https://x.y/a.js", "foo()", "npm run build", "x", "v1.2", "3.14"]) {
            expect(fileRef(no), no).toBeNull();
        }
        expect(fileRef("창업패키지/결과_보고서.hwpx")).toEqual({ path: "창업패키지/결과_보고서.hwpx" });
        expect(fileRef("문서/요약.md:3")).toEqual({ path: "문서/요약.md", line: 3 });
    });

    it("links absolute inline code paths only inside the shown project root", () => {
        const root = "/home/ubuntu";
        expect(codeFileRef("/home/ubuntu/창업패키지_test결과-GIJB91/창업패키지_test_sol6.2_결과.hwpx", root))
            .toEqual({ path: "창업패키지_test결과-GIJB91/창업패키지_test_sol6.2_결과.hwpx" });
        expect(codeFileRef(" /home/ubuntu/src/app.rs:12 ", root)).toEqual({ path: "src/app.rs", line: 12 });
        expect(codeFileRef("src/app.ts", root)).toEqual({ path: "src/app.ts" });
        for (const no of ["/home/ubuntu/창업패키지_test결과-GIJB91", "/home/ubuntu/", "/home/ubuntu-other/a.txt", "/etc/passwd.txt",
            "/home/ubuntu/../etc/passwd.txt", "danki:~/a/b.hwpx", "/home/ubuntu/v1.2", "/home/ubuntu/venv/bin/python run.py", "/home/ubuntu/my notes.txt"]) {
            expect(codeFileRef(no, root), no).toBeNull();
        }
        expect(codeFileRef("/home/ubuntu/a/b.hwpx")).toBeNull();
    });

    it("renders code blocks with a copy button", () => {
        const out = html("```js\nconst a = '<b>';\n```");
        expect(out).toContain("복사");
        expect(out.replace(/<[^>]+>/g, "")).toContain("const a = &#x27;&lt;b&gt;&#x27;;");
        expect(out).not.toContain("<b>");
    });

    it("parses local Markdown links including angle-wrapped paths with spaces", () => {
        expect(parseInline("[구현 코드](/project/src/app.rs:12) · [문서](<docs/my notes.md>)")).toEqual([
            { t: "file", href: "/project/src/app.rs:12", c: [{ t: "text", v: "구현 코드" }] },
            { t: "text", v: " · " },
            { t: "file", href: "docs/my notes.md", c: [{ t: "text", v: "문서" }] },
        ]);
        // 서버가 첨부하지 않은 결과 문서를 덧붙이는 형식이다.
        expect(parseInline("[표 1.hwpx](<results/표 1.hwpx>)")).toEqual([
            { t: "file", href: "results/표 1.hwpx", c: [{ t: "text", v: "표 1.hwpx" }] },
        ]);
        expect(fileLink("/project/src/app.rs:12:4", "/project/")).toEqual({ path: "src/app.rs", line: 12 });
        expect(fileLink("docs/my%20notes.md", "/project")).toEqual({ path: "docs/my notes.md" });
        expect(fileLink("/my project/docs/note.md", "/my project")).toEqual({ path: "docs/note.md" });
    });

    it("rejects links outside the project and encoded traversal or URL schemes", () => {
        for (const href of ["/etc/passwd", "/project-other/file.rs", "/project", "../secret.txt", "/project/../secret.txt",
            "docs/%2e%2e/secret.txt", "//example.com/file.rs", "javascript:alert(1)", "file:///project/app.rs",
            "data:text/html,x", "src/a.rs?x=1", "src/a.rs#x", "a%00.txt", "a%5cb.txt", "%ZZ", "a.rs:0", "a.rs:9007199254740992",
            "../secret.txt#L1", "docs/%2e%2e/secret.txt#L1", "/project-other/file.rs#L1", "//other/file.rs#L1",
            "a.rs%23L5", "a.rs#L0", "a.rs#L9-L3", "a.rs#L2-L9007199254740992", "a.rs:2#L3", "a.rs#L2#L3"]) {
            expect(fileLink(href, "/project"), href).toBeNull();
        }
    });

    it("renders source citations with GitHub-style line anchors as project file actions", () => {
        expect(fileLink("src/runner.rs#L449")).toEqual({ path: "src/runner.rs", line: 449 });
        expect(fileLink("/project/src/provider/cli.rs#L103-L117", "/project")).toEqual({ path: "src/provider/cli.rs", line: 103 });
        expect(safeHref("https://example.com/src/runner.rs#L449")).toBe("https://example.com/src/runner.rs#L449");
        const text = "[세션 재개 조건](src/runner.rs#L449)과 [프롬프트 구성](src/provider/cli.rs#L103)";
        const out = renderToStaticMarkup(createElement(FileRefContext.Provider, { value: () => undefined },
            createElement(FileLinkContext.Provider, { value: { projectId: "project", rootPath: "/project" } },
                createElement(Markdown, { text }))));
        expect(out.match(/data-testid="file-link"/g)).toHaveLength(2);
        expect(out).toContain("세션 재개 조건");
        expect(out).toContain("프롬프트 구성");
        expect(out).not.toContain("#L449");
        expect(out).not.toContain("#L103");
    });

    it("renders local links as actions only inside the matching project", () => {
        const text = "[구현 코드](/project/src/app.rs:12) · [외부 파일](/other/app.rs) · `grove.choondoggy.com` · [공개 웹](https://grove.choondoggy.com)";
        const out = renderToStaticMarkup(createElement(FileRefContext.Provider, { value: () => undefined },
            createElement(FileLinkContext.Provider, { value: { projectId: "project", rootPath: "/project" } },
                createElement(Markdown, { text }))));
        expect(out.match(/data-testid="file-link"/g)).toHaveLength(1);
        expect(out).toContain('title="src/app.rs 열기"');
        expect(out).not.toContain('href="/project');
        expect(out).not.toContain('href="/other');
        expect(out).not.toContain('data-testid="file-ref"');
        expect(out).toContain('href="https://grove.choondoggy.com"');
        expect(html(text)).not.toContain('data-testid="file-link"');
    });

    it("parses images without interpreting alt text as HTML or formatting", () => {
        expect(parseInline('![**시안** <img>](/project/dark.png) ![](<light view.WEBP>)')).toEqual([
            { t: "image", href: "/project/dark.png", alt: "**시안** <img>" },
            { t: "text", v: " " },
            { t: "image", href: "light view.WEBP", alt: "" },
        ]);
        expect(parseInline("`![코드](dark.png)`")).toEqual([{ t: "code", v: "![코드](dark.png)" }]);
        for (const href of ["javascript:alert(1)", "data:image/png;base64,x", "../secret.png", "https://example.com/a.png"]) {
            expect(parseInline(`![위험](${href})`).every((node) => node.t === "text")).toBe(true);
        }
    });

    it("uses project boundaries and image MIME types for both image and file links", () => {
        expect(imageFile("/project/previews/dark.PNG", "/project")).toEqual({ path: "previews/dark.PNG", mime: "image/png" });
        expect(imageFile("light%20view.webp", "/project")).toEqual({ path: "light view.webp", mime: "image/webp" });
        for (const href of ["/other/dark.png", "../dark.png", "a.png:2", "a.txt", "a.constructor", "a.__proto__"]) {
            expect(imageFile(href, "/project"), href).toBeNull();
        }
        const text = "![다크 시안](/project/dark.png) [라이트 시안 보기](light.png) ![외부](/other/dark.png)";
        const out = renderToStaticMarkup(createElement(FileLinkContext.Provider,
            { value: { projectId: "project", rootPath: "/project" } }, createElement(Markdown, { text })));
        expect(out.match(/data-testid="markdown-image"/g)).toHaveLength(2);
        expect(out).toContain('aria-label="다크 시안 미리보기"');
        expect(out).toContain('aria-label="라이트 시안 보기 미리보기"');
        expect(out).not.toContain('data-testid="file-link"');
        expect(html(text)).not.toContain('data-testid="markdown-image"');
    });

    it("breaks long names in table cells at name boundaries without changing the text", () => {
        expect(cellBreaks("eventAttendanceCombinedClaimTest.php")).toEqual(["event", "Attendance", "Combined", "Claim", "Test", ".php"]);
        expect(cellBreaks("AttendanceType::ALL = 3 추가")).toEqual(["Attendance", "Type::", "ALL = 3 추가"]);
        expect(cellBreaks("src/components/run_all_tests.sh")).toEqual(["src/", "components/", "run_", "all_", "tests", ".sh"]);
        // 짧은 단어와 하이픈으로 나뉘는 이름은 통째로 둔다.
        for (const text of ["EventEnum.php", "1.22.1-2ubuntu4.4", "git-server(=forgejo-server) 보조 서비스", ""]) {
            expect(cellBreaks(text).join("")).toBe(text);
            expect(cellBreaks(text).length).toBeLessThanOrEqual(1);
        }
        const hash = "9a3e2437712e".repeat(4);
        expect(cellBreaks(hash).map((part) => part.length)).toEqual([16, 16, 16]);
        expect(cellBreaks(`😀${"가".repeat(20)} 끝`).join("")).toBe(`😀${"가".repeat(20)} 끝`);
    });

    it("adds break points only inside tables", () => {
        const name = "`getClaimableBonusAttendanceRewards()`";
        expect(html(name)).not.toContain("<wbr");
        const table = html(`| 항목 |\n|---|\n| ${name} |`);
        expect(table).toContain("get<wbr/>Claimable<wbr/>Bonus<wbr/>Attendance<wbr/>Rewards()");
    });
});
