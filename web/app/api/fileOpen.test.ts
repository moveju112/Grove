import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./client";
import { openOrDownloadProjectFile } from "./fileOpen";

const transport = vi.hoisted(() => ({ encrypted: false, fetch: vi.fn() }));
vi.mock("./transport", () => ({ connection: () => transport.encrypted ? {} : null, transportFetch: transport.fetch }));

const clicks: { href: string; download: string }[] = [];
vi.stubGlobal("document", {
    createElement: () => {
        const link = { href: "", download: "", click: () => clicks.push({ href: link.href, download: link.download }) };
        return link;
    },
});

afterEach(() => { vi.restoreAllMocks(); clicks.length = 0; transport.encrypted = false; transport.fetch.mockReset(); });

describe("프로젝트 파일 열기", () => {
    it("서버 PC에서 열리면 내려받지 않는다", async () => {
        const post = vi.spyOn(api, "post").mockResolvedValue({ launched: true });
        expect(await openOrDownloadProjectFile("p/a", "결과/보고서.hwpx", true)).toBe("opened");
        expect(post).toHaveBeenCalledTimes(1);
        expect(post.mock.calls[0]!.slice(0, 2)).toEqual(["/projects/p%2Fa/open-file", { path: "결과/보고서.hwpx" }]);
        expect(post.mock.calls[0]![2]).toMatchObject({ requires: ["local_file_open_v1"] });
        expect(clicks).toEqual([]);
    });

    it("다른 기기·기능 없는 서버에서는 파일 이름으로 내려받는다", async () => {
        for (const code of ["local_open_unavailable", "capability_missing"]) {
            const post = vi.spyOn(api, "post").mockImplementation(async (path: string) => {
                if (path.endsWith("/open-file")) throw new ApiError(403, code, "거절");
                return { url: "/api/v1/file-tickets/t" };
            });
            expect(await openOrDownloadProjectFile("p", "결과/보고서.hwpx", null)).toBe("downloaded");
            expect(post).toHaveBeenLastCalledWith("/projects/p/files/ticket", { path: "결과/보고서.hwpx" });
            post.mockRestore();
        }
        expect(clicks).toEqual(Array(2).fill({ href: "/api/v1/file-tickets/t?download=true", download: "보고서.hwpx" }));
        const post = vi.spyOn(api, "post").mockResolvedValue({ url: "/api/v1/file-tickets/t" });
        await openOrDownloadProjectFile("p", "a.pdf", false);
        expect(post).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledWith("/projects/p/files/ticket", { path: "a.pdf" });
    });

    it("결과 불명·실행 실패는 내려받기로 덮지 않는다", async () => {
        for (const code of ["result_unknown", "open_failed"]) {
            vi.spyOn(api, "post").mockRejectedValue(new ApiError(409, code, "확인 필요"));
            await expect(openOrDownloadProjectFile("p", "a.hwpx", true)).rejects.toMatchObject({ code });
        }
        expect(clicks).toEqual([]);
    });

    it("암호화 연결은 본문을 받아 저장하고 실패를 알린다", async () => {
        transport.encrypted = true;
        const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:file");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
        vi.spyOn(api, "post").mockImplementation(async (path: string) => {
            if (path.endsWith("/open-file")) throw new ApiError(403, "local_open_unavailable", "거절");
            return { url: "/api/v1/file-tickets/t" };
        });
        transport.fetch.mockResolvedValue(new Response(new Uint8Array([1, 2])));
        expect(await openOrDownloadProjectFile("p", "결과/보고서.hwpx", true)).toBe("downloaded");
        expect(transport.fetch.mock.calls[0]![0]).toBe("/api/v1/file-tickets/t?download=true");
        expect(created).toHaveBeenCalledTimes(1);
        expect(clicks).toEqual([{ href: "blob:file", download: "보고서.hwpx" }]);
        transport.fetch.mockResolvedValue(new Response("x", { status: 500 }));
        await expect(openOrDownloadProjectFile("p", "a.hwpx", false)).rejects.toThrow("파일을 내려받지 못했습니다.");
        expect(clicks).toHaveLength(1);
    });
});
