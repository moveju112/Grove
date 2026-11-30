import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantIdentity, type AssistantIdentityProps } from "./index";
const render = (props: AssistantIdentityProps) => renderToStaticMarkup(createElement(AssistantIdentity, props));

describe("assistant 이름·아이콘 표시", () => {
    it("이름을 React 텍스트로 표시하고 이미지·HTML로 해석하지 않는다", () => {
        const html = render({ name: '<img src=x onerror="alert(1)"> & 그로브' });
        expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; 그로브");
        expect(html).not.toContain("<img");
        expect(html).toContain('data-testid="assistant-default-icon"');
    });

    it.each(["", " \t\n "])("빈 이름은 기본 이름과 아이콘을 사용한다", (name) => {
        const html = render({ name });
        expect(html).toContain(">어시스턴트</span>");
        expect(html).toContain('data-testid="assistant-default-icon"');
    });

    it("visible 이름과 장식 이미지를 중복 낭독하지 않는다", () => {
        const html = render({ name: "그로브" });
        expect(html).toContain('data-testid="assistant-name">그로브</span>');
        expect(html).not.toContain("aria-label=");
        expect(html).toContain('aria-hidden="true"');
        expect(html).not.toContain('role="img"');
    });

    it.each(["작업 중…", "추론 중…", "응답 중…", "모델 · fixture-model"])(
        "이름과 보조 문구를 함께 표시한다: %s",
        (detail) => {
            const html = render({ name: "그로브", detail });
            expect(html).toContain('data-testid="assistant-name">그로브</span>');
            expect(html).toContain(`>${detail}</span>`);
            expect(html).not.toContain("aria-label=");
        },
    );

    it("보조 문구도 HTML로 해석하지 않고 avatar·decorative 용도에는 표시하지 않는다", () => {
        const detail = "<b>작업 중…</b>";
        expect(render({ name: "그로브", detail })).toContain("&lt;b&gt;작업 중…&lt;/b&gt;");
        for (const purpose of ["avatar", "decorative"] as const) {
            expect(render({ name: "그로브", detail, purpose })).not.toContain("작업 중");
        }
    });

    it("avatar 단독 용도는 이름이 있고 decorative 용도는 전체가 숨겨진다", () => {
        const avatar = render({ name: "그로브", purpose: "avatar" });
        expect(avatar).toContain('role="img"');
        expect(avatar).toContain('aria-label="그로브"');
        expect(avatar).not.toContain('data-testid="assistant-name"');
        const decorative = render({ name: "장식", purpose: "decorative" });
        expect(decorative).toContain('data-testid="assistant-identity"');
        expect(decorative).toContain('data-purpose="decorative"');
        expect(decorative).toContain('aria-hidden="true"');
        expect(decorative).not.toContain('role="img"');
        expect(decorative).not.toContain("aria-label=");
        expect(decorative).not.toContain('data-testid="assistant-name"');
    });

    it.each(["sm", "md", "lg"] as const)("크기 %s에서도 긴 이름 전체를 보존한다", (size) => {
        const name = "아주긴어시스턴트이름".repeat(20);
        const html = render({ name, size });
        expect(html).toContain(`data-size="${size}"`);
        expect(html).toContain(`>${name}</span>`);
    });
});
