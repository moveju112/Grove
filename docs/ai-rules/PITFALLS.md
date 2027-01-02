# 혼동하기 쉬운 계약

## 실행 migration 위치 혼동

Symptom: `migration/`에 SQL 파일을 추가하고 schema 갱신이 끝났다고 판단한다.
Cause: 설계 문서 디렉터리와 `MIGRATIONS` 실행 배열을 혼동했다.
Fix: [DB_RULES.md](DB_RULES.md)의 실행 위치·migration 보존 기준을 따른다.
근거: `evidence: src/store.rs`.

## 일부 검사만 실행

Symptom: `--rust pairing --rust access`로 두 대상을 실행했다고 보고한다.
Cause: 같은 argparse 옵션을 재지정해 앞 목록이 대체된다.
Fix: `--rust pairing access`처럼 한 옵션 뒤에 대상을 모은다. [CODING_RULES.md](CODING_RULES.md) 참조.
근거: `evidence: scripts/build.py:522`.

## 시험 파일을 찾지 못함

Symptom: `No test files found, exiting with code 1`
Cause: 파일 경로나 확장자가 Vitest의 선택 범위와 다르다.
Fix: `app/**/*.test.ts` 또는 `app/**/*.test.tsx`로 작성하고 실행 대상 경로를 확인한다. JSX 시험은 `.test.tsx`로 작성한다.
근거: `evidence: web/vite.config.ts`.

## 타입만 맞고 런타임 계약은 불일치

Symptom: `서버 응답이` 포함된 `invalid_response` 오류가 발생한다.
Cause: Rust 계약·생성 TypeScript·metadata 중 일부만 갱신했다.
Fix: [RESPONSE_KEYS.md](RESPONSE_KEYS.md)의 갱신 경로를 따른다.
근거: `evidence: web/app/api/validation.ts`.

## 기능 접수를 완료로 오해

Symptom: `unknown`을 자동 재실행하거나 `deferred` 업데이트를 적용 완료로 보고한다.
Cause: 접수와 외부 부작용 확정·release 전환을 같은 상태로 취급했다.
Fix: 결과 불명은 [DB_RULES.md](DB_RULES.md)·[ENUM_CODES.md](ENUM_CODES.md), 업데이트 전환은 [DEPLOY.md](DEPLOY.md)를 따른다.
근거: `evidence: src/runner.rs:365`, `evidence: src/update.rs:754`.

## 무관한 Astryx 컴포넌트의 여백이 바뀜

Symptom: 앱 StyleX 스타일 하나를 추가했더니 다른 화면의 Astryx 컴포넌트 높이·여백이 바뀐다.
Cause: StyleX는 속성·값이 같으면 같은 원자 클래스를 만든다. 앱의 선언이 Astryx dist CSS와 같은 클래스가 되면 더 강한 앱 레이어에서 다시 정의되어 Astryx 규칙과 테마의 순서를 뒤집는다.
Fix: 앱 클래스는 `vite.config.ts`의 `classNamePrefix`로 Astryx와 갈라 둔다. 이 값을 지우지 않는다.
근거: `evidence: web/vite.config.ts`.

## 호출부의 여백·테두리가 자체 부품에 먹지 않음

Symptom: `web/app/ui/` 부품에 `xstyle`로 `padding`이나 `paddingInline`을 줬는데 그대로다.
Cause: StyleX는 선언 순서와 무관하게 `paddingInlineStart`가 `paddingInline`을, `paddingInline`이 `padding`을 이긴다.
Fix: 부품은 가장 넓은 속성으로 기본값을 정하고, 양끝이 다르면 `paddingInline: "var(--cell-start) var(--cell-end)"`처럼 변수로 나눈다. 디자인 CSS가 바꿔야 하는 크기는 인라인 `style`이 아닌 클래스로 정한다.
근거: `evidence: web/app/ui/Table.tsx`, `evidence: web/app/ui/Layout.tsx`.

## Claude Code 코드 모드의 실행 중 도구가 보이지 않음

Symptom: 명령이 몇 분째 도는데 화면에는 `마지막 활동 N분 전`만 보이고, 내부 `Bash` 기록은 끝난 뒤 한꺼번에 나타난다.
Cause: 코드 모드(`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`)의 CLI는 `REPL`·`Poll` 호출을 stream-json에 내보내지 않는다. `stop_reason: "tool_use"`로 끝난 메시지 뒤 다음 `message_start`까지 출력이 없고, 내부 명령의 tool_use·tool_result는 스크립트가 끝난 뒤 함께 온다.
Fix: 활동 목록에 가짜 항목을 넣지 않고 `ModelOutput::unreported_tool`과 `LiveTools::Unreported`로 대기만 표시한다. 어떤 명령인지는 CLI가 보내지 않아 알 수 없다.
근거: `evidence: src/provider/cli.rs`, `evidence: src/runner.rs`, `evidence: tests/integration/real_cli.rs`.

## Codex 응답에 앱 지시문이 그대로 보임

Symptom: 진행 설명이나 답변에 `::browser-complete{title="…"}`가 글로 나온다.
Cause: Codex 플러그인(`unified-computer-use`)이 Codex 앱 화면용 신호를 독립된 진행 메시지로 보내게 한다. Grove에는 대응하는 화면이 없다.
Fix: 지시문 한 줄만 담은 `agentMessage`는 본문·진행 설명에서 제외한다(`client_directive`). 글과 섞인 `::` 줄은 본문으로 둔다.
근거: `evidence: src/provider/cli/codex.rs`.

## Claude Code가 작업 중 질문에 보낸 답이 보이지 않음

Symptom: 합치기로 보낸 질문에 답이 없고 도구 실행만 이어진다. 순정 Claude Code에서는 같은 자리에 `· summary` 줄이 보인다.
Cause: 모델은 작업 중 알림을 일반 글이 아니라 thinking 블록으로 보내고, CLI가 확정 `assistant` 이벤트의 `narration_block_indexes`에 그 위치를 적는다. thinking을 모두 추론으로 세면 이 글이 버려진다.
Fix: 표시된 블록만 본문 조각으로 넘겨 진행 설명에 보인다(`claude_narration`). 스트림 delta에는 표시가 없으므로 확정 이벤트에서만 내보내고, 표시 없는 thinking 글은 그대로 숨긴다.
근거: `evidence: src/provider/cli.rs`, `evidence: tests/fixtures/claude_session.py`.

## 답변 표의 한 줄이 표 전체 열을 밀어냄

Symptom: 3열 표가 화면 절반 폭으로 좁아져 글자가 세로로 쪼개지고, 한 줄만 7칸으로 갈라지며 백틱이 글자로 보인다.
Cause: 칸 안의 `\|`(글자 `|`)를 칸 구분으로 나눴고, 줄마다 나온 칸을 그대로 그려 가장 긴 줄이 표의 열 수를 정했다.
Fix: `splitCells`가 `\|`를 글자로 남기고, `cells`가 본문 줄을 머리글 칸 수에 맞춘다. 넘치는 칸은 버리지 않고 마지막 칸에 잇는다.
근거: `evidence: web/app/state/markdown.ts`, `evidence: web/app/state/markdown.test.ts`.

## 답변 표의 긴 이름이 옆 열을 눌러 글자가 세로로 쪼개짐

Symptom: 긴 파일 링크가 있는 열이 화면을 거의 다 차지하고, 옆 열의 인라인 코드가 몇 글자씩 세로로 끊긴다.
Cause: 자동 열 폭은 열마다 끊을 수 없는 가장 긴 글자 폭을 먼저 보장한다. `overflow-wrap: break-word`는 이 최소 폭을 줄이지 않고, `anywhere`나 `word-break: break-word`는 한 글자까지 줄여 짧은 단어도 끊는다.
Fix: CSS 줄바꿈 값을 바꾸지 말고 `cellBreaks`가 긴 이름의 경계에 `<wbr>`을 넣게 한다. 표 안의 새 글자 표시도 `breakable`을 거친다.
근거: `evidence: web/app/state/markdown.ts`, `evidence: web/e2e/chat-ui-details.spec.ts`.

## 백틱 두 개로 감싼 코드가 백틱 글자로 보임

Symptom: `` `{3,}|~{3,} ``처럼 백틱이 든 코드를 쓰면 바깥 백틱이 글자로 남고 코드 범위가 뒤바뀐다.
Cause: 인라인 코드를 백틱 한 개짜리 구간으로만 읽었다.
Fix: 여는 백틱과 같은 개수의 백틱에서만 닫고, 짝이 없는 백틱 묶음은 통째로 글자로 둔다(`parseInline`).
근거: `evidence: web/app/state/markdown.ts`, `evidence: web/app/state/markdown.test.ts`.
