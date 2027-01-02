# 구조와 책임

Grove는 단일 Rust crate 서버와 공용 웹앱/PWA로 구성된다.
기존 제품은 동작 참고 자료이며 런타임 서버 의존성이 아니다.
외부 공개 소스의 코드를 가져오면 해당 라이선스·고지 의무를 유지하고 Grove의 인증·승인·취소 경계에 맞춰 통합한다.

| 영역 | 책임과 근거 |
|---|---|
| 서버 조립 | `src/lib.rs`의 `App`과 `router` |
| 영속 상태 | `src/store.rs`의 SQLite·migration·`Db::call` |
| HTTP 경계 | `src/auth.rs`, `src/error.rs`, `src/idem.rs`, `src/web.rs` |
| 실행·복구 | `src/runner.rs`, `src/startup.rs`, `src/approvals.rs`, `src/tasks.rs` |
| 메인 대화(Canopy) | `src/main_chat.rs`, `web/app/components/MainChat.tsx`, `web/app/components/MainPeek.tsx` |
| Canopy의 동시 작업 폴더 | `src/work_copies.rs` |
| 대화 옆 패널 | `web/app/components/ui/SidePanel.tsx`, `web/app/components/ui/Controls.tsx`(`Workbench`) |
| 모델·CLI | `src/provider/`, `src/agent_auth.rs`, `src/history.rs` |
| 턴 한정 CLI MCP | `src/continuations/bridge.rs`, `src/provider/cli.rs` |
| 음성 입력 | `src/voice.rs`, `web/app/components/voice/` |
| 파일 경계 | `src/project_fs.rs`, `src/tools/`, `src/files.rs` |
| 암호화 전송 | `src/e2ee.rs`, `web/app/api/transport.ts` |
| 웹 화면·조회 투영 | `web/app/components/`, `web/app/state/store.ts` |
| 계약 생성 | `tests/integration/ts_bindings.rs`, `web/scripts/contract-metadata.mjs` |
| 빌드·배포 | `scripts/build.py`, `scripts/deploy_local.py`, `src/update.rs` |

## 데이터 흐름

HTTP 인증·Origin·호환성 검사 → 도메인 처리 → SQLite transaction → 상태·이벤트 commit → 응답과 구독자 알림.
웹은 API snapshot과 SSE 이벤트를 통해 서버 상태를 투영한다.
답변 중 임시 응답은 연결마다 전체 snapshot(`partial`)을 먼저 보내고, `partial=delta`로 연결한 클라이언트에는 그다음부터 변경분(`partial_delta`)만 보낸다. 만드는 쪽은 `src/events/partial_delta.rs`, 적용하는 쪽은 `web/app/state/partialDelta.ts`이며 `tests/fixtures/partial_delta.json`을 함께 시험한다.
프로젝트별로 열린 대화와 이어갈 대화는 데몬에 저장한다. 분할 배치, 테마·글자 크기, 알림, 키보드 설정은 기기별로 유지한다.
프로젝트 순서·정렬, 새 대화의 마지막 모델·추론·속도, 실행 중 보내기 방식, 최근 시간 범위, 전체 모델 보기는 데몬 설정이며 같은 데몬의 기기가 공유한다. 기기에는 첫 화면을 그릴 직전 값만 둔다. 데몬에 정한 값이 없을 때만 먼저 연결한 기기의 옛 값을 올린다. `evidence: src/settings.rs`, `evidence: web/app/state/sharedPrefs.ts`.
최초 설정은 데몬 값(계정 로그인·출력 스타일)을 처음 한 번만 묻고, 기기마다 테마와 `Enter로 보내기`만 묻는다. 터치 기기에는 `Enter로 보내기`를 묻지 않는다. `evidence: web/app/components/SetupWizard.tsx`.

기본 Codex 연결(`codex_cli`)은 데몬 계정에 설치된 `codex app-server`와 표준 입출력으로 연결한다. 자격은 CLI가 관리하며 Grove는 `item/agentMessage/delta`를 전달한다. 이전 `codex_oauth` 프로필은 ID와 Grove 이력을 유지한 채 CLI로 전환하고, 전환 이전의 CLI 스레드에 다시 붙지 않는다. CLI로 바뀐 프로필이 후보인 HTTP fallback은 비활성화한다. 새 app-server는 원격 플러그인 skill을 시작 뒤 비동기로 읽으므로, 같은 프로필·실행 위치에서 턴을 마친 app-server가 보고한 skill 개수까지 최대 1초 기다린 뒤 턴을 시작한다. 짧은 목록과 긴 목록이 번갈아 대화에 들어가 문맥이 늘어나는 것을 막는다. `evidence: src/provider/cli/codex.rs`, `src/provider/cli/codex_session.rs`, `src/models.rs`, `src/store.rs`.

Claude Code는 데몬 계정에 설치된 `claude`를 실행한다. 공식 CLI가 인증을 관리하며 Grove는 구독 인증을 강제하지 않는다. 등록 기기가 로그인을 시작하면 `claude auth login`의 공식 인증 링크를 보여 주고, 붙여 넣은 일회용 코드는 그 프로세스의 표준 입력으로만 전달한다. 링크·코드는 메모리에만 둔다. 인증을 마칠 때까지 기존 로그인을 쓰므로 Claude 로그인은 실행 중인 대화가 있어도 시작하고 그동안 새 턴도 막지 않는다. 로그인이 끝나면 그 전에 연 CLI 프로세스는 다음 턴에 재사용하지 않는다. Codex 로그인과 두 CLI의 로그아웃은 실행 중인 대화가 없을 때만 받는다. 재개가 가능하고 실행 설정이 같으면 열린 SDK JSONL 연결에 새 메시지만 보낸다. 연결이 만료되거나 실행 설정이 바뀌면 재개 가능한 CLI 세션 ID로 다시 연결한다. 턴 전용 MCP 연결은 각 턴에서 교체·해제하고, 취소·오류·서버 종료 때는 프로세스를 보존하지 않는다. 제목·요약은 별도 호출을 유지한다. `evidence: src/provider/cli/claude_session.rs`, `evidence: src/provider/cli/claude.rs`, `evidence: src/agent_auth.rs`.

CLI 계정 로그인 감시는 30분마다, 그리고 인증 상태 조회·Grove 로그인 완료·인증 오류로 실패한 실행 때 공식 CLI 상태를 확인한다. 만료 3일 전, 로그아웃, CLI는 로그인으로 보고하지만 실행이 인증 오류로 거절된 상태로 바뀔 때만 Grove 알림과 Web Push를 한 번 보내고 마지막 상태를 `agent_auth_alerts`에 남긴다. 직접 로그아웃은 알리지 않고, 연결을 모두 지운 계정의 기록은 지운다. 토큰 폐기처럼 미리 알 수 없는 거절은 실행 실패로만 감지한다. `evidence: src/agent_auth_watch.rs`, `evidence: src/runner.rs`.

음성 입력(`voice.enabled`)은 기본으로 꺼져 있고 서버 전체에 한 번만 켠다. 켜면 버전·크기·SHA-256을 고정한 `sherpa-onnx` 실행 파일과 SenseVoice Small 모델을 데이터 디렉터리의 `voice/`에 내려받고, 설정과 실제 파일을 비교해 재시작·실패 뒤에도 이어서 준비한다. 메모리를 아끼려고 상주 프로세스를 두지 않으며, 요청마다 실행하고 끝나면 내린다. 동시 실행은 하나다. 브라우저가 녹음을 16kHz mono WAV로 바꿔 보내고 서버는 이름 없는 임시 파일로만 넘긴다. 음성과 인식 결과는 DB·이벤트·로그에 남기지 않는다. 결과는 입력창에 붙이기만 하고 자동으로 보내지 않는다. 실행을 검증한 Linux x86_64에서만 설정을 보이며, 직접 준비한 폴더는 `GROVE_VOICE_DIR`로 지정한다. 모델은 FunAudioLLM(Alibaba)의 FunASR Model License 1.1을 따르므로 설정 도움말의 모델명·출처 표시를 유지한다. `evidence: src/voice.rs`, `evidence: tests/integration/voice.rs`, `evidence: web/e2e/voice-input.spec.ts`.

두 CLI의 사용자 질문은 턴 MCP의 `ask_user` 하나로 받아 기존 질문 창(`awaiting_input`)에 띄우고, 답이 올 때까지 같은 턴에서 기다린다. Codex 자체 `request_user_input`은 노출하지 않으며, 그래도 들어오는 요청은 같은 질문 창으로 처리한다. 답이 `QUESTION_WAIT` 안에 오지 않거나 턴이 끝나면 질문을 닫는다. Codex 기본 지침이 권하는 `request_user_input_async`는 질문 메시지의 `questions`를 같은 질문 창으로 띄우고 본문 목록은 숨긴다. 이 도구는 답을 기다리지 않으므로 Grove 턴을 열어 둔 채 답을 실행 중이면 `turn/steer`, Codex 턴이 끝났으면 같은 thread의 `turn/start`로 보낸다. `evidence: src/provider/cli/codex.rs`.

Claude Code의 `ScheduleWakeup`·`Cron*`·`PushNotification`은 대화형 세션 안에서만 실행돼 Grove의 `-p` 실행에서는 접수만 되므로 `--disallowedTools`로 숨긴다. 나중 확인은 `continue_later`, 알림은 Grove 턴 알림이 맡는다. `evidence: src/provider/cli.rs`.

사용량 화면의 tok/s는 같은 구간의 출력 토큰과 시간만 사용한다. Codex CLI는 `agentMessage`의 `contentTokenCount`와 `startedAtMs`·`completedAtMs`가 짝지어진 본문 생성 구간을 합산한다. Claude Code는 `result.duration_api_ms`를 사용하며, 재사용한 프로세스에선 직전 누적값을 뺀다. 시간 미보고 CLI·과거 기록에 전체 턴 시간을 대신 넣지 않는다. 저장된 입력 총량에는 캐시 읽기·쓰기가 포함되고, 화면은 새 입력과 캐시를 분리해서 표시한다. `evidence: src/provider/cli/codex.rs`, `evidence: src/provider/cli/claude_session.rs`, `evidence: src/usage/dashboard.rs`, `evidence: web/app/components/usage/dashboardModel.ts`.

외부 CLI는 같은 프로필·프로토콜·시스템 지침에서 Grove의 직전 응답까지 반영한 세션만 재개한다. 직전 Claude 턴이 사용자 중지·사용량 한도·서버 종료·출력 한도로 응답을 확정하지 못했어도, CLI가 응답을 시작한 뒤였고 그 턴의 종료 기록 외에 다른 기록이 끼지 않았으면 같은 세션을 재개하고 중단 사실을 새 입력 앞에 알린다. 중간에 다른 모델을 썼거나 반영 범위가 확인되지 않으면 새 CLI 세션을 시작하고 Grove 이력을 이번 요청과 구분해 전달한다. CLI 자체 세션 기록을 병합하지 않는다. `evidence: src/runner.rs`, `evidence: src/provider/cli.rs`.

메인 대화(화면 이름 Canopy)는 숨은 프로젝트 `main`의 대화 하나이며 모든 프로젝트에 일을 맡긴다. 도구 없이 요청마다 모델을 한 번만 부르고, 답 끝의 `grove-jobs` 블록으로 이어 갈 대화·새 대화·나누기를 정한다. 블록은 답변 확정과 같은 transaction에서 `main_jobs`로 접수하고 화면과 저장된 글에는 남기지 않는다. 한 가지 일이면 사용자의 말을 고치지 않고 그대로 전한다. 나누거나 앞선 대화에 기대는 말만 메인 모델이 대상(`about`)·할 일(`task`)·배경(`background`)으로 나눠 쓰고, 할 일에 대상의 낱말이 빠졌으면 서버가 `대상:` 줄을 앞에 붙이며, 문장마다 줄을 바꾸는 일은 서버가 한다. 후보 대화 찾기, 차례 기다리기, 진행·질문·답변 표시, 이어서 말하기(`POST /main/replies`), 끝난 답변 모으기(`main_answer` note)는 모델을 부르지 않는다. 메인 입력에는 프로젝트·후보 대화·최근 기록을 길이를 제한해 넣고, 맡긴 일의 답변은 첫 줄만 넣는다. 끝나지 않은 일에 이어지는 말은 블록의 `job`으로 그 일에 합친다. 시작 전이면 맡길 글에 덧붙이고, 실행 중이면 그 대화의 `steer`로 전달하며, 전달 전에 그 일이 잘 끝나면 `main_jobs.merged_into`를 비워 다음 일로 시작한다. 다른 프로젝트의 일은 동시에 시작한다. 같은 프로젝트의 별개 일은 블록의 `parallel`이 있으면 임시 작업 폴더에서 동시에 하고, 커밋·배포처럼 폴더 전체를 다루거나 앞선 일에 기대는 일은 차례로 한다. 재시작하면 시작한 적 없는 일만 이어서 시작하고, 실행 중이던 일은 일반 턴과 같이 중단으로 남긴다. 맡긴 일의 모델은 그 대화·프로젝트에서 쓰던 모델, 프로젝트 기본 모델, 사용자가 다른 대화에서 직접 보낼 때 마지막에 쓴 모델, 메인이 쓰는 연결의 기본 모델 순서로 정하고 메인에서 고른 모델은 넘기지 않는다. Claude Code는 기본 지침 대신 메인 지침만 보내고, Codex는 CLI 기본 지침을 함께 보낸다. `evidence: src/main_chat.rs`, `evidence: tests/integration/main_chat.rs`.

임시 작업 폴더(`work_copies`)는 원래 폴더에서 다른 대화가 일하는 동안 Canopy의 일에만 쓴다. `data/work-copies/<id>`에 커밋하지 않은 변경까지 복사한 detached worktree를 만들고, 시작 내용을 공통 조상으로 3-way merge한 결과를 원래 폴더에 커밋하지 않은 변경으로 적용한 뒤 지운다. 사용자의 index·브랜치·커밋은 바꾸지 않는다. 같은 파일을 고친 대화가 원래 폴더에서 일하는 동안과 차례로 하는 일이 도는 동안에는 합치기를 기다린다. 겹치면 원래 폴더를 그대로 두고 `GET /main`의 `held`로 물어 `resolve`·`discard`로 정리하며, 끝내지 못한 일도 복사본에만 남긴다. 합치기는 다시 해도 결과가 같아 재시작 뒤 이어서 한다. Git이 아니거나 첫 커밋이 없거나, 안에 다른 저장소가 있거나, 추적 파일 20,000개·1GiB, 미추적 200MiB를 넘거나, 이어 쓸 대화가 길면 만들지 않고 차례로 한다. 프로젝트마다 세 개까지 만든다. 사용자가 관리하는 워크스페이스(`worktrees`)와 별개이므로 단일 모드의 프로젝트에서도 쓰고 워크스페이스 목록에는 보이지 않는다. `evidence: src/work_copies.rs`, `evidence: tests/integration/main_parallel.rs`.

- **MUST** 서버에 전역적인 현재 프로젝트·대화 상태를 추가하지 않고 요청마다 실행 대상을 명시한다.
  - why: 여러 pane과 기기의 요청 대상이 서로 덮어써지면 안 된다.
  - ✅ `App`은 공용 자원을 보유하고 턴 요청은 `session_id`를 전달한다. `evidence: src/lib.rs:128`, `evidence: src/runner.rs:1276`.
- **MUST** 서버 상태 변경 뒤 UI 갱신은 도메인 이벤트와 조회 cache 무효화를 함께 연결한다.
  - why: API 성공만으로 다른 pane·기기의 화면이 갱신되지는 않는다.
  - ✅ `pairing.changed`와 `applyEvent`의 `invalidate("pairings")` 연결. `evidence: src/pairing.rs`, `evidence: web/app/state/store.ts`.
- **MUST** 완료 Push는 다른 등록 기기에서 15분 안에 화면 입력이 있으면 보내지 않고 버린다. 입력 시각은 서버 메모리에만 두며, 재시작 뒤에는 다음 입력부터 다시 판단한다.
  - why: PC에서 작업하는 동안 휴대폰에 알림이 쌓이지 않게 한다. 같은 기기의 입력은 그 기기의 알림을 막지 않는다.
  - ✅ 웹의 `watchDeviceActivity`가 `POST /presence`를 1분에 최대 한 번 보내고, 전달 직전에 `Presence::active_elsewhere`를 확인한다. `evidence: src/presence.rs`, `evidence: src/web_push/delivery.rs`, `evidence: web/app/state/deviceActivity.ts`.
