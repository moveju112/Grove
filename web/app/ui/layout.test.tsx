import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { elementProps, sizingStyle } from "./element";
import { gridTracks } from "./Grid";
import { Heading, Text } from "./Text";

test("열 구성은 최소 폭과 최대 개수를 지키고 간격을 뺀다", () => {
    expect(gridTracks(undefined)).toBe("1fr");
    expect(gridTracks(3)).toBe("repeat(3, 1fr)");
    expect(gridTracks({ minWidth: 200 })).toBe("repeat(auto-fill, minmax(200px, 1fr))");
    expect(gridTracks({ minWidth: 200, max: 2, repeat: "fit" }, 1.5))
        .toBe("repeat(auto-fit, minmax(min(100%, max(200px, calc((100% - 1 * var(--spacing-1-5)) / 2))), 1fr))");
});

test("정하지 않은 크기와 상태는 출력하지 않는다", () => {
    expect(sizingStyle({ width: 0 })).toEqual({ width: 0 });
    expect(elementProps("stack", { gap: 0, wrap: undefined }, { className: "a" }, "b"))
        .toEqual({ "data-gap": "0", className: "astryx-stack a b", style: {} });
});

test("보조 글은 흐린 색이 기본이고 제목 단계는 태그로 나온다", () => {
    expect(renderToStaticMarkup(<Text type="supporting">글</Text>)).toContain('data-color="secondary"');
    expect(renderToStaticMarkup(<Text as="p" type="inherit">글</Text>)).toMatch(/^<p [^>]*data-color="inherit"/);
    expect(renderToStaticMarkup(<Heading level={3} type="panel">제목</Heading>)).toMatch(/^<h3 [^>]*data-type="panel"/);
});
