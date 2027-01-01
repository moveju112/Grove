import { useState } from "react";
import { Stack } from "@astryxdesign/core/Stack";
import { List as GroveList, ListItem as GroveListItem } from "@astryxdesign/core/List";
import { Text as GroveText } from "@astryxdesign/core/Text";
import { Button as GroveButton } from "../design/Button";
import { TextInput } from "../design/Fields";
import { ApiError, api } from "../api/client";
import type { MessageHitPage } from "../api/generated";
import { useQuery } from "../state/store";
import { useDebouncedValue } from "../state/useDebouncedValue";
import { LoadingBar } from "./LoadingScreen";
import { When } from "./When";
import { searchGlyph } from "./icons";
import { chatLayout } from "./chat-layout.stylex";

const PAGE = 30;

// 검색어가 없으면 내가 보낸 메시지를, 있으면 이 대화에서 일치한 질문·답변을 보여 주고 고른 메시지로 이동한다.
export function SessionFind({ sessionId, onPick }: { sessionId: string; onPick: (seq: number) => void }) {
    const [query, setQuery] = useState("");
    const q = useDebouncedValue(query.trim(), 250);
    return <Stack gap={2} data-testid="session-find">
        <TextInput type="search" size="sm" startIcon={searchGlyph} label="이 대화에서 찾기" isLabelHidden
            placeholder="이 대화에서 찾기" maxLength={200} value={query} onChange={setQuery} />
        <GroveList density="compact" edge="flush" hasDividers aria-label={q ? "찾은 메시지" : "내가 보낸 메시지"}>
            <FindPage sessionId={sessionId} q={q} offset={0} onPick={onPick} />
        </GroveList>
    </Stack>;
}

type PageProps = { sessionId: string; q: string; offset: number; onPick: (seq: number) => void };

function FindMore(p: PageProps) {
    const [expanded, setExpanded] = useState(false);
    return expanded ? <FindPage {...p} />
        : <GroveListItem label={<GroveButton variant="secondary" onClick={() => setExpanded(true)}>더 보기</GroveButton>} />;
}

function FindPage(p: PageProps) {
    const qs = new URLSearchParams({ q: p.q, limit: String(PAGE), offset: String(p.offset) });
    const page = useQuery<MessageHitPage>(`find:${p.sessionId}:${qs}`,
        () => api.getContract("MessageHitPage", `/sessions/${p.sessionId}/find?${qs}`, { requires: ["session_find_v1"] }),
        { keepPreviousData: true, scope: `find:${p.sessionId}:${p.offset}` });
    const next = p.offset + PAGE;
    return <>
        {page.loading && <LoadingBar label={p.q ? "찾는 중…" : "메시지 불러오는 중…"} />}
        {page.error && <GroveListItem label={<GroveText color="error" role="alert">
            {page.error instanceof ApiError ? page.error.message : "메시지를 불러오지 못했어요."}
            {" "}<GroveButton type="button" appearance="link" onClick={page.reload}>다시 확인</GroveButton>
        </GroveText>} />}
        {(!page.error || !page.isPreviousData) && (page.data?.items ?? []).map((hit) => (
            <GroveListItem key={hit.seq} data-testid="find-hit" onClick={() => p.onPick(hit.seq)}
                label={<GroveText maxLines={2} hasTruncateTooltip={false} xstyle={chatLayout.historyText}>{hit.snippet}</GroveText>}
                description={<GroveText type="supporting" color="secondary" hasTabularNumbers>
                    {p.q && (hit.role === "user" ? "나 · " : "답변 · ")}<When at={hit.created_at} part="datetime" titlePart="datetime" />
                </GroveText>} />
        ))}
        {!page.isPreviousData && page.data && page.data.total > next && <FindMore key={p.q} {...p} offset={next} />}
        {!page.loading && !page.error && p.offset === 0 && page.data?.total === 0 && <GroveListItem
            label={<GroveText color="secondary">{p.q ? "찾은 메시지가 없어요." : "아직 보낸 메시지가 없어요."}</GroveText>} />}
    </>;
}
