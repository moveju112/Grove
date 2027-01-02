import { expect, test } from "vitest";
import { requestTitle } from "./ChangesPanel";

test("요청 제목은 첫 글 줄을 쓰고 이어 하기·첨부만 보낸 요청을 구분한다", () => {
    expect(requestTitle("t", { prompt: "\n  첫 줄  \n둘째 줄", requested_at: 1 } as never)).toBe("첫 줄");
    expect(requestTitle("t", { requested_at: 1 } as never)).toBe("이어서 진행한 요청");
    expect(requestTitle("t", { prompt: "", requested_at: 1 } as never)).toBe("글 없이 보낸 요청");
    expect(requestTitle(null)).toBe("직접 실행한 도구");
});
