import { ApiError, api, newKey } from "./client";
import { connection, transportFetch } from "./transport";

const requires = ["local_file_open_v1"];

/// 서버 PC의 로컬 브라우저에서만 기본 앱으로 연다. 다른 기기는 `local_open_unavailable`로 거절된다.
export const openLocalFile = (projectId: string, path: string, key: string) =>
    api.post<{ launched: boolean }>(`/projects/${encodeURIComponent(projectId)}/open-file`, { path }, { requires, key });

/// 파일 티켓으로 내려받는다. 암호화 연결은 브라우저가 직접 받을 수 없으므로 본문을 받아 저장한다.
export async function downloadTicket(url: string, name: string): Promise<void> {
    const link = document.createElement("a");
    link.download = name;
    if (!connection()) {
        link.href = `${url}?download=true`;
        link.click();
        return;
    }
    const response = await transportFetch(`${url}?download=true`, { signal: AbortSignal.timeout(300_000) });
    if (!response.ok) throw new Error("파일을 내려받지 못했습니다.");
    const objectUrl = URL.createObjectURL(await response.blob());
    link.href = objectUrl;
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export async function downloadProjectFile(projectId: string, path: string): Promise<void> {
    const ticket = await api.post<{ url: string }>(`/projects/${encodeURIComponent(projectId)}/files/ticket`, { path });
    await downloadTicket(ticket.url, path.split("/").pop() || "download");
}

/// 서버 PC에서는 기본 앱으로 열고, 그 밖의 기기·실행 파일·기능 없는 서버에서는 내려받는다.
export async function openOrDownloadProjectFile(projectId: string, path: string, localOpen: boolean | null): Promise<"opened" | "downloaded"> {
    if (localOpen !== false) {
        try {
            await openLocalFile(projectId, path, newKey());
            return "opened";
        } catch (e) {
            if (!(e instanceof ApiError && ["local_open_unavailable", "capability_missing"].includes(e.code))) throw e;
        }
    }
    await downloadProjectFile(projectId, path);
    return "downloaded";
}
