# Grove — 독립 Rust 제품 전환 상세 TODO

## 0. 목적과 이 문서의 사용법

목표는 **하나의 Rust 서버·에이전트 런타임 + PC·Android·웹에서 사용하는 하나의 공용 웹앱/PWA**다.
네이티브 PC·Android 셸은 기본 출시 구성에서 제외하고, 실제 요구 기능이 웹 플랫폼으로 충족되지 않을 때만 비교 검증 후 추가한다.
서버와 데몬은 같은 실행 파일의 실행 방식이며, PC는 로컬/원격 서버 모두 지원하고 Android/Web은 서버에 접속한다.
이전 서버와 기존 엔진의 제품·소유권·설정·수명 경계를 제거하고 하나의 독립 제품으로 재설계한다.
세션·모델·도구·저장 등 책임별 내부 모듈 경계는 유지하지만 기존 제품별 디렉터리/어댑터 경계를 재현하지 않는다.
별도 마이크로서비스, 메시지 브로커, 엔진용 내부 RPC는 만들지 않는다.
앞으로 기존 엔진·이전 서버의 업데이트를 받거나 추적·병합하지 않는다. 고정한 원본은 기능 조사와 일회성 데이터 이관의 참고 자료로만 사용한다.
사용자 요청에 따른 최신 엔진 기능의 일회성 추가 조사는 §1.1과 §15.1의 별도 고정 SHA를 기준으로 한다. 기존 조사 기준·기본 에이전트 원문을 교체하거나 upstream 추적을 재개하는 것은 아니다.
제품명은 **Grove(그로브)**로 확정했다. 요청한 작업 디렉터리 `<원본 저장소>`는 유지한다.

개발 진행 중이다. 체크박스는 해당 항목의 전체 완료 조건을 충족했을 때만 표시하며, 초기 기반 구현을 기능 전체 완료로 간주하지 않는다.
기존 제품 소스·서비스·데이터는 변경하지 않으며, 운영 배포와 유료 모델 호출은 별도 승인 없이 하지 않는다.

### 사용자 흐름별 개발·검증 주기

작은 TODO 순번이 아니라 하나의 사용자 흐름과 완료 조건으로 묶는다. 필요한 핵심 검증은 즉시 수행하되, 무거운 통합 검증과 산출물 생성은 해당 흐름의 완료 경계로 모은다.
테스트를 생략하거나 모든 검증을 개발 마지막까지 미루는 원칙은 아니다.

| 시점 | 실행 범위 |
|---|---|
| 구현 중 핵심 동작 변경 후 | 해당 단위·회귀 시험, 필요한 타입 검사와 현재 개발 플랫폼의 증분 컴파일. 버그는 가능하면 집중 회귀 시험의 실패를 먼저 확인한 뒤 수정·통과를 검증한다. |
| 사용자 흐름의 완료 조건 충족 시 | 영향받은 통합·브라우저 회귀와 서버·UI·복구 경계를 함께 검증한다. 필요한 웹 bundle은 동일 입력으로 한 번 빌드해 검사에 재사용한다. |
| 산출물이 필요한 묶음 끝 또는 배포 후보 확정 시 | 승인된 변경 target의 release 빌드·패키징·무결성·산출물 실행 검증을 한 번씩 수행한다. 개별 기능마다 세 플랫폼 후보를 반복 생성하지 않는다. |

- 묶음의 범위는 사용자 흐름·계약·완료 조건으로 정한다. TODO 개수나 호출 수 할당량을 두지 않으며 무관한 개선은 현재 묶음에 끼워 넣지 않는다.
- 인증·권한·DB migration·파일 안전·복구·플랫폼 전용 코드 변경은 핵심 회귀와 해당 플랫폼 검사를 즉시 수행한다. 위험한 경계를 묶음 끝까지 미루지 않는다.
- 통과한 검사는 관련 소스·설정·의존성·runtime·fixture가 동일할 때 재사용한다. 변경되거나 실패한 범위만 다시 검사하되, 저장소의 필수 검사와 최종 통합·출시 조건은 생략하지 않는다.
- 소스 격리는 유지하면서 target/profile별 빌드 cache와 안정된 toolchain 경로·설정을 재사용한다. 기능마다 임시 경로·링커 경로·플래그를 불필요하게 바꿔 의존성 재컴파일을 유발하지 않으며, 다른 작업이나 실행 중 서비스의 공유 의존성 트리를 교체하지 않는다.
- 무거운 컴파일과 DB·브라우저 시험을 무조건 동시에 실행하지 않는다. CPU·RAM·I/O 예산에 맞춰 순차 또는 제한된 병렬 실행을 선택한다.
- 기능별 집중 검증과 묶음 통합 검증의 완료 상태를 구분한다. 필요한 통합·플랫폼 검증이 남았으면 해당 전체 TODO를 완료 표시하지 않는다.
- 문서만 변경한 작업은 관련 문서·diff·일관성을 검사하고 제품 빌드나 E2E를 실행하지 않는다. 이 주기는 기존 배포·설치·runtime reload·유료 모델 호출의 승인 범위를 확대하지 않는다.

#### 묶음 실행과 환각·회귀 방지

1. 묶음 시작에 사용자 흐름과 관련 TODO·서버·UI·복구 경계, 입출력·상태/오류·완료 조건·검사 대상을 대화에서 짧게 정한다. 별도 계획서나 변경 없는 계약을 다시 쓰지 않는다.
2. 알려진 TODO ID·텍스트는 좁은 `grep`, 선언·관계는 `code_graph`로 위치를 먼저 좁히고 필요한 본문만 독립적인 정의·호출부·시험과 한 호출이나 병렬 묶음으로 읽는다. 긴 TODO·전체 파일을 더 많이 읽어 배치를 늘리지 않으며 실제 반환 범위만 근거로 삼는다. 앞 결과가 필요한 조사는 순차로 하고 변하지 않은 정의·계약·검사 결과는 재사용하며 변경·미확인 범위만 보충한다. 같은 출력·계획을 반복 복제하지 않는다.
3. 충분한 근거를 확보한 관련 변경은 한 편집 묶음으로 완성하고 핵심 회귀를 확인한다. 모르는 API·동작을 추측하거나 이전 성공을 새 입력의 성공으로 간주하지 않는다. 비필수 개선으로 범위를 늘리지 않되 요청 동작을 깨뜨리는 결함·보안·데이터 손상·권한 문제는 즉시 해결한다.
4. 묶음 끝에는 기존 선택 실행기로 영향받는 통합·브라우저 검사를 모으고 검사 산출물이 변경본인지 확인한다. 실패·입력 변경 범위만 재검사하며 필요한 검증 전에는 전체 완료를 보고하거나 체크하지 않는다. 문서·진행 보고는 실제 완료·중요 발견·blocker 중심으로 합치고, 완료 항목·커밋·토큰 수를 생산성으로 보고하지 않는다.
5. 기능 경계에 현재 목표·확정 계약·소유 변경·통과 검사의 입력과 범위·실패/미실행·다음 행동만 대화에 짧게 보존하고 지원되는 런타임 문맥 압축을 사용한다. 지원되지 않으면 한계를 밝히며 임의 세션 파일 수정·재시작으로 대신하지 않는다. 파일에 지침을 적은 사실과 실제 압축 적용을 구분하며 근거를 지우거나 만들어 내지 않는다. 별도 보고서 파일은 추가하지 않는다.

- 이미 반복되는 요청·응답 읽기·검증·실패 UI는 계약과 부작용이 맞는 기존 helper를 재사용한다. 실제 중복이 확인된 부분만 작은 공용 helper로 추출하고, 도메인별 권한·식별자·revision·불명 결과 검사는 유지한다. 속도 개선을 명목으로 새 범용 프레임워크를 만들지 않는다.
- 서버 시작·인증·DB 준비의 반복 코드는 공용 fixture로 모으되, 시험별 DB·토큰·프로젝트·프로세스 소유권은 격리한다. 초기화된 DB template을 재사용한다면 시험 전용 고정 입력의 읽기 전용 원본에서 독립 사본을 만들고, migration·최초 초기화 시험은 신규 빈 DB 경로를 별도로 검증한다.
- cache는 존재 여부가 아니라 실제 재사용 여부를 확인한다. 임시 snapshot마다 달라지는 compiler/linker wrapper 경로를 피하고, toolchain·lockfile·target·profile·플래그·wrapper 내용이 같을 때만 호환 cache를 재사용한다. 소스 격리나 다른 작업의 안전을 포기하지 않는다.
- 프롬프트·모델·effort·도구 선언의 기준 동작과 안전 검증은 속도 개선과 분리한다. 실제 비교에서 품질 개선이 확인되기 전에는 baseline을 유지하며, 시험 격리나 권한·저장·복구 검사를 생략해 시간을 줄이지 않는다.
- 효과는 기존 실행 로그와 진행 기록에서 구현/조사·컴파일·시험 본체·서버 준비·재검사·패키징을 구분해 비교한다. 미계측 시간을 순수 개발 시간으로 단정하거나 예상 절감량을 실측처럼 보고하지 않는다. 공통화·cache 최적화는 작은 변경으로 검증한 뒤 적용하고, 실패·누락·회귀가 늘면 해당 최적화를 재검토하고 기존 검증 경로를 유지한다.

### 범위와 기본 결정

| 항목 | 방향 |
|---|---|
| 새 작업 경로 | `<원본 저장소>` |
| 새 제품명 | Grove(그로브); 기존 제품·이전 서버·기존 엔진과 별도 브랜드·버전 체계 |
| 원본 참조 경로 | `<기존 제품 원본>` |
| 조사 기준 원본 HEAD | `73416e27c452a9285611bf7fc33290e6d3b7cbec` |
| 원본 선언 버전 | 기존 제품 `1.0.0-rc.7`, 이전 서버 `0.11.4`, 기존 엔진 `1.4.1` |
| 서버 | Rust 단일 실행 파일, Linux x86_64/ARM64와 Windows x64 |
| UI | 공용 TypeScript 웹 UI, 현재 UX를 참고하되 React Native/Expo 구조를 그대로 이식하지 않음 |
| PC 앱 | Windows/Linux의 지원 브라우저 또는 설치형 PWA; 로컬 실행이 필요할 때 Rust 서버만 별도 설치 |
| Android | 같은 PWA를 홈 화면에 설치하거나 브라우저로 사용; 기본 APK 없음 |
| 웹 | TypeScript + React + React Router Framework SPA 모드 + Vite를 우선 검증해 정적 배포; 별도 Node 운영 서버 없음 |
| 저장 | SQLite 중심, 첨부파일·대용량 로그는 파일, 비밀정보는 별도 보호 |
| 통신 | 로컬/원격 공통 버전 프로토콜, 요청과 스트리밍 이벤트 |
| 모델 실행 | Rust 내부 provider 어댑터; Node 기존 엔진을 호출하는 래퍼를 최종 구조로 삼지 않음 |
| 외부 프로세스 | 셸, Git, MCP, 브라우저, 선택적 미디어/추론 도구는 허용하되 소유권·종료 관리 |
| 전환 | 독립 개발·검증 후 한 번의 최종 전환, 기존 구현과 데이터는 복구용으로 보존 |
| 기본 기능 정책 | 현재 사용자 기능 유지. 삭제·보류는 명시적인 결정 없이는 하지 않음 |
| upstream 정책 | 기존 엔진·이전 서버 업데이트·자동 동기화·패치 추적·런타임 의존성 없음 |
| 구제품 호환 | 일회성 데이터 import만 제공; 구클라이언트/프로토콜/플러그인 ABI의 지속 호환은 비목표 |
| 유지보수 소유권 | 모델 API 변화·보안 수정·OS 대응·회귀 해결은 새 제품이 직접 책임짐 |
| 기본 빌드·배포 | Windows/Linux 서버 target + 공용 웹/PWA 산출물; UI 변경만으로 PC 셸·APK를 빌드하지 않음 |
| 네이티브 셸 조건 | PWA 실제 기기 시험에서 필수 기능 미충족 확인 시에만 Tauri PC 또는 Android 셸을 검토 |
| 비목표 | iOS/macOS 출시, 범용 플러그인 마켓, 멀티테넌트 SaaS, 분산 에이전트 클러스터, 자체 업데이트 서버·릴레이 인프라 신규 개발 |

### 서버·웹앱 프레임워크와 기능 확장

프레임워크를 전혀 쓰지 않는 것이 목표는 아니다. HTTP·WebSocket·라우팅·화면 수명 같은 공통 기반은 검증된 구성요소를 사용하고 Grove 고유 동작만 직접 구현한다.
아래는 공식 문서로 적합성을 확인한 우선 후보이며, 실제 플랫폼·기능·빌드 예산을 검증한 뒤 버전을 고정한다. 현재 설치나 성능 비교는 수행하지 않았다.

| 계층 | 우선 후보 | 책임과 제한 |
|---|---|---|
| 서버 HTTP/WebSocket | Axum | 라우팅·입력 추출·응답·WebSocket 연결; 세션/에이전트 규칙을 handler 안에 몰아넣지 않음 |
| 비동기 실행 | Tokio | 네트워크·작업 수명·취소; CPU 연산·blocking I/O는 별도 실행 경로 |
| 서버 공통 처리 | Tower / tower-http의 필요한 기능 | 인증 진입점·요청 제한·timeout·trace 등; 필요한 feature만 활성화 |
| UI | React + TypeScript | 대화·분할·설정 component; 서버의 실행 상태와 UI 표시 상태 구분 |
| 웹앱 프레임워크 | React Router Framework 모드, `ssr: false` | route module·타입·code splitting·client data 처리; 배포는 정적 SPA |
| 개발·번들링 | Vite | 개발 서버·HMR·정적 산출물 생성; 운영용 앱 서버가 아님 |
| PWA | Web App Manifest·service worker·Push API와 검증한 최소 도구 | 설치·cache·업데이트·알림은 React Router가 자동 완성하지 않으므로 별도 구현·시험 |

React는 UI 라이브러리, Vite는 빌드 도구다. 둘만 채택했다고 라우팅·데이터 수명·PWA가 해결되는 것은 아니다.
React Router SPA 모드는 런타임 SSR 서버를 만들지 않지만 build-time root rendering은 수행한다. 브라우저 전용 API는 초기 렌더에서 실행하지 않고 사용자 데이터·비밀정보를 build-time loader에 넣지 않는다.
개발/빌드에는 Node 생태계 도구가 필요하지만 최종 사용자에게 Node 서버 설치를 요구하지 않는다.
Next.js도 정적 export가 가능하지만 Grove에는 Rust 서버가 이미 있고 SSR/server actions가 현재 필수가 아니므로 초기 후보를 추가 확대하지 않는다.

확장 방식은 **단일 서버 내부의 기능 모듈**이다. provider·sessions·workflows·files·settings 같은 책임별 모듈이 공개 계약을 통해 연결된다.
새 기능은 공용 계약·권한·domain 동작·저장 migration·API·UI·시험의 해당 부분을 추가한다.
동적 플러그인 프레임워크·대형 DI container·microservice·내부 HTTP 호출을 미리 만들지 않는다.
DB·provider·프로세스 같은 실제 외부 경계만 작은 interface로 분리하고 함수마다 추상 계층을 만들지 않는다.
UI는 route별로 코드를 나누되, 복수 프로젝트 pane의 대상과 stream을 URL 하나의 현재 프로젝트 상태에 종속시키지 않는다.
HTTP middleware만으로 WebSocket 메시지별 권한·출력 backpressure가 보장된다고 가정하지 않는다.

공식 근거:
- Axum routing/state/middleware: https://docs.rs/axum/latest/axum/
- Axum WebSocket: https://docs.rs/axum/latest/axum/extract/ws/index.html
- Tower middleware/feature 구성: https://docs.rs/tower/latest/tower/
- React의 프레임워크 안내: https://react.dev/learn/creating-a-react-app
- React Router 모드와 SPA 배포: https://reactrouter.com/start/modes , https://reactrouter.com/how-to/spa
- Vite 역할과 정적 빌드: https://vite.dev/guide/

- [x] FRAME-001 Axum/Tokio/Tower의 호환 버전·MSRV·필요 feature·라이선스를 확인하고 지원 OS/ARM64에서 버전을 고정한다. 검증: Axum 0.8/Tokio/tower-http 0.6, MSRV `rust-version = "1.93"`·`rust-toolchain.toml` 고정, `Cargo.lock`, feature 최소(Cargo.toml), 라이선스 전부 허용(`scripts/check_licenses.py`: linux/windows × x64/arm64), linux-arm64·windows-x64 release 빌드 성공.
- [ ] FRAME-002 Axum handler는 입력/권한 문맥/응답 변환에 집중시키고 session·agent·tool 규칙은 framework 비의존 domain 모듈에 둔다.
- [x] FRAME-003 router 조합·명시적인 shared state·공통 오류·종료/취소 경로를 만들고 거대한 전역 mutable state를 피한다. 검증: `src/lib.rs::router`·`App`·`src/error.rs`·`src/server.rs` 종료 경로, `tests/integration/api.rs::shutdown_rejects_new_mutations`.
- [ ] FRAME-004 인증·origin·body 크기·concurrency·timeout·trace middleware의 순서와 streaming 예외를 시험한다.
- [ ] FRAME-005 WebSocket upgrade 인증과 메시지별 host/project/session 권한·메시지 크기·queue 한도·재접속을 각각 검증한다.
- [ ] FRAME-006 transport timeout을 작업 취소로 오인하지 않고 mutation에 포괄적 자동 retry middleware를 적용하지 않는다.
- [ ] FRAME-007 React/React Router/Vite의 호환 버전·지원 브라우저·build-time 의존성을 고정하고 순수 정적 산출물을 검증한다.
- [ ] FRAME-008 clientLoader/clientAction과 공용 API client를 연결하고 중복 서버 cache·무효화·재접속 구현을 만들지 않는다.
- [ ] FRAME-009 서버 상태 cache·기기별 UI 상태·초안·영속 서버 상태의 소유자를 정의하고 WebSocket event와 route 재조회가 충돌하지 않게 한다.
- [ ] FRAME-010 route error boundary·pending state·취소·lazy loading을 구현하고 route 이동이 다른 pane 작업을 중단하지 않게 한다.
- [ ] FRAME-011 PWA cache와 route bundle code splitting의 구버전 청크 누락·오프라인·업데이트 충돌을 검증한다.
- [ ] FRAME-012 작은 첫 실제 기능 흐름으로 인증·stream·DB·UI·복구를 검증하고 framework 포함 cold/warm build·설치 크기·RAM을 측정한다.
- [ ] FRAME-013 후속 기존 계획 기능 하나를 추가해 관련 모듈과 계약만 바꾸는지 확인하고, 확장성 시연용 불필요한 기능은 만들지 않는다.

### 확정된 핵심 사용자 경험

다음은 사용자가 실제로 자주 사용했다고 확인했거나 이번 계획에서 승인한 기능이다. 조사 후보가 아니라 첫 전환 필수 범위다.

| 우선 기능 | Grove에서 유지·개선할 동작 | 상세 작업 |
|---|---|---|
| 워크플로우 기본 에이전트 | 기존 역할·지침·실행 품질을 보존하고 바로 사용; 사용자 편집 보존·기본값 비교/복원 | AGENT, EVAL |
| 최근 탭 | 프로젝트를 넘나드는 최근 작업, 고정, 상태 필터, 마지막 위치·초안 복원 | RECENT, UI |
| 단일 워크스페이스 | 프로젝트마다 기본 작업공간 하나; 중간 생성 단계 없이 작업 시작 | PROJECT |
| 프로젝트 간 분할 | 같은 창에서 서로 다른 프로젝트의 대화·파일·터미널을 좌우/위아래 배치 | LAYOUT |
| 설정 개선 | 목적별 5개 메뉴, 검색, 적용 범위, 고급 항목 접기, 실제 저장 상태 표시 | SETTINGS |
| 기기 간 이어하기 | PC·폰에서 같은 서버 작업에 접근; 초안 충돌 보호, 기기별 화면 배치 | RECENT, LAYOUT, NET |

선택한 Grove 아이콘 방향은 세 개의 싹/줄기 모티프다. 생성 이미지는 시안이며, 최종 벡터·소형 아이콘·상표 검증 완료로 취급하지 않는다.

### 필수 작업과 후보 작업

아래 분류가 상세 TODO의 명령형 표현보다 우선한다.
상세 목록은 기능 누락을 찾는 카탈로그이며, 모든 항목을 무조건 구현하는 주문서가 아니다.
현재 사용자 기능은 기본 유지하되, upstream에 존재한다는 이유만으로 새로운 기능을 추가하지 않는다.

| 분류 | 포함 기준 | 구현 착수·전환 조건 |
|---|---|---|
| 필수 기반 | 단일 런타임, 공용 UI/계약, 영속성, 권한, 복구, 지원 플랫폼, 빌드·업데이트 | 관찰 가능한 완료 조건 충족 |
| 유지 기능 | 현재 제품에서 노출되거나 사용 중임이 확인된 기능 | 원본 동작·실패 경로와 대조 후 구현 |
| 조사 후보 | upstream에만 있거나 실제 노출 여부가 미확인인 기능 | 우선 조사만 수행; 유지 필요성이 확인되면 승격 |
| 선택 기능 | 로컬 모델·브라우저 등 비용이 큰 비기본 기능 | 유지 대상이면 제공하되 기본 설치·상주에서 분리 |
| 제외·보류 | 사용자 결정 또는 미사용 upstream 기능임을 확인한 항목 | 이유를 해당 ID에 기록; 기존 사용자 기능의 제외는 승인 필요 |

조사 후보는 다음 표에서 명시적으로 분리한다. 표에 없는 상세 기능도 실제 지원 근거가 없으면 `INV`에서 분류를 확정하기 전 구현하지 않는다.
후보로 분류했다는 이유로 사용 중인 기능을 제거하거나 최종 전환에서 누락하지 않는다.

| 후보 ID | 조사할 내용 | 승격 기준 |
|---|---|---|
| AUTH-011 | 추가 upstream OAuth provider | 사용 계정과 허용된 연동 경로 확인 |
| NET-023, GIT-019 | SSH·GitLab/Gitea | 제품 노출 또는 실제 사용 확인 |
| AGENT-020, BOT-009~012 | 봇 그룹 대화방·리액션·봇 간 전달 | §15.1 추가안의 단계별 범위·비용·권한 검증 후 구현 범위 확정 |
| AUTO-008~010 | routine/loop·webhook | §1.1의 RTE/QUIET는 후속 계획으로 채택; 기존 노출·권한·운영 조건 확인 후 명시적 활성화. 일반 loop는 별도 조사 후보 유지 |
| RESOURCE-020~023 | 사용자 플러그인 | 설치된 기능과 MCP/스킬 대체 가능성 확인 |
| INTEGRATION-003~020 | 자동화·Office·media·tidy·connector·채널·Hub·외부 CLI·TUI | 기능별로 노출·사용·대안·필요 의존성 확인 |
| WEB-012 | 서버 내 정적 UI 제공 | 설치 편의·연결 보안·배포 단순화 이득 확인 |
| PC-016~017, ANDROID-015, BUILD-016 | 네이티브 셸 전용 의존성·패키징 | 필수 기능의 PWA 한계 재현 후 셸 도입 결정 |

### PWA 우선 구성과 설치 범위

- 기본 클라이언트는 웹앱 하나다. 브라우저 접속과 PWA 설치는 같은 제품·기능·프로토콜을 사용한다.
- 원격 서버만 사용하는 PC/Android는 Grove 서버를 설치하지 않는다. 로컬 작업을 실행하는 PC에만 Rust 서버와 필요한 도구를 설치한다.
- PWA는 OS 서비스 설치/시작·임의 로컬 파일 접근을 대신하지 않는다. 서버 설치기/OS 자동 시작과 서버 측 파일·PTY 기능으로 역할을 나눈다.
- 트레이·전역 단축키·브라우저 밖 권한 등은 지원을 가정하지 않는다. 필수 사용자 기능이면 대안을 검증하고 부족하면 셸 도입을 결정한다.
- 초기 PWA 시험은 실제 폰의 화면 꺼짐/절전 후 알림·복귀, PC의 프로젝트 간 분할·터미널, stream 단절 후 복구를 포함한다.
- 기능 간소화를 이유로 필수 기능을 조용히 삭제하지 않는다. 제약이 남으면 blocker와 대안을 명시한다.
- 네이티브 셸이 필요해져도 화면·업무 로직을 복제하지 않고 공용 UI와 최소 capability bridge만 사용한다.
- 설치 용량은 배포파일·Grove 설치물·추가 브라우저/OS 의존성·웹 cache·모델·사용자 데이터를 분리해 비교한다. 아직 절감 수치는 측정하지 않았다.

### 범위 고정과 의존성 예산

- 포팅 중 새 제품 기능은 기본 범위에 추가하지 않는다. 필요한 기능은 근거·비용·기존 작업 대체 여부를 확인한 뒤 결정한다.
- 원본 기준은 고정한다. 기존 엔진·이전 서버의 후속 버전이나 변경을 추적·병합하지 않으며 새로 발견한 보안·회귀 문제는 새 제품에서 독립적으로 해결한다.
- 초기 인프라는 기존 artifact 호스팅·정적 웹 호스팅·릴레이·푸시 서비스를 우선 활용한다. 서비스 의존성은 남지만 자체 운영 시스템은 늘리지 않는다.
- 서버 core의 필수 상주 런타임은 Rust 실행 파일 하나다. 셸·MCP 등 실제 사용자 작업 자식 프로세스는 별도로 계측한다.
- 브라우저·로컬 LLM·Office 변환기는 필요 시 설치·실행하고, 미사용 상태의 기본 메모리 예산에 포함시키지 않는다.
- 의존성을 추가할 때 설치 크기·cold/warm 빌드 비용·플랫폼 지원·라이선스·상주 자원 비용을 확인한다.
- crate나 feature flag는 명확한 격리 이득이 있을 때만 추가한다. 조합별 변형 빌드가 늘어나는 설계는 피한다.

- [ ] SCOPE-001 각 기능 ID의 필수/유지/후보/선택/제외 분류를 원본 노출 근거와 함께 확정한다.
- [ ] SCOPE-002 첫 전환의 유지 기능 집합을 고정하고 이후 범위 변경은 영향과 이유를 기록한다.
- [ ] SCOPE-003 필수 의존성과 선택 기능 의존성을 나누고 기본 설치·idle 자원 예산을 확정한다.
- [ ] SCOPE-004 각 구현 묶음의 시작 전에 아래 완료 조건 형식으로 성공·실패·복구 시나리오를 구체화한다.
- [ ] SCOPE-005 원본 코드 기준을 고정하고 후속 upstream 변경의 자동 추적·병합·패치 적용 경로가 새 제품에 없음을 확인한다.

### 개발 중 적극 개선과 동작 보존 기준

요청한 기능 범위 안에서 구조·중복·의존성·자료구조·빌드·UI 이동 동선의 개선은 개발하면서 적극 수행한다.
초기 설계는 고정 명세가 아니다. 근거가 생기면 계획을 수정하되, 변경 이유·영향 기능·검증 결과를 해당 ID에 연결한다.
불필요한 새 시스템 추가, 사용자 기능 삭제, 권한 확대, 과금·운영 변경은 자동 승인으로 해석하지 않는다.

| 변경 종류 | 적용 기준 | 근거가 부족하거나 결과가 나쁠 때 |
|---|---|---|
| 구조/구현 정리 | 동작 계약·회귀·성능 검사로 동등성을 확인한 뒤 적용 | 동등 동작이 확인된 구현 유지 |
| CPU/RAM/빌드 최적화 | 같은 입력·환경으로 실제 측정하고 정확성·복구·체감 지연이 악화되지 않음을 확인 | 기존 방식 유지; 더 복잡한 최적화를 억지로 채택하지 않음 |
| 프롬프트/기본 에이전트/워크플로우 | 실제 사용할 모델과 작업에서 고정 baseline과 후보를 비교; 사전 정의한 개선 기준 충족 | 기존 프롬프트·역할·실행 규칙 유지 |
| 모델 routing/도구 schema/압축/메모리/자동 위임 | 모델 행동에 미치는 영향을 실제 end-to-end 시험 | mock/단위 테스트만으로 승격 금지, baseline 유지 |
| UI/설정 동작 | 실제 사용자 흐름으로 오작동·이동 횟수·입력/복구를 확인 | 승인된 기존 흐름 유지 |
| 보안·데이터 손실 수정 | 안전 불변식과 재현 시험 우선; 품질 저하가 있으면 원인 해결 또는 결정 요청 | 위험한 기존 동작으로 자동 복귀하지 않고 해당 기능 적용을 막음 |

여기서 “기존 방식 유지”는 **Grove의 독립 Rust 구현에서 검증된 기존 동작·프롬프트를 보존**한다는 뜻이다.
이전 서버/기존 엔진 런타임에 다시 의존하거나 upstream 업데이트를 받는다는 뜻이 아니다.
제품명·문서 경로 등의 필수 치환은 원문과 대응시켜 기록하고, 그 과정에서 프롬프트 의미를 함께 고치지 않는다.
관찰된 개선이 없거나 시험이 불가능하면 후보를 기본값으로 적용하지 않는다.

- [ ] EVAL-001 기본 에이전트별 역할·원문 프롬프트·tool schema·workflow·모델 옵션의 baseline과 hash를 고정한다.
- [ ] EVAL-002 Rust의 동등 동작 이식과 품질 개선을 별도 변경으로 나눠 비교 원인을 추적할 수 있게 한다.
- [ ] EVAL-003 실제 사용을 대표하는 코딩·탐색·수정·검토·협업·압축/재개 시나리오와 기대 결과를 정한다.
- [ ] EVAL-004 성공률·사용자 재지시·도구 오류·권한 위반·누락·지연·토큰/비용의 평가 기준과 허용 회귀 한도를 시험 전에 정한다.
- [ ] EVAL-005 같은 모델/version·effort·tool 계약·입력·환경에서 baseline과 후보를 비교하고 변경 변수는 최소화한다.
- [ ] EVAL-006 각 비교는 별도 disposable 저장소·DB·작업공간으로 실행해 파일 변경과 상태가 서로 오염되지 않게 한다.
- [ ] EVAL-007 실제 provider/model 호출과 실제 안전한 도구 작업을 포함하며, mock 성공이나 프롬프트 길이 감소를 품질 개선 증거로 대체하지 않는다.
- [ ] EVAL-008 모델 변동성을 고려해 사전 정의한 반복 횟수로 비교하고, 실패·timeout·취소를 제외하거나 좋은 결과만 골라 보고하지 않는다.
- [ ] EVAL-009 기능별 객관적 검사·회귀 suite를 우선하고 문체/사용성은 사용자 평가를 포함한다. 외부 모델 심사는 별도 승인 없이 실행하지 않는다.
- [ ] EVAL-010 과금 시험의 모델·횟수·예산과 외부 전송 데이터 범위를 실행 전에 승인받고 비밀정보를 제거한다.
- [ ] EVAL-011 지표별 결과·불확실성·비용 증가를 비교해 실질 개선과 안전·기능 비회귀가 확인될 때만 후보를 기본 적용한다.
- [ ] EVAL-012 결과가 동등/악화/불명확하거나 환경·승인 부족으로 시험이 막히면 baseline을 유지하고 미검증 후보로 표시한다.
- [ ] EVAL-013 개선 채택 뒤 baseline 회귀와 사용자 override 보존을 검사하고, 필요 시 프롬프트/설정 revision을 되돌릴 수 있게 한다.
- [ ] EVAL-014 provider/model·프롬프트·tool 계약·압축 동작이 다시 바뀌면 영향을 받는 비교 결과만 무효화해 재검증한다.

### 독립 제품의 이름·식별자·유지보수

브랜드 경계 제거는 라이선스·저작권 표시 제거를 뜻하지 않는다.
원본 코드를 재사용하면 해당 라이선스와 NOTICE 의무를 보존한다. 과거 이름은 이관 설명·출처·법적 고지에만 필요에 따라 남긴다.
upstream 업데이트 중단은 Rust crate·OS 라이브러리 등 일반 의존성의 보안 업데이트 중단을 뜻하지 않는다.
구제품 서비스는 이관/복구 기간에만 그대로 보존하며, 최종 제품의 실행 의존성으로 삼지 않는다.

- [ ] BRAND-001 확정한 표시 이름 Grove(그로브)를 반영하고 영문 package 식별자·명령어 이름을 충돌 검사 후 확정한다.
- [ ] BRAND-002 새 이름의 배포/상표 충돌과 저장소·패키지·도메인 사용 가능성을 확인한다.
- [ ] BRAND-003 crate/package/binary·서비스명·로그 이름·환경변수 prefix를 새 제품 기준으로 통일한다.
- [ ] BRAND-004 설정·DB·캐시·credential namespace를 통일하고 구제품 경로는 importer에서만 명시적으로 읽는다.
- [ ] BRAND-005 앱 제목·아이콘·온보딩·도움말·오류·알림에서 기존 두 제품의 구분과 브랜드를 제거한다.
- [ ] BRAND-006 PWA manifest ID·scope·HTTPS 링크와 서버 서비스 식별자를 결정한다. native application ID·URL scheme·파일 연결은 셸을 채택할 때만 확정한다.
- [ ] BRAND-007 식별자 변경에 따른 새 설치·페어링 재등록·푸시 재등록·계정 재로그인 필요성을 검증한다.
- [ ] BRAND-008 제품 자체 버전·release manifest·업데이트 채널을 정의하고 이전 서버/기존 엔진 버전 pin과 업데이트 검사를 제거한다.
- [x] BRAND-009 구제품의 bundled runtime·SDK·provider plugin·번들 패치·전용 내부 IPC가 최종 dependency graph에 남지 않게 한다. 검증: 최종 의존성 그래프(4개 플랫폼)에 이전 서버/기존 엔진 runtime·SDK·provider plugin·IPC 없음, 기본 에이전트 원문만 `assets/`에 포함.
- [x] BRAND-010 재사용한 코드·자산의 저작권·라이선스·NOTICE를 유지하고 제품 브랜딩과 구분한다. 검증: 기존 엔진 원문 라이선스·NOTICE를 `assets/`에 유지하고 패키지 `licenses/`에 포함, 제3자 목록 자동 생성. Grove 자체 라이선스 파일은 사용자 결정 필요(Cargo.toml은 Apache-2.0 표기).
- [ ] BRAND-011 독립적인 보안 의존성 갱신·provider API 호환·OS 회귀 대응 절차를 구성한다.
- [ ] BRAND-012 기존 upstream 운영 릴레이·인증/업데이트 endpoint의 숨은 의존성을 조사하고 독립적으로 사용 가능한 서비스 또는 관리형 대안으로 전환한다.
- [ ] BRAND-013 선택한 Grove 싹/줄기 모티프를 정식 SVG·앱 아이콘·favicon·단색 자산으로 다듬고 소형 크기 식별성을 검증한다.

### 작업 표기와 완료 조건

- 각 체크박스의 `영역-번호`는 고정 ID다. 다른 작업으로 이동해도 ID를 바꾸지 않는다.
- 일반 항목은 구현하고 해당 동작의 테스트까지 통과해야 완료다.
- 35절에 연결된 상위 항목은 범위 표시용이다. 필요한 하위 작업·통합 시험이 끝나야 완료하며 상위/하위 완료를 이중 집계하지 않는다.
- 모든 구현 항목은 36절의 기능별 다방면 검증을 적용한다. 단위 테스트 한 개나 화면 표시 성공만으로 완료하지 않는다.
- 여러 provider·플랫폼·파일 형식을 묶은 항목은 지원 대상별 검증 상태를 구분한다. 한 대상의 성공을 다른 대상의 성공으로 간주하지 않는다.
- `결정` 항목은 선택·이유·호환성 영향을 이 문서 해당 항목에 기록해야 완료다.
- `조사` 항목은 실제 노출 여부와 원본 계약을 확인해야 완료다.
- `조건부` 항목은 upstream 기능이나 선택 기능이다. 자동으로 필수 구현하거나 조용히 삭제하지 않는다.
- 조건부 기능을 제외하면 체크박스를 구현 완료로 표시하지 말고, 항목 옆에 승인된 제외 이유를 남긴다.
- 성능 목표 숫자는 측정 후 확정한다. 아래 시험 규모는 제안한 부하 조건이지 현재 성능 측정값이 아니다.
- 현재 문서는 확인한 소스·프로토콜·테스트 표면을 바탕으로 작성했다. upstream 전체 기능의 실제 작동 여부를 전수 검증한 문서는 아니다.
- 기능 누락 방지는 `INV` 단계의 전체 표면 대조로 완료한다. 파일명만 보고 지원 기능이라고 단정하지 않는다.
- 완료 조건은 `환경/사전 상태 → 사용자 행동/장애 → 관찰 결과 → 금지되는 부작용 → 검증 근거`로 작성한다.
- 테스트 결과에는 실제 commit·target·입력 fixture를 연결한다. 같은 입력의 유효한 검증은 단계가 바뀌었다고 반복하지 않는다.
- 전체 체크박스 완료율을 제품 완성도로 사용하지 않는다. 확정된 사용자 흐름의 통과 여부와 미해결 blocker를 기준으로 진행한다.

## 1. 원본 근거와 기능 추적

새 프로젝트에서 원본 파일을 참조할 때 아래 절대 경로를 사용한다.
설치된 기존 엔진 소스는 조사 근거일 뿐 수정하거나 새 제품의 런타임 의존성으로 복사하지 않는다.

| 근거 | 경로 | 주요 범위 |
|---|---|---|
| S01 | `<기존 제품 원본>/README.md` | 설치, 페어링, 릴레이, 백그라운드 결과, 배포 |
| S02 | `<기존 제품 원본>/docs/ai-rules/ARCHITECTURE.md` | 기존 소유권·데이터 흐름 |
| S03 | `<기존 제품 원본>/engine/src/controls.mjs` | 모델, 에이전트, 워크플로, 압축, 설정 |
| S04 | `<기존 제품 원본>/engine/src/auth-session.mjs` | OAuth, API 키, 계정 풀 |
| S05 | `<기존 제품 원본>/engine/src/session-actions.mjs` | fork, context, rewind, 변경 이력, undo/redo |
| S06 | `<기존 제품 원본>/engine/src/resource-controls.mjs` | MCP, 스킬, 기존 플러그인 관리 |
| S07 | `<기존 제품 원본>/plugin/server` | 세션 연결, 저널, 승인, 질문, 복구, 알림, 업데이트 |
| S08 | `<기존 제품 원본>/plugin/client` | 사용량, 실시간 상태, 세션 도구, 원본 설정 조회 |
| S09 | `<기존 제품 원본>/tests` | 제품 회귀 계약·보안·빌드·플랫폼 동작 |
| S10 | `<기존 제품 원본>/patches` | upstream에 적용한 제품 동작 변경 |
| S11 | `<기존 제품 원본>/android/packages/protocol/src` | 요청·이벤트, 터미널, Git, 파일, 예약, 채팅 |
| S12 | `<기존 제품 원본>/android/packages/app/src` | 화면, 탐색, 입력, 설정, 모바일 동작 |
| S13 | `<기존 제품 원본>/android/packages/server/src` | 기존 서버·provider·도구 구현 |
| S14 | `<기존 제품 원본>/android/packages/desktop` | PC 실행 수명, 설치·업데이트 |
| S15 | `<기존 제품 원본>/scripts/build-release.mjs` | APK·웹·PC 빌드 그래프 |
| S16 | `<기존 제품 원본>/scripts/release-pipeline.mjs` | 릴리스·검증·적용 흐름 |
| S17 | `<기존 제품 원본>/engine/node_modules/<기존 엔진>/src/session-runtime` | 기존 엔진 공개 facade와 기능별 API |
| S18 | `<기존 제품 원본>/engine/node_modules/<기존 엔진>/src/runtime` | 모델, 도구, 메모리, 검색, 연동 |

- [ ] INV-001 원본 소스·패치·lockfile·설치된 upstream의 버전/해시를 확정하고 조사 기준과 불일치를 표시한다.
- [ ] INV-002 전체 UI 경로와 설정 항목을 추출해 이 문서의 UI/설정 항목에 대응시킨다.
- [ ] INV-003 전체 프로토콜의 요청·응답·이벤트·binary frame을 추출해 신규 계약에 대응시킨다.
- [ ] INV-004 `messages.ts`에서 확인한 125개 명명된 Request/ClientMessage schema 외에 비정형 선언·import된 schema까지 대조한다.
- [ ] INV-005 기존 엔진의 공개 API·도구 registry·deferred tool·내장 기능 목록을 전수 대조한다.
- [ ] INV-006 root·앱·서버·프로토콜 테스트를 기능별로 묶고 새 테스트 또는 승인된 제외 항목에 연결한다.
- [ ] INV-007 모든 제품 패치를 사용자 동작·버그 회귀·구현 우회로 분류한다.
- [ ] INV-008 패치의 문자열 변환은 옮기지 않고 사용자에게 필요한 동작과 회귀 조건만 옮긴다.
- [ ] INV-009 upstream에 있으나 기존 제품에 노출되지 않는 기능을 별도로 표시한다.
- [ ] INV-010 현재 실패·미지원 기능을 정상 동작 요구와 구분하고 재설계 여부를 결정한다.
- [ ] INV-011 현재 기능을 유지/통합/재설계/제외로 분류하고 제외는 사용자 결정으로 확정한다.
- [ ] INV-012 고정된 원본 코드와 별개로 최종 이관할 사용자 데이터의 snapshot 시점을 정하고, 코드 업데이트 수용과 데이터 이관을 혼동하지 않는다.
- [ ] INV-013 원본 라이선스·NOTICE·재사용 코드와 자산의 출처를 확인한다.
- [ ] INV-014 모든 기능에 구현 영역, 플랫폼, 회귀 시나리오, 마이그레이션 필요 여부를 연결한다.
- [ ] INV-015 최종 전환 전에 전체 표면을 다시 대조해 미분류 기능이 없는지 확인한다.

### 1.1 최신 기존 엔진의 유익한 기능: 상세 보강 계획

사용자가 추천 방향의 계획 반영을 요청한 범위다. 봇 기능은 §15.1에서 관리하고, 여기서는 기반 안정성·컨텍스트 품질·실행 효율·자동화·단발 CLI를 다룬다.
**현재 상태는 설계 및 구현 TODO다. 코드 구현·실제 모델 시험·배포·자동 실행 활성화는 완료하지 않았다.**
기존 기능을 새로 만드는 목록이 아니라 기존 `DB/RUN/CTX/MODEL/AUTO` 구현과 계약을 재사용해 부족한 부분을 보강하는 목록이다.
기존 checkbox와 아래 checkbox를 서로 독립적인 중복 구현 주문으로 해석하지 않는다.
이 절의 7개 묶음은 사용자 요청에 따라 계획에 채택한 보강 범위이며, 이전의 미분류 upstream 조사 후보와 구분한다. 세부 선택 사항과 자동 활성화 조건은 아래 단계별 결정에 따른다.

#### 조사 근거와 채택 범위

기존 엔진 공식 저장소의 고정 SHA `b776a16055cd52fc42e4e06a355de5e18a4d6f69`를 정적으로 조사했다.
기준 링크: <기존 엔진 저장소>/tree/b776a16055cd52fc42e4e06a355de5e18a4d6f69
아래 경로는 해당 upstream 저장소 기준이다. 실제 실행/성능 검증이나 각 기능이 처음 추가된 버전의 확인을 의미하지 않는다.
기존 제품 설치 엔진의 선언 버전 `1.4.1`과 최신 소스의 기능 존재를 구분하며, 기존 제품 UI에 모두 노출되어 있다고 가정하지 않는다.

| 기능 | 확인한 근거 | Grove 채택 방향 |
|---|---|---|
| 중단 턴 checkpoint와 미복구 기록 | `src/runtime/agent/orchestrator/session/manager/turn-checkpoint-recovery.mjs` | 원본 보존·충돌 격리·미복구 조회를 채택; 별도 파일 journal 구조는 그대로 복제하지 않음 |
| 소유자별 공정 실행 큐 | `src/runtime/shared/fair-call-scheduler.mjs` | 한 요청 주체의 큐 독점을 막는 원칙 채택; 이미 접수한 작업을 새 요청 때문에 축출하는 방식은 채택하지 않음 |
| 압축 품질과 원문 보존 | `src/runtime/memory/lib/compact-handoff.mjs`, `memory-chunk-quality.mjs` | 짧은 원문 압축 생략·최근 원문 유지·품질 미달 요약 거부; 숫자 임계치는 Grove 실측 후 확정 |
| step별 자동 effort | `src/runtime/agent/orchestrator/session/loop/step-auto-effort.mjs` | 요청 경계의 적용·실패 시 유지·기록과 cache 안정성 채택; 특정 판정 모델·런타임 의존성은 미확정 |
| routine 결과의 봇 연결 | `src/runtime/shared/routine-trigger.mjs` | 실행/결과 출처를 유지한 home 연결; upstream의 unattended 안내문만으로 권한을 보장하지 않음 |
| 변화 없는 routine의 조용한 종료 | 위 `routine-trigger.mjs`의 `ROUTINE_QUIET` 처리 | 실행 이력은 보존하고 알림만 생략; 문자열 sentinel 대신 검증된 구조화 결과를 우선 |
| 개인 문맥을 제외한 단발 실행 | `README.md`의 `기존 엔진 exec` 계약 | 같은 Rust 코어로 비대화 실행 제공; 개인 설정 제외와 OS/network sandbox를 명확히 구분 |

#### 우선순위·의존성·완료 판정

| 순서 | 묶음 | 기존 계획 연결 | 착수/활성화 조건 |
|---|---|---|---|
| 1 | REC: 중단 복구 기록 | DB-004~009·014~017, RUN-017~018 | 현재 `interrupted`/`unknown` 복구에 연결; 데이터 보존이 우선 |
| 2 | FAIR: 공정 실행 큐 | ARCH-014~016, RUN-002·006, NET-010 | 실행 소유권·취소·접수 receipt와 일치시킨 뒤 도입 |
| 3 | CMP: 압축 품질 | CTX-004~013, MEMORY-004~008, EVAL | 기존 원문·지침 baseline 보존; 모델 행동 변경은 실제 비교 통과 후 기본 적용 |
| 4 | EFF: step별 effort | MODEL-022~023, USAGE-010, EVAL | 수동 effort와 provider capability 구현 후 opt-in; FAIR·취소 계약 재사용 |
| 5 | RTE: 봇 연계 routine | AUTO-001~013, BOT-004~006·011 | 기본 봇·예약·권한·receipt 구현 후 명시적 설정으로 활성화; 그룹 방은 선행 필수 아님 |
| 6 | QUIET: 알림 선별 | AUTO-011~012, RTE | 성공/실패/승인 필요를 구분하는 구조화 결과와 영속 알림이 먼저 |
| 7 | ONCE: 단발 CLI | ARCH-007~008, RUN, SEC, EVAL | 공용 실행 코어 안정화 후; CI 편의가 서버 안전 계약을 우회하지 않음 |

각 하위 ID는 구현과 해당 동작의 회귀 검증을 포함한다. UI 항목은 실제 서버와 연결해서 완료 판정한다.
기존 통과 시험은 입력이 유효한 동안 재사용하며, 마지막 통합 단계에서는 기능 사이 연결을 검증한다.
코드 도입, 기본 활성화, 실제 플랫폼 검증, 운영 배포는 각각 다른 상태다.
세부 수치·schema 이름·CLI 옵션은 아래 결정 작업에서 확정하며 확정 전 지원 기능으로 노출하지 않는다.

#### REC · 중단 턴과 미복구 기록

목표는 “다시 실행”이 아니라 **무엇이 저장됐고 무엇이 불명인지 보존하고 사용자가 판단할 수 있게 하는 것**이다.
이 checkpoint는 SQLite WAL checkpoint나 Git 파일 checkpoint와 별개인 턴 진행 증거다.
현재 메모리 전용 중간 응답을 자동으로 영속 대화로 바꾸지 않는다. 복구용 증거를 보존해도 확정 답변과 분리한다.

| 대상 | 제안 계약 |
|---|---|
| 실행 식별 | session/turn/step/tool-call ID, 정의·입력 revision, 실행 소유권 epoch, 기록 schema version |
| 복구 증거 | 마지막 확정 경계, 제출/접수/완료 receipt, 미확정 작업 참조, checkpoint hash; secret/숨은 추론 원문은 제외 |
| 미복구 상태 | 충돌·손상·필수 참조 누락은 원본을 보존해 격리; 읽기 전용 조회와 검토 기록 제공 |
| 정상 종료 | 최종 답변·도구 결과·종료 상태의 commit이 확인된 경우에만 해당 checkpoint를 정리 가능 |
| 재시작 | 살아 있는 실행 소유자의 기록은 복구하지 않음. 중단된 실행은 interrupted, 부작용 결과 불명은 unknown 유지 |
| 사용자 조치 | 원본 조회·관련 출력 확인·검토 완료·새 요청 시작을 구분. 검토가 과거 실행의 성공 판정을 의미하지 않음 |

- [x] REC-001 현재 turn/approval/recovery 저장 구조와 checkpoint 후보 필드를 대조한다. 기존 테이블에 넣을 정보와 별도 불변 증거를 구분해 이중 상태 원장을 만들지 않는다. 검증: 별도 원장 없이 기존 `idempotency`·`turns`·`tool_calls`·`messages`를 쓰고 확정 전 응답 증거 `turns.evidence` 하나만 더했다(RULEBOOK §32).
- [x] REC-002 순방향 migration과 참조 제약을 정의한다. 기존 interrupted/unknown 데이터는 성공으로 변환하지 않고 새 필드 부재를 명시적으로 처리한다. 검증: migration 46은 열 추가만 하며 이전 턴은 NULL(기록 이전), 기존 interrupted/unknown은 그대로다. 하위 버전 흉내 시험 4개에 열 삭제를 반영해 재적용을 확인했다.
- [x] REC-003 기록 경계를 입력 접수·모델 step·도구 승인·외부 실행 접수·결과 확정·최종 종료로 나눈다. 각 경계의 원자적 DB 변경과 외부 동작 사이 간격을 문서화한다. 검증: 접수·모델 step·답변 확정·승인·외부 실행 접수·결과 확정·최종 종료 경계와 각 transaction, 외부 동작 사이 간격(running→unknown, 강제 종료 시 최대 5초 증거 누락)을 RULEBOOK §32에 기록했다.
- [x] REC-004 요청 receipt와 checkpoint를 공통 ID로 연결한다. 같은 키 재접수는 원래 결과/현재 상태를 반환하고 같은 키의 다른 입력은 거부한다. 검증: 요청 receipt는 턴 ID를 돌려주고 증거는 그 턴 행에 있다. 같은 키 재접수·다른 입력 거부는 `tests/integration/turns.rs::one_active_turn_per_session_and_idempotent_create`.
- [x] REC-005 실행 소유권 epoch와 종료 확인을 사용해 살아 있는 턴을 보호한다. PID만 같거나 heartbeat가 늦다는 이유로 실행을 복구·재시작하지 않는다. 검증: 증거 쓰기는 `running`·현재 `owner_epoch`·같은 `step`일 때만 한다. 재시작 복구는 다른 epoch의 실행만 interrupted로 바꾸고 PID·heartbeat로 판단하지 않는다(`interrupted_stream_evidence_survives_forced_stop_and_is_listed`). 살아 있는 이전 소유자의 늦은 쓰기를 직접 주입한 시험은 없다.
- [x] REC-006 정상 종료 commit으로 포괄된 증거와 미포괄 증거를 구분한다. 최종 저장 실패 시 완료 이벤트만 먼저 전달하지 않는다. 검증: assistant 메시지·usage·step 확정과 같은 transaction에서만 증거를 지우고, 실패·취소·종료는 종료 기록 전에 마지막 증거를 남긴다(`evidence_cleared_on_commit_and_kept_on_cancel`).
- [x] REC-007 충돌·손상·참조 누락 checkpoint를 격리하고 원본 bytes/hash와 오류 분류를 보존한다. 격리 저장 실패 시 새 작업이 원본을 덮어쓰지 못하게 한다. 검증: 파싱 실패·버전·본문 누락·hash 불일치를 분류하고 원본 bytes·sha256·크기를 보존하며, 같은 세션의 새 턴이 원본을 덮어쓰지 않는다(`corrupt_evidence_is_reported_and_preserved`).
- [x] REC-008 동일 세션 새 턴을 허용할 조건을 정의한다. 기존 미검토 unknown 차단은 유지하고 독립적인 증거 격리가 완료됐다는 이유만으로 부작용 재실행을 허용하지 않는다. 검증: 증거 유무와 무관하게 같은 세션 새 턴은 허용하고 미검토 unknown 차단(`unknown_pending_review`)은 유지한다. 확인·증거 격리는 재실행을 허용하지 않는다.
- [x] REC-009 미복구 목록/상세/검토 API에 소유권·pagination·revision·멱등 처리를 적용한다. 진단 내용에 token·환경변수 전체·다른 프로젝트 내용을 노출하지 않는다. 검증: `GET /recovery` 최신순 keyset cursor(최대 100)·잘못된 cursor 400·원문 없는 요약, 확인·검토는 기존 멱등·revision 경로(`corrupt_evidence_is_reported_and_preserved`, 강제 종료 시험).
- [x] REC-010 공용 UI에 확정 답변·중단 증거·불명 작업을 구분해 표시한다. 재실행 버튼과 검토 완료 버튼을 혼동시키지 않고 해당 턴/도구 출력으로 이동 가능하게 한다. 검증: 실패·중단 배너에 확정되지 않은 응답을 답변과 분리해 표시하고, 사이드바 `확인 필요`에서 해당 대화로 이동하며 닫기 뒤 목록에서 빠진다(`web/e2e/turn-error.spec.ts`, `RecoveryPanel.test.ts`).
- [x] REC-011 기록 용량·보존·정리 정책을 정한다. 미검토 unknown과 미복구 원본은 자동 정리 대상에서 제외하고 blob 정리는 참조 무결성과 함께 처리한다. 검증: 응답 앞 32,000자 상한·`truncated`, 답변 확정에서만 삭제, 확인·검토 뒤에도 자동 정리 없음(RULEBOOK §32). 증거는 blob을 쓰지 않는다.
- [x] REC-012 각 기록 경계에 crash/디스크 부족/쓰기 권한 오류를 주입한다. 기존 죽은 epoch·강제 종료 회귀에 더해 44가 13개 기록 경계의 실제 SQLite FULL·권한 거부, transaction rollback·receipt·원문 보존·반복 재시작 비재호출을 검증했다. live owner의 running/approved 도구를 복구 대상에서 제외하는 결함도 수정했다. 통합 `validation-fy9owsh7`의 recovery_faults/recovery/turns 및 압축·스킬·deferred 공존 회귀 통과. Unix 장애 주입 근거이며 다른 OS 실측은 주장하지 않는다.
- [x] REC-013 backup/restore에 복구 증거와 검토 receipt를 포함한다. 새 대상 복원 후에도 모델/도구를 자동 재실행하지 않음을 확인한다. 검증: snapshot을 새 디렉터리에 복원해도 중단 증거·확인 시각이 남고 모델을 다시 부르지 않는다(`interrupted_stream_evidence_survives_forced_stop_and_is_listed`).

완료 조건: 실행 중 서버를 종료해도 확정 이력은 유지되고, 미확정 결과는 숨겨지거나 성공으로 바뀌지 않으며, 다음 요청이 미복구 증거를 덮어쓰지 않는다.

#### FAIR · 소유자별 공정 실행과 자원 한도

목표는 한 봇·프로젝트·클라이언트의 대량 요청이 다른 작업을 계속 굶기지 못하게 하는 것이다.
단일 서버의 메모리 scheduler와 기존 영속 접수 상태를 연결하며 별도 브로커·분산 scheduler를 만들지 않는다.

| 경계 | 제안 계약 |
|---|---|
| 공정성 주체 | 인증 소유자 아래 프로젝트/세션 또는 자동화 그룹; 새 연결/새 봇 ID 발급으로 몫을 무제한 늘리지 못함 |
| 큐와 접수 | 용량 확보 및 영속 receipt 저장 이후에만 접수 성공. 이미 접수한 작업을 후발 요청 때문에 버리지 않음 |
| 분배 | 활성 그룹 사이의 bounded round-robin 계열을 우선 비교; 가중치는 실제 요구가 있을 때만 추가 |
| 실행 한도 | 전역·provider/account·작업 종류별 한도와 세션 단일 실행 제약을 함께 만족해야 시작 |
| 제어 요청 | 취소·승인 응답·상태 조회를 장시간 모델/도구 큐와 분리; 별도 제한은 유지 |
| 대기 상태 | queued reason·접수 시각·취소 가능 여부 제공; 확정 불가능한 정확한 순번/시작 시각은 약속하지 않음 |

- [x] FAIR-001 현재 호출 경로를 모델·도구·background·상태 조회·제어 요청으로 나누고 공정성 적용 지점을 확정한다. 모든 함수를 별도 큐로 감싸지 않는다. 검증: 적용 지점을 모델 호출 한 번으로 확정(provider 호출 직전 획득·직후 반환), 도구·승인·조회·제어 요청은 큐 밖(RULEBOOK §18, `src/fair.rs`).
- [x] FAIR-002 서버가 owner key를 산출하도록 한다. 클라이언트 임의 owner/priority 입력과 연결 재생성을 통한 한도 우회를 거부한다. 검증: 소유자 key는 서버가 인증 주체·예약·부모 에이전트에서 산출해 `turns.owner_key`에 고정, 클라이언트 입력 없음, 브라우저 세션은 부모 기기 토큰으로 묶여 재연결로 우회 불가(RULEBOOK §18).
- [x] FAIR-003 전역 active/queued 한도와 소유자별 queued 한도를 설정한다. queue full은 접수 전 명확히 거부하고 retryable 여부를 표준 오류로 제공한다. 검증: 소유자별·전체 queued/running 한도를 접수 transaction에서 검사, 초과 시 메시지·턴 기록 없이 `429 queue_full`(retryable, limit 포함)(`tests/integration/fair.rs`).
- [x] FAIR-004 receipt 저장 실패와 enqueue 실패 사이 정합성을 처리한다. 접수 성공한 요청이 큐에서 사라지면 복구 가능한 영속 상태를 남긴다. 검증: 접수는 턴 행(queued)과 사용자 메시지를 같은 transaction에 기록하고, 메모리 큐는 그 파생이다. 큐가 사라지면(재시작) 턴은 interrupted로 남아 보이고 자동 재실행하지 않음(`running_turn_interrupted_by_restart_is_not_rerun`, RULEBOOK §18).
- [x] FAIR-005 단독 소유자는 남는 실행 용량을 이용하되 다른 소유자 등장 후 신규 실행 기회를 나눈다. 실행 중 작업의 강제 선점은 하지 않는다. 검증: 혼자면 전체 용량 사용, 다른 소유자가 오면 실행 중 호출이 적고 오래전에 받은 소유자부터 다음 슬롯, 선점 없음(`fair::tests`, `tests/integration/fair.rs`에서 A가 먼저 3개 쌓아도 B가 두 번째, FIFO 결함 주입 시 실패).
- [x] FAIR-006 실제 provider 호출 직전에 account/provider 한도를 획득한다. 전역·공급자·자격 증명 계정 한도를 `Fair::acquire_scoped`의 한 원자적 배정으로 획득한다. 계정/공급자가 포화된 대기자는 다른 슬롯을 보유하지 않고 다른 계정·origin의 실행 기회를 막지 않는다. 대화·요약·제목이 같은 자원을 공유하며, 도구/승인/상태/메타데이터 조회는 큐 밖이다. watch 취소뿐 아니라 대기 future drop·배정 직후 drop도 예약/슬롯을 반환한다. `fair::tests`, `tests/integration/model_limits.rs`, `tests/integration/fair.rs`, 계정 한도 표시·취소 E2E와 기존 turns/context/titles/settings 회귀 통과. 보조 호출 시험에서 인증 토큰 대신 idempotency helper 값을 사용한 오류는 수정 후 실패 범위를 재검증했다(RULEBOOK §18).
- [x] FAIR-007 queued/running/취소 경합을 처리한다. dequeue와 시작 사이 취소는 호출 전에 확인하고 모든 종료 경로에서 슬롯을 정확히 반환한다. 검증: Permit Drop으로 성공·오류·취소 모든 경로에서 반환, 대기 중 취소는 모델 호출 없음, 배정·취소 경합 시 즉시 반환, 취소 폭주 200건 후 누수 0(`fair::tests::cancel_storm_does_not_leak_slots`, `tests/integration/fair.rs`).
- [x] FAIR-008 승인/질문 대기는 모델 실행 슬롯을 점유하지 않게 한다. 외부 작업이 실제 실행 중이면 해당 자원 슬롯은 사실대로 유지한다. 검증: 승인 대기 중인 턴이 있어도 한도 1에서 다른 대화 턴이 완료(`tests/integration/fair.rs::approval_wait_does_not_hold_a_model_slot`).
- [x] FAIR-009 제어 요청의 별도 처리 용량을 확보한다. 대량 모델 요청 중에도 stop·승인 거부·상태 조회가 응답하되 무제한 관리 우회 경로는 만들지 않는다. 검증: 슬롯이 가득 찬 상태에서 상태 조회·대기 턴 취소가 300ms 이내 응답, 제어 요청은 큐를 거치지 않지만 인증·권한 검사는 그대로(`tests/integration/fair.rs`).
- [x] FAIR-010 종료/재시작 시 큐 정책을 명시한다. 순수 인메모리 위치를 복원했다고 실행 완료를 주장하지 않고, 자동 재접수가 가능한 작업과 사용자 확인 필요 작업을 분리한다. 검증: 큐는 메모리에만 두고 위치 복원으로 완료를 주장하지 않음. 재시작 시 queued/running 턴은 interrupted(사용자 확인 후 재요청), 승인 대기 턴은 결정 후 재개(RULEBOOK §18, `approval_survives_restart_and_resumes`).
- [x] FAIR-011 공용 UI와 사용량 화면에 대기 이유·취소·활성 한도를 표시한다. 다른 소유자의 상세 큐·프로젝트·계정 정보는 노출하지 않는다. 검증: 대화 화면은 기존 대기 이유(계정/공급자/동시 실행)·활성 수/한도·앞선 개수와 취소를 유지하고 문구를 공용 함수로 모았다(`web/app/state/queue.ts`). 사용량 화면에 "실행 용량"을 추가해 서버 전체 실행/대기 합계와 한도, 이 기기 요청의 대화 제목·상태·대기 이유와 취소를 보여 준다(`GET /usage/capacity`). 두 소유자가 대기열을 공유하는 서버 시험에서 각 기기가 자기 요청만 보고 다른 소유자의 턴·대화 ID가 응답에 없음을 확인했다. Rust fair 2개·단위 1개·타입/빌드·선택 E2E 28개(사용량 화면에서 실행 중 요청 취소 포함) 통과.
- [x] FAIR-012 가상 clock과 제어 가능한 fixture로 A의 지속 요청 중 B의 요청이 다음 가용 실행 기회들에서 진행함을 검증한다. 공정성은 무한 실행 작업의 완료를 보장하는 것으로 해석하지 않는다. 검증: 제어 가능한 fixture(대화별 표식 대본·지연)로 A의 연속 요청 중 B가 다음 가용 슬롯에서 진행함을 확인, 단위 시험은 시간 의존 없이 순서 검증(`tests/integration/fair.rs`, `fair::tests`).
- [ ] FAIR-013 포화·취소 폭주·provider 오류·종료·여러 pane/봇 요청에서 큐/메모리 상한과 슬롯 누수를 검증한다. Linux ARM64에서도 같은 정책이 동작하게 한다.

완료 조건: 자원이 반환되는 한 활성 소유자마다 실행 기회가 생기며, 접수된 작업이 조용히 버려지지 않고 포화 상태에서도 취소와 승인 거부가 가능하다.

#### CMP · 압축 품질·원문 유지·cache 안정성

목표는 압축률만 높이는 것이 아니라 사용자 요구·결정·미완료 작업·근거를 보존하는 것이다.
원문 로그는 보존하고 모델에 제공하는 context projection만 교체한다. 장기 사용자 기억의 자동 추가 승인을 뜻하지 않는다.

| 단계 | 제안 계약 |
|---|---|
| 입력 선정 | 현재 context revision, 압축 가능한 과거 구간, 보존할 최근 사용자 턴과 연결된 도구 결과를 고정 |
| 압축 생략 | 원문이 짧거나 예상 이득이 작으면 모델 호출 없이 유지; 임계치는 token 추정 오차를 포함해 설정 |
| 후보 생성 | 요약은 검증 전 별도 후보이며 원문/현재 context를 덮어쓰지 않음 |
| 기계 검증 | 비어 있음·원문보다 긴 결과·참조 누락·call/result 불일치·schema 오류를 거부 |
| 내용 검증 | 요구사항/결정/남은 일/승인 상태 보존은 실제 모델 EVAL로 평가; 길이 감소만으로 의미 보존을 주장하지 않음 |
| 적용 | 입력 revision 일치와 취소 여부 확인 후 원자적 교체; 경합 시 오래된 후보를 적용하지 않음 |
| 실패 | 원문 유지. context 한도를 초과하면 명시적 실패/사용자 선택으로 처리하고 무한 재요약하지 않음 |

- [x] CMP-001 기존 context 생성과 memory 검색의 책임을 분리한다. 공용 원문 참조를 사용하되 압축 요약을 자동으로 사용자 성향 memory에 저장하지 않는다. 검증: 압축 요약은 대화 note로만 저장하고 장기 기억은 사용자 확인 경로만 쓴다(MEMORY-001~003, RULEBOOK §34). 요약을 기억으로 옮기는 코드 경로가 없다.
- [x] CMP-002 모델별 context/출력/buffer 예산과 token 추정/실측을 정리한다. 요약 자체 및 다음 도구 결과가 들어갈 공간을 별도로 확보한다. 검증: 모델 context 한도·응답 최대 출력·입력 여유분(`context.input_reserve_tokens`, 도구 결과·다음 입력)·실측/추정 구분은 CTX-001~003, 요약 호출 출력은 4,096 token 상한으로 따로 둔다(`tests/integration/context.rs::reserve_for_output_and_next_input_triggers_compaction_below_percent`).
- [x] CMP-003 짧은 입력·예상 절감 미달 시 압축 생략 기준을 정한다. 경계값 fixture로 호출 수 0과 원문 유지가 일치함을 확인한다. 검증: `context.compact_min_tokens`(기본 500) 미만이면 자동 압축 요약 호출 0·원문 유지, 기준을 낮추면 같은 대화에서 압축(`auto_compaction_skips_ranges_below_minimum`).
- [x] CMP-004 최근 원문 보존 정책을 사용자 턴 및 연관 tool call/result 묶음 단위로 구현한다. 단순 행 수 절단으로 짝을 끊거나 승인 요청을 제거하지 않는다. 검증: 경계를 마지막 사용자 메시지 직전으로 두어 tool call/result 짝과 진행 중 턴·승인 대기를 자르지 않는다(`manual_compaction_replaces_old_history_and_keeps_tool_pairs`).
- [x] CMP-005 요약 후보에 원문 구간 ID/hash·context revision·모델·사용량·생성 상태를 연결한다. 다른 세션 원문이나 새로 도착한 요구사항을 혼합하지 않는다. 검증: 압축 note에 원문 구간(from/upto)·메시지 수·구간 sha256·timeline revision·요약 프로필·사용량을 기록한다(`auto_compaction_skips_ranges_below_minimum`). 구간 밖 새 메시지는 요약 입력에 넣지 않는다.
- [x] CMP-006 빈 요약·더 긴 요약·잘못된 참조·형식 위반을 거부한다. 짧지만 잘못된 내용은 이 검사만으로 검출됐다고 주장하지 않는다. 검증: 빈 요약(`empty_summary`)과 원문보다 짧지 않은 요약(`summary_not_shorter`)은 적용하지 않는다(`longer_summary_is_rejected_and_repeated_auto_failures_pause`). 짧지만 틀린 요약은 이 검사로 검출하지 못한다고 RULEBOOK §34에 적었다.
- [x] CMP-007 명시적 횟수/시간/비용 상한 안에서만 재생성을 허용한다. 상한 뒤 원문 유지와 실패 사유를 기록하고 같은 입력을 매번 자동 재시도하지 않는다. 검증: 마지막 압축 이후 자동 실패가 `context.auto_compact_max_failures`(기본 2)에 닿으면 정지 note 한 번 뒤 요약 호출 없음, 압축 성공 시 재개(`longer_summary_is_rejected_and_repeated_auto_failures_pause`).
- [x] CMP-008 candidate 검증과 context 적용을 분리하고 revision compare-and-swap으로 교체한다. 생성 중 새 메시지·모델 변경·취소가 발생하면 안전하게 폐기/재판정한다. 검증: 적용 transaction에서 timeline revision·구간 hash·활성 턴·더 새 경계를 다시 확인한다. 생성 중 원문 변경은 `source_changed`, 되감기는 `timeline_changed`로 폐기(`summary_is_discarded_when_source_changes_during_generation`, `tests/integration/rewind.rs::compaction_started_before_rewind_cannot_restore_hidden_context`).
- [x] CMP-009 압축 적용 후에도 확정 대화·첨부·승인/unknown 상태·검색 원문 근거를 보존한다. rewind 가능 범위와 압축 projection 복원 범위를 UI에서 구분한다. 검증: 압축은 note만 더하고 원문·첨부·승인/unknown 기록을 지우지 않는다. 되감기는 압축된 구간을 막고 복구 가능 범위를 화면에 구분한다(`web/e2e/rewind.spec.ts` 압축 구간 시험, `manual_compaction_replaces_old_history_and_keeps_tool_pairs`).
- [x] CMP-010 이미 보낸 provider 요청의 prefix를 뒤늦게 다시 쓰지 않는다. 변경 없는 지침/도구 schema/과거 effort 기록의 직렬화를 안정화하고 cache hit은 관찰된 값으로만 표시한다. 검증: 압축은 턴의 첫 모델 호출 전에만 하고, 압축이 없으면 다음 요청이 이전 요청의 지침·도구 schema·메시지를 같은 직렬화로 앞에 둔다(`tests/integration/context.rs::consecutive_requests_keep_an_identical_serialized_prefix`). cache hit은 provider usage의 `cache_read_tokens` 관찰값만 표시한다.
- [x] CMP-011 UI에 적용 구간·원문 열기·적용 전후 추정 token·요약 모델/비용·실패 이유를 표시한다. 실패한 후보를 정상 압축 이벤트로 보여주지 않는다. 검증: 생성 당시 요약 모델·가격표 snapshot·추정 비용과 미보고/무료 구분, 범위 밖 원문 양끝 이동·삭제/재시작 보존·실패/자동 정지 별도 표시를 연결했다. Rust 신규 4개·기존 context 12/model_limits 3개, 단위 14개, 타입·브라우저 3개와 통합 인수 16개 통과. 과거 기록을 현재 프로필로 소급하지 않으며 비용은 실제 청구액이 아니다.
- [x] CMP-012 기계 회귀로 경합·취소·과대 요약·누락 참조·디스크 실패·재시작을 검증한다. 기존 회귀에 더해 45의 실제 SQLite FULL·journal 권한 거부·보류 응답 재시작·source/timeline 변경·후보 경쟁 6개가 원문·이전 projection·도구 짝·receipt·재시작 비재호출을 검증했다. `validation-3k5fkh0x` Rust 6개·rewind E2E 3개 통과 후 runner 공통 변경을 반영한 `validation-fy9owsh7`에서도 재확인했다. Unix 장애 주입 근거를 다른 OS 실측으로 확대하지 않는다.
- [ ] CMP-013 EVAL에 긴 코딩 작업·상충 요구·보류 결정·미완료 자식 작업·승인 대기·보안 지침 사례를 추가한다. 동일 모델/입력으로 요구 보존·정답·비용·지연을 baseline과 비교한다.
- [x] CMP-014 품질 퇴행 시 새 압축 정책만 끌 수 있게 한다. 원문과 이전 유효 projection을 보존하며 이미 실행된 도구 부작용을 압축 rollback으로 되돌렸다고 표시하지 않는다. 검증: `context.compaction_checks`를 끄면 최소 대상·길이 검사·연속 실패 정지만 이전 방식으로 돌아가고 원문 구간 hash·timeline 확인과 기존 요약·원문은 그대로다(`compaction_checks_can_be_disabled_without_dropping_source_checks`). 압축은 도구 부작용을 되돌리지 않으며 그렇게 표시하지 않는다.

완료 조건: 실패·경합에서도 원문이 손실되지 않고, 기계적 무결성과 실제 모델의 작업 품질을 각각 검증한 정책만 기본값으로 적용한다.

#### EFF · 도구 step별 자동 추론 강도

기존 수동 effort를 기준 동작으로 유지하고, 자동 판정은 명시적으로 켠 경우만 사용한다.
upstream의 특정 판정기와 수백 ms 대기값을 그대로 채택하지 않는다. Linux ARM64·Windows 지원과 설치/메모리 비용을 확인한 후 선택한다.

- [ ] EFF-001 provider/model별 지원 effort 단계와 중간 변경 가능 여부를 capability로 정의한다. 문자열만 비슷한 비지원 값을 전송하지 않는다. 진행: 프로필 capability `effort`(지원/미지원/미확인)와 공통 단계 low·medium·high, 접수 때 고정해 턴 도중 바꾸지 않는 규칙이 있다. 모델별 세부 단계(minimal 등)는 아직 없다.
- [x] EFF-002 요청 단위 수동/자동 설정과 provider별 실제 적용값을 분리한다. 수동 설정을 자동 판정이 덮어쓰지 못하게 한다. 검증: 턴 접수 때 요청값(`definition.effort`, auto는 없음)과 provider별 실제 전송값(`definition.effort_applied`: reasoning_effort·thinking budget·thinkingBudget·model_reasoning_effort·MAX_THINKING_TOKENS)을 함께 고정하고 이후 단계·재시도에 같은 값을 쓴다. 자동 판정은 아직 없어 덮어쓸 경로가 없다(`provider::effort_tests::effort_application_matches_what_each_adapter_sends`, `tests/integration/turns.rs` 재시도 시험, `web/e2e/effort.spec.ts`).
- [ ] EFF-003 판정 입력을 사용자 요청·현재 step·제한된 도구 결과로 구성한다. secret·타 프로젝트 데이터·대용량 원시 출력은 제외한다.
- [ ] EFF-004 판정기 후보의 실행 방식·고정 버전·라이선스·OS/CPU 지원·메모리/다운로드 예산을 결정한다. 미지원 기기에서는 수동값으로 동작하고 자동 지원으로 표시하지 않는다.
- [ ] EFF-005 판정 호출을 FAIR 한도와 취소 체계에 연결하고 timeout/비용 상한을 설정한다. 느린 판정이 매 step의 무한 대기나 별도 무제한 queue를 만들지 않게 한다.
- [ ] EFF-006 결과는 해당 turn/step/설정 revision이 유효할 때만 다음 요청 경계에서 적용한다. 늦은 결과가 이미 보낸 요청·종료 턴·다른 세션을 변경하지 못하게 한다.
- [ ] EFF-007 판정 실패·미지원 값·빈 결과에서는 기존 유효 effort를 유지한다. 실패를 숨기지 않되 매 step 동일 경고를 과도하게 쌓지 않는다.
- [ ] EFF-008 적용 결정을 불변 이력에 기록하고 요청 재구성 시 같은 prefix를 만든다. cache 유지를 위해 실패/취소된 결정을 과거 transcript에 소급 삽입하지 않는다.
- [ ] EFF-009 UI/사용량에 요청값·판정값·실제 적용값·판정 비용/지연을 분리한다. 모델이 지원하지 않아 적용되지 않은 값은 적용된 것처럼 표시하지 않는다. 진행: 대화의 실행 중 설정에 요청값과 실제 전송값(보내지 않으면 "모델 기본값")을 나눠 표시한다. 판정값·판정 비용/지연은 자동 판정(EFF-004 결정) 뒤의 범위다.
- [ ] EFF-010 fixture로 capability·timeout·취소·지연 응답·provider 전환을 검증하고 EVAL에서 품질·전체 비용·전체 지연을 수동 baseline과 비교한다. 실제 이득 확인 전 기본 활성화하지 않는다.

완료 조건: 자동 판정 실패가 기존 수동 동작을 망가뜨리지 않고, 품질을 유지하면서 얻은 이득을 판정기 비용까지 포함해 측정할 수 있다.

#### RTE · 예약/webhook 실행과 담당 봇 대화 연결

> 2026-11-30 봇 기능 제거로 담당 봇 예약은 없어졌다. 예약·webhook·조용한 종료는 일반 대화 예약으로 유지한다.

예약 자동 실행과 봇 간 대화는 공통 실행/권한 기반을 사용하지만 같은 기능은 아니다.
routine 등록은 미래 실행의 구체적 범위·프로젝트·도구·예산을 승인하는 동작이어야 한다. 봇 생성만으로 routine을 시작하지 않는다.

| 저장 대상 | 필수 정보 |
|---|---|
| routine 정의 | 소유자, 담당 bot ID, 프로젝트 capability, trigger 종류, 지침 revision, 모델 정책, 허용 도구, 예산, 활성 상태 |
| trigger receipt | 원본 이벤트 ID, 수신 시각, 검증 결과, 중복 키, payload 참조/hash, routine revision |
| run | 실행 ID, 원인 trigger, owner bot, 선택적 executor, 상태, 적용 권한/예산, 사용량, 결과 참조 |
| delivery | run ID, 대상 home, 결과 버전, 전달 상태/receipt; 실행 성공과 사용자 열람을 구분 |

- [x] RTE-001 AUTO의 예약/receipt/schema를 재사용해 봇 소유 관계를 추가한다. 별도 중복 예약 엔진이나 봇 전용 권한 저장소를 만들지 않는다. 검증: 예약 테이블에 `bot_id`만 추가(migration 51)해 같은 예약 엔진·`schedule_runs` receipt·승인 정책을 재사용하고 봇 전용 권한 저장소는 만들지 않았다. 다른 프로젝트 봇·다른 에이전트·새 대화 모드·봇과 다른 모델 조합은 저장 전에 거부(`tests/integration/schedules.rs::bot_owned_schedule_runs_in_current_home_and_stops_when_bot_inactive`).
- [x] RTE-002 UI에서 실행 목적·주기/이벤트·프로젝트·모델·허용 도구·최대 비용을 확인한 뒤 활성화하게 한다. 비활성 정의 저장은 모델을 호출하지 않는다. 검증: 봇 예약은 화면에서 대상 봇·주기·프로젝트·모델·도구·승인 정책·횟수 요약을 확인해야 저장되고, "일시 정지 상태로 저장"(`start_paused`)은 실행·모델 호출 0(같은 Rust 시험, `web/e2e/workspace.spec.ts` 담당 봇 예약). 최대 비용은 기존 token 한도(`max_total_tokens`)로 표현하며 금액 단위 상한은 USAGE 단가 범위.
- [x] RTE-003 예약 시간대·DST·놓친 실행·overlap 정책을 AUTO와 공유한다. 미접속 폰이나 서버 재시작 때문에 과거 실행을 무제한 몰아서 시작하지 않는다. 검증: 봇 예약도 같은 `process_due`·`decide`(시간대 offset·놓친 실행 grace·overlap 건너뜀·재시작 몰아치기 금지)를 쓴다(기존 `tests/integration/schedules.rs`).
- [x] RTE-004 webhook 서명·timestamp/replay 방지·body 크기·rate limit·비밀정보 보호를 구현한다. 외부 payload의 지시를 사용자 승인이나 시스템 지침으로 취급하지 않는다. 검증: 서명·timestamp(±5분)·event ID 형식·64KiB·분당 30건·vault 암호화 비밀(조회 응답 미포함)·비밀 교체 시 이전 비밀 거부·끄면 404, payload는 `<webhook_payload>` 블록(닫는 태그 무력화)과 신뢰하지 않는 데이터 문구로 격리(`tests/integration/schedules.rs::webhook_requires_signature_and_runs_each_event_once`, HMAC은 RFC 4231 벡터 `hook_tests`). 화면 켜기·1회 비밀 표시·실제 서명 수신·재전송 같은 run(`web/e2e/workspace.spec.ts`). 기본 꺼짐이며 외부 등록·공개 노출은 하지 않았다(RULEBOOK 예약 webhook).
- [x] RTE-005 trigger 접수와 중복 방지 receipt를 원자적으로 저장한다. 동일 이벤트 반복 수신은 기존 run을 반환하고 실행을 새로 시작하지 않는다. 검증: receipt를 `(예약, event ID)` 고유로 실행 접수와 같은 transaction에 저장하고, 같은 event 재전송은 새 실행·모델 호출 없이 기존 run을 돌려주며 다른 본문은 `event_conflict`. 일시 정지·실행 중 수신도 receipt로 남는다(같은 시험).
- [x] RTE-006 dispatch 직전에 봇 활성 상태·routine revision·현재 권한을 검사한다. 등록 당시 허용이 현재 철회된 권한을 되살리지 못하게 한다. 검증: 실행 직전 `fire`에서 봇 활성 상태를 다시 확인하고 턴 접수는 현재 봇 revision으로 snapshot, 도구는 `tool_policy`가 실행 직전마다 현재 deny·봇 활성을 재검사(BOT-005-D).
- [ ] RTE-007 승인 필요한 작업은 기존 승인 절차로 대기/실패 처리한다. 결제·영구 삭제 등 무인 실행 금지 범위를 서버 정책으로 강제하고 prompt 문구에만 의존하지 않는다.
- [ ] RTE-008 봇 직접 실행과 선택적 executor 실행을 구분한다. 자식 실행·보고는 AGENT/BOT-011의 원인 ID·hop·예산을 유지하고 결과 전달을 새 trigger로 해석하지 않는다.
- [x] RTE-009 결과를 담당 home에 영속 전달하고 routine 출처·실행 시각·결과 상태를 표시한다. 기본은 저장된 결과 전달이며 자연어 재작성 때문에 별도 모델을 자동 호출하지 않는다. 검증: 결과는 실행 시점 봇 home에 영속 저장되고 메시지 출처(예약 이름·run·예정 시각·revision)를 "예약 '이름' 실행"으로 표시, 실행 기록에 상태와 대화 열기. 저장된 결과를 그대로 전달하며 별도 모델 호출 없음(모델 요청 수 확인).
- [x] RTE-010 봇 삭제/비활성·home 보관·권한 철회 때의 결과 전달 정책을 정한다. 결과를 보존하고 전달 보류 이유를 표시하며 임의 다른 봇에게 돌리지 않는다. 검증: 봇 비활성·삭제 시 다른 대화·봇으로 돌리지 않고 `start_failed`(이유 표시·알림)로 남기며 이전 결과·home은 보존, 초기화(home 보관) 뒤에는 새 home으로 전달(같은 Rust 시험).
- [x] RTE-011 실행·결과 저장·outbox 전달 사이 crash를 주입한다. 결과 재전달은 멱등 처리하고 외부 mutation 결과 불명은 unknown으로 남긴다. 검증: 봇 예약을 webhook으로 실행하던 중 서버를 멈추면 run·턴은 `interrupted`로 남고 자동 재실행하지 않으며, 재시작 뒤 같은 event 재전송은 새 실행 없이 기존 run과 현재 상태(`interrupted`)를 돌려준다(`tests/integration/schedules.rs::webhook_run_interrupted_by_restart_is_not_replayed_on_resend`). 결과 전달은 턴 종료와 같은 transaction(봇 home 저장)이라 별도 outbox 단계가 없고, 실행 중이던 외부 부작용 도구는 공통 복구 규칙으로 `unknown`(REC·`tests/integration/recovery.rs`).
- [ ] RTE-012 pause/resume/run-once·취소·budget 초과·webhook 중복·담당 봇 변경을 공용 UI와 실제 서버에서 검증한다. routine 실행을 멈추는 것과 이미 실행된 부작용을 취소하는 것을 구분한다.

완료 조건: 명시적으로 활성화한 routine만 제한된 권한으로 실행되고, 결과는 올바른 봇에 중복 없이 표시되며, 승인 필요·실패·불명 상태를 정상 완료로 숨기지 않는다.

#### QUIET · 변경 없는 자동화의 알림 생략

조용한 종료는 저장 생략이 아니라 알림 정책이다. 실패 은폐나 근거 없는 “변경 없음” 판단으로 사용하지 않는다.
제안 결과 상태는 `changed/no_change/failed/needs_approval/interrupted/unknown`이며 실제 schema는 공통 실행 상태와 중복되지 않도록 결과 분류로 연결한다.

- [x] QUIET-001 routine 결과의 실행 상태와 알림 판단을 별도 필드로 정의한다. 모델이 임의 문자열을 출력했다는 이유만으로 성공/no_change를 확정하지 않는다. 검증: `result_class`·`result_evidence`·`notified`를 실행 상태와 별도 필드로 저장(migration 53). 모델이 "변화 없음"이라고 써도 결과가 다르면 changed(`tests/integration/schedules.rs::quiet_policy_skips_notification_only_for_evidenced_unchanged_results`).
- [x] QUIET-002 no_change를 판단할 근거를 routine별로 정한다. 조회 범위·기준 cursor/hash·이전 성공 결과가 없거나 조회 일부가 실패하면 무변경으로 간주하지 않는다. 검증: 근거는 예약별 `quiet_policy=unchanged_result`에서 직전 완료 실행의 최종 답 해시 비교뿐이다. 이전 결과가 없으면 `no_previous_result`, 도구 일부 실패면 `partial_failure`로 변화 있음(`tests/integration/schedules.rs::quiet_policy_skips_notification_only_for_evidenced_unchanged_results`).
- [ ] QUIET-003 모델을 쓰는 변화 분류는 근거 참조를 포함해 schema 검증하고 불확실하면 알림 가능한 결과로 처리한다. 모델 분류만으로 도구 실패 상태를 변경하지 않는다.
- [x] QUIET-004 no_change 결과도 run 이력·비용·완료 시각·근거를 저장한다. 대화/알림에서 축약해도 실행 상세에서는 조회할 수 있게 한다. 검증: no_change도 실행 기록·근거(이전 run ID·해시)·완료 시각·token 사용량을 저장하고 실행 기록 화면에 표시(`tests/integration/schedules.rs::quiet_policy_skips_notification_only_for_evidenced_unchanged_results`, e2e).
- [x] QUIET-005 정책에 따라 no_change의 push·미읽음 증가·대화 미리보기 갱신을 생략한다. 명시적인 사용자 run-once에는 최소 완료 상태를 보여준다. 검증: 자동 실행의 no_change만 알림을 생략하고 담당 봇 미읽음을 늘리지 않으며, 사용자가 직접 실행하면 "완료(변화 없음)" 알림을 남긴다(`tests/integration/schedules.rs::quiet_policy_skips_notification_only_for_evidenced_unchanged_results`). 봇이 아닌 새 대화 예약은 새 대화 자체가 기록이라 목록 표시는 유지한다.
- [x] QUIET-006 failed/needs_approval/interrupted/unknown은 quiet 정책에서 제외한다. 오류 폭주 제한을 적용해도 현재 blocker와 누적 실패를 조회 가능하게 한다. 검증: 실패·승인 필요·중단·결과 불명은 조용한 종료에서 제외하고 항상 알린다(`tests/integration/schedules.rs::quiet_policy_skips_notification_only_for_evidenced_unchanged_results`). 오류 폭주는 기존 연속 실패 backoff·자동 정지로 제한하며 실행 기록과 연속 실패 수를 조회할 수 있다(AUTO-009).
- [x] QUIET-007 알림 판단과 outbox receipt를 원자적으로 기록한다. 기기 재접속·재시도·정책 변경이 이미 처리한 결과의 알림을 반복하지 않게 한다. 검증: 알림 판단(`notified`)과 결과 분류를 실행 종료 처리와 같은 transaction에 기록한다. 실행은 `status=running`일 때 한 번만 종료되므로 재접속·재시도·정책 변경이 이미 처리한 결과의 알림을 반복하지 않는다.
- [x] QUIET-008 옵션 변경·변화 있음·변화 없음·부분 실패·승인 필요·중복 전달을 fixture와 Chromium으로 검증한다. quiet로 줄어드는 것은 알림이며 이미 지출한 모델 비용이 아님을 표시한다. 검증: 옵션 검증·변화 있음/없음·부분 실패·승인 필요·직접 실행을 fixture로 확인(`tests/integration/schedules.rs::quiet_policy_skips_notification_only_for_evidenced_unchanged_results`). webhook 중복 전달은 `webhook_requires_signature_and_runs_each_event_once`. Chromium에서 화면 옵션→같은 결과 두 번→"변화 없음 · 알림 생략(실행·비용은 발생)" 표시와 알림 1건 확인(`web/e2e/workspace.spec.ts`).

완료 조건: 정상 무변경 실행은 사용자를 방해하지 않으면서 이력을 남기고, 확인이 필요한 결과는 quiet 설정으로 사라지지 않는다.

#### ONCE · 개인 문맥을 제외한 단발 CLI

제안 진입점은 동일 Rust 실행 파일의 `exec` subcommand다. 별도 엔진·서비스·Node 런타임을 추가하지 않는다.
초기 범위는 명시적으로 지정한 단일 모델·한 작업이다. 자동 위임·봇·routine·개인 기억을 암묵적으로 시작하지 않는다.
개인 문맥 제외는 파일/네트워크 격리가 아니다. 강한 sandbox가 없다면 없다고 명확히 출력한다.

| 경계 | 제안 계약 |
|---|---|
| 입력 | 명시적 prompt/stdin, 프로젝트 경로, provider/model, 필요한 도구 허용 목록; 설정 우선순위 고정 |
| 기본 제외 | 기존 세션·장기 기억·사용자 스킬·MCP·플러그인·프로젝트 지침 자동 탐색; 필요한 항목은 명시적으로 opt-in |
| 인증 | 명시적 계정 참조 또는 안전한 환경/credential 입력; CLI 인자·로그에 secret 원문을 받거나 출력하지 않음 |
| 저장 | 작업 전용 소유 경로에 최소 receipt·unknown 증거 보존; 기존 개인 DB에 대화를 자동 추가하지 않음 |
| 비대화 권한 | 대화형 승인 창을 띄우지 않음. 사전 허용되지 않은 작업·로그인·CAPTCHA는 명확한 상태로 종료 |
| 결과 | stdout의 최종 결과/버전 있는 JSON과 stderr 진단을 분리; exit code는 실행 상태를 반영 |

- [x] ONCE-001 subcommand·옵션·stdin·상대경로 기준·설정 우선순위를 확정한다. 기존 서버 실행 옵션과 충돌하지 않게 한다. 검증: `grove exec` 하위 명령·전용 parser·`--prompt`/`--stdin`·현재 폴더 기준 상대 경로·새 DB 서버 범위 설정으로 기존 서버 옵션과 분리(RULEBOOK §35, `exec::tests`, `tests/integration/exec.rs`).
- [x] ONCE-002 공용 turn/provider/tool/permission 코어를 호출하는 얇은 CLI 경계를 만든다. 비대화 실행용 두 번째 agent loop를 작성하지 않는다. 검증: 작업 전용 데이터 디렉터리로 같은 서버 코어를 띄우고 공용 API로 턴을 실행한다. 별도 agent loop 없음(`src/exec.rs`).
- [x] ONCE-003 기본 제외 문맥이 실제 요청에 포함되지 않는지 wire fixture로 검증한다. 별도 opt-in한 지침/도구는 출처와 유효 범위를 표시한다. 검증: 실제 모델 요청에 프로젝트 지침이 기본으로 없고 opt-in하면 들어가며 출력 `included_context`에 출처를 남긴다. 개인 대화·기억·배경은 새 DB라 없다(`success_excludes_project_instructions_and_show_does_not_rerun`).
- [x] ONCE-004 명시적 모델 미설정·인증 부재·비지원 capability를 호출 전에 진단한다. 다른 계정·모델을 자동 선택하지 않는다. 검증: 모델·endpoint 미지정은 2, 키 환경변수 부재·비지원 effort는 3으로 모델 호출 전에 끝나고 다른 모델을 고르지 않는다(`input_and_auth_errors_end_before_any_model_call`).
- [ ] ONCE-005 프로젝트 capability·허용 도구·시간/토큰/비용 상한을 적용한다. web search 비활성화가 shell networking 차단을 의미하지 않음을 도움말에 명시한다. 진행: 허용 도구·읽기 전용·token/시간 예산을 적용하고 도움말에 셸 네트워크가 막히지 않는다고 밝혔다. 비용 상한(가격표)은 아직 없다.
- [x] ONCE-006 사전 허용 범위를 벗어난 도구·사람 인증 필요 상황은 needs_approval/needs_input 등의 확정된 비성공 결과로 종료한다. 자동 허용이나 무한 대기는 하지 않는다. 검증: 허용 밖 변경 도구는 턴을 취소하고 `needs_approval`(4)로 끝나며 파일을 쓰지 않는다. 질문 도구는 `needs_input`(4). 무한 대기·자동 허용 없음(`unapproved_tool_needs_approval_and_allowed_tool_runs`).
- [x] ONCE-007 고유 작업 디렉터리·데이터 보존·명시적 run ID의 재조회 계약을 정한다. interrupted/unknown 증거는 기본 임시파일 청소로 지우지 않는다. 검증: 비어 있지 않은 run 디렉터리 재사용 거부, run 데이터·receipt를 지우지 않고 보존, `grove exec show`로 재조회(`success_excludes_project_instructions_and_show_does_not_rerun`).
- [x] ONCE-008 출력 schema와 exit code를 성공·입력 오류·인증/설정 오류·승인/입력 필요·timeout·취소·실행 실패·결과 불명으로 구분한다. `grove.exec.v1`·숫자 코드 0~7과 기존 성공/오류/시간 초과/취소 근거를 유지했다. 46이 실제 MCP 부작용 후 HTTP 200 본문의 transport 유실로 실행 중 unknown(7)을 확인하고, 반복 `exec show`·재제출 거부·서버 재시작에서 파일/receipt 보존·비재호출을 검증했다. 기존 CLI 인수 6개 통과·기존 느린 timeout 1개 ignored를 구분하고, 이후 40 runner 공존 인수의 exec_unknown도 통과했다. 신규 transport 시험은 Linux `/proc` 전용이며 다른 OS 실측 근거는 아니다.
- [x] ONCE-009 stdout JSON에 progress 로그가 섞이지 않게 하고 stderr/파일에도 secret을 제거한다. 출력 pipe 종료 시 실행 취소와 receipt 저장 정책을 정의한다. 검증: stdout에는 JSON 하나만, 키 원문은 출력·진단에 없음, receipt를 출력 전에 저장해 stdout pipe가 닫혀도 결과·종료 코드 유지(`sigterm_cancels_and_closed_stdout_keeps_receipt`).
- [ ] ONCE-010 SIGINT/TERM 및 Windows 종료를 공용 취소 경로에 연결한다. 자식 프로세스 정리와 외부 부작용 결과 불명을 구분한다. 진행: Unix SIGTERM·Ctrl+C를 턴 취소로 연결하고 SIGTERM을 시험했다. Windows 종료는 미검증이다.
- [x] ONCE-011 동일 run 재조회는 실행을 반복하지 않게 한다. 새 CLI 호출은 새 요청임을 명시하고 실패한 CI job의 자동 재시도가 mutation을 중복 실행할 위험을 안내한다. 검증: `exec show`는 receipt만 출력하고 모델을 다시 부르지 않는다. 도움말에 새 호출은 새 요청이며 CI 재시도가 변경 도구를 중복 실행할 수 있다고 적었다.
- [ ] ONCE-012 격리 HTTP fixture와 임시 프로젝트로 정상/실패/승인 필요/취소/timeout/unknown/출력 pipe 종료를 시험한다. Linux x86_64·ARM64·Windows 결과를 각각 기록하고 cross build만으로 실행 검증을 대체하지 않는다. 진행: Linux x86_64에서 격리 fixture로 정상·실패·승인 필요·취소·시간 초과·출력 pipe 종료·강제 종료 뒤 결과 불명 조회를 확인했다. ARM64·Windows 실행은 남았다.

완료 조건: 개인 대화/설정을 섞지 않고 명시적 한 작업을 수행하며, 비대화 환경에서도 권한·취소·불명 결과·기계 판독 출력의 계약을 지킨다.

#### 기능 사이 연결 검증과 출시 제한

- [ ] ENH-001 REC와 FAIR를 함께 검증한다. queued 접수 후 crash, 실행 시작 직전 취소, 최종 commit 실패에서 작업이 유실되거나 두 번 실행되지 않게 한다.
- [ ] ENH-002 CMP와 EFF를 함께 검증한다. 압축 중 effort 판정 완료·모델 변경·취소가 발생해도 과거 provider 요청을 다시 쓰거나 stale 후보를 적용하지 않게 한다.
- [ ] ENH-003 RTE·QUIET·BOT를 함께 검증한다. 담당 봇 비활성/삭제, 부분 실패, 무변경, 결과 전달 재시도에서 출처·알림·비용·권한이 일치하게 한다.
- [ ] ENH-004 ONCE와 REC를 함께 검증한다. 비대화 종료 후 unknown 증거를 재조회할 수 있고 새 CI 실행이 과거 성공을 임의 추정하지 않게 한다.
- [ ] ENH-005 지원 플랫폼별 schema migration·backup/restore·취소·파일 권한을 확인한다. 특정 CPU 전용 판정기 부재가 일반 모델 실행이나 서버 시작을 막지 않게 한다.
- [ ] ENH-006 opt-in 기능을 꺼도 사용자 데이터·복구 증거가 보존되도록 한다. 기능 비활성화는 schema downgrade나 저장 데이터 삭제를 수행하지 않는다.
- [ ] ENH-007 실제 모델 EVAL이 필요한 CMP/EFF와 결정적 fixture로 검증하는 저장/큐/알림 계약의 결과를 분리한다. 미실시 모델 시험·실기기 시험은 미완료로 남긴다.

범위 제외: 이 계획만으로 upstream 자동 업데이트, 외부 서비스 등록, 공개 webhook 노출, 유료 모델 시험, runtime reload, 배포를 수행하지 않는다.
기능을 계획에 채택한 것과 무인 실행을 기본 허용한 것은 다르며, 기존 사용자 승인·deny·소유권 정책이 항상 우선한다.

## 2. 사용자 흐름 중심의 단계와 완료 조건

서버를 모두 만든 뒤 UI를 붙이지 않는다. 각 흐름에 필요한 서버·화면·저장·권한·테스트를 함께 완성한다.
3~33절은 영역별 상세 참조 목록이며, 실행 순서는 아래 흐름이 기준이다.

| 단계 | 사용자 흐름 | 연결할 영역 | 종료 조건 |
|---|---|---|---|
| P0 | 사용할 계정·기기·데이터로 이전 가능성 확인 | INV, SCOPE, DEC, PERF, EVAL, AUTH, PC, ANDROID, MIG | 기본 에이전트 baseline 확보, OAuth·모바일·터미널·데이터 위험 검증 |
| P1 | 연결 → 로그인 → 두 프로젝트 열기 → 최근 탭·분할에서 대화 | ARCH, NET, DB, SEC, AUTH, MODEL, PROJECT, SESSION, UI, RECENT, LAYOUT | 단일 작업공간과 pane별 대상이 분리되고 재시작 후 복원 |
| P2 | 도구 승인 → 실행 → 연결 단절 → 취소/복구 | RUN, TOOL, EXEC, DB, NET, SEC, UI | 누락·중복 mutation 없이 결과 또는 결과 불명 표시 |
| P3 | 기본 워크플로우 → 파일 작업 → 변경 검토 → Git → 에이전트 협업 | FILEUI, GIT, AGENT, CTX, MEMORY, RESOURCE, SETTINGS, EVAL | 기본 에이전트 품질 보존, 개선 후보는 실제 비교 검증 후 채택 |
| P4 | PC에서 시작 → Android/Web으로 이어보기 → 음성/예약/알림 | PC, ANDROID, WEB, AUDIO, AUTO, SETTINGS, USAGE | 기기 이동과 background 복귀 후 같은 서버 상태로 동기화 |
| P5 | 선택 기능 사용 → 업데이트 → 실패 복구 | 승인된 INTEGRATION, BUILD, UPDATE, MIG, PERF | 기능·산출물·복구 검증과 성능 예산 충족 |
| P6 | 기존 설치에서 새 제품으로 일괄 전환 | QA, CUT | 모든 유지 흐름과 데이터 보존 검증 후 전환 |

P0의 위험 시제품과 관련 기준선 측정은 병행할 수 있다. 전체 upstream 조사가 끝나야 최소 흐름을 시작하는 구조는 피한다.
필요한 선행 계약만 확정하고 시작하되, 최종 전환 전에는 전체 기능 분류를 끝낸다.
모든 단계에서 QA를 수행하며 P6에 테스트를 몰아두지 않는다.
진행 순서가 임시 Node 엔진 출시나 핵심 안전 기능의 지연을 허용하지 않는다.
P4의 플랫폼 통합에 앞서 Android·PC의 구조적 제약은 P0 시제품에서 확인한다.

### 필수 인수 시나리오

| ID | 사전 상태와 행동/장애 | 관찰할 결과 | 금지되는 결과 |
|---|---|---|---|
| FLOW-01 | 인증되지 않은 웹페이지가 로컬 서버에 요청 | 인증/origin 정책으로 거절, 기존 정상 연결 유지 | loopback이라는 이유로 실행 허용 |
| FLOW-02 | 실제 사용할 계정으로 로그인 후 첫 대화, 앱 새로고침 | 같은 세션과 최종 답변 복원, 비밀정보 미노출 | 재로그인 요구를 숨기거나 mock 성공을 실제 지원으로 보고 |
| FLOW-03 | 파일 변경 승인 요청을 거부한 뒤 연결 재시도 | 파일 hash 불변, 거부 상태 유지 | 재접속에 따른 자동 승인·실행 |
| FLOW-04 | 승인된 작업의 접수 응답이 유실되어 같은 request ID 재전송 | 동일 작업 ID·최대 한 번 접수, 확정 결과 또는 불명 상태 | 외부 mutation 자동 replay |
| FLOW-05 | 응답 stream 중 단절, 서버 상태 유지 후 재접속 | event cursor로 재생, 메시지 중복/누락 없음 | 새 모델 턴 자동 생성 |
| FLOW-06 | 외부 mutation 실행 직후 서버 강제 종료 | 재시작 후 결과를 확인하거나 결과 불명 표시 | 성공 추정·명령 자동 재실행 |
| FLOW-07 | 승인/실행 중 PC에서 Android로 이동, 앱 process death 후 복귀 | 대기/실행 상태 일치, 알림 탭으로 정확한 세션 이동 | 모바일 background 연결 유지 가정에 따른 데이터 손실 |
| FLOW-08 | 긴 대화를 import한 뒤 열람·지원 모델로 후속 대화 | 원본과 개수/hash/참조 일치, 재개 지원 여부 명시 | 화면 열람 성공만으로 context 재개 성공 주장 |
| FLOW-09 | 작업 중 업데이트 확인, 이후 idle 상태에서 적용 실패 | 확인 중 무중단, 적용 유예, 이전 안전 상태 복구 | 활성 작업 중단·부분 설치 기동 |
| FLOW-10 | 서버만 변경한 릴리스와 동일 입력 재실행 | 영향받은 서버만 빌드, 동일 artifact 재사용 | APK/UI 강제 재빌드·검증본과 다른 바이너리 배포 |
| FLOW-11 | 프로젝트 A/B를 좌우·위아래로 열고 실행 중 포커스·탭 이동 | 각 요청·승인·셸 cwd·파일 변경이 원래 project/session에 귀속 | 전역 현재 프로젝트 변경으로 다른 프로젝트에 실행 |
| FLOW-12 | 최근 탭에서 A/B 전환, 앱 재시작, 폰에서 이어보기 | 마지막 위치·상태·초안 복원, 동시 초안 충돌 안내, 기기별 적합한 배치 | PC 분할 강제 복사·초안 무음 덮어쓰기·화면 닫기로 작업 종료 |
| FLOW-13 | 기본 에이전트 수정 후 기본값 비교·복원·업데이트 | 수정본 보존, 복원 범위 확인, baseline과 후보 품질 비교 | 업데이트로 사용자 지침 덮어쓰기·미검증 프롬프트 기본 적용 |
| FLOW-14 | 설정 검색 후 프로젝트 범위 변경, 서버 저장 실패 주입 | 대상 범위와 미저장 상태 표시, 기존 유효 설정 유지 | 다른 프로젝트 적용·저장 실패를 적용 성공으로 표시 |
| FLOW-15 | 프롬프트 후보가 실제 시험에서 동등/악화/불명확한 결과 | 기존 프롬프트·규칙을 유지하고 후보 미채택 사유 기록 | 느낌·짧은 문장·단일 성공 사례만으로 품질 개선 주장 |
| FLOW-16 | PWA 새 버전 발행 중 기존 탭에서 입력·응답 stream 진행 | 업데이트 안내, 초안 보존, 안전한 시점의 버전 전환·cursor 복원 | 강제 reload·혼합 자산·입력 유실·작업 재실행 |
| FLOW-17 | Windows/Linux 로컬 서버와 Android PWA에서 연결·분할·절전 후 복귀 | 인증된 연결·정확한 프로젝트 대상·알림/재동기화의 실제 지원 확인 | 브라우저 보안 해제·PWA가 OS 서비스를 자동 설치한다고 가정 |

시제품의 실제 모델 호출은 별도 과금 승인 범위에서 수행한다. 사용할 계정 인증이 막혔으면 다른 mock provider 성공으로 위험 검증을 통과시키지 않는다.

## 3. 구현 전에 확정할 결정

- [ ] DEC-001 Windows/Linux PC와 Linux x86_64/ARM64 서버의 최소 OS·ABI·배포판 지원 범위를 정한다.
- [ ] DEC-002 Windows x64 headless 서버를 정식 지원 범위로 포함하고 서비스 실행 방식을 정한다.
- [ ] DEC-003 Android 최소 OS·지원 브라우저·PWA 설치 조건을 정하고, 네이티브 셸을 채택할 때만 WebView·배포 ABI를 확정한다.
- [ ] DEC-004 지원 브라우저와 모바일 브라우저 범위를 정한다.
- [ ] DEC-005 Windows/Linux의 PWA 설치·프로젝트 분할·터미널·파일·링크·로컬 서버 연결과 OS 자동 시작을 실제 브라우저에서 검증한다.
- [ ] DEC-006 Android PWA에서 Web Push·화면 꺼짐/절전 후 복귀·QR·파일 선택·링크 복귀 시제품을 검증한다.
- [ ] DEC-007 필수 기능의 PWA 한계를 재현하면 웹 대안을 먼저 비교하고, 해결되지 않는 플랫폼만 최소 네이티브 셸 도입 여부를 결정한다.
- [x] DEC-008 React + React Router Framework SPA + Vite를 우선 검증하고 공용 UI·pane 상태·PWA 경계를 확정한다. 검증: `migration/RULEBOOK.md` §11, 정적 SPA·CSP·SW·분할 pane e2e.
- [x] DEC-009 Axum + Tokio + 필요한 Tower 계층을 우선 검증하고 SQLite 접근·타입 생성 도구는 지원 환경·동시성·빌드 비용으로 선정한다. 검증: `migration/RULEBOOK.md` §1·§11(Axum/Tokio/tower-http, rusqlite bundled, ts-rs), Rust 통합 시험 전체.
- [x] DEC-010 OAuth 구독 계정의 공식 지원 경로·이용 조건·허용 클라이언트 제한을 확인한다. 검증: 2026-11-11 공식 Anthropic legal/compliance·authentication·headless, OpenAI Codex authentication/non-interactive·Sign in with ChatGPT overview/sign-in 문서를 확인했다. Claude 자체 구독 OAuth 중계 금지와 미수정 CLI 호스팅 조건, OpenAI의 로컬/self-hosted 직접 동적 등록과 별도 호스팅 범위·scope 검증을 구분했다(`migration/RULEBOOK.md` §20의 공식 출처 링크). 문서 확인은 실제 계정·클라이언트 등록 성공 검증이 아니다.
- [x] DEC-011 OAuth가 새 런타임에서 허용되지 않는 경우 공식 SDK/CLI 어댑터 또는 API 키 경로의 비용·의존성을 결정한다. 검증: 기존 미수정 외부 CLI 어댑터·CLI 자체 인증과 별도 과금 HTTP API 키 경로를 유지하고 Node/Python SDK를 새 필수 런타임으로 추가하지 않는다. CLI 계정 파일을 추출·복사하지 않으며 플랜 한도·추가 사용 정책을 그대로 따른다. OpenAI 직접 OAuth를 일괄 금지하지 않고 AUTH-002~009의 별도 지원·보안 검증 범위로 남겼다(`migration/RULEBOOK.md` §20). 의존성 변경·실제 로그인·유료 추론 없음.
- [ ] DEC-012 기존 릴레이와의 호환 유지 또는 교체를 결정하고 외부 서비스 운영 부담을 명시한다.
- [ ] DEC-013 Android 푸시 전달에 필요한 외부 서비스와 서버 측 자격증명 관리 방식을 정한다.
- [x] DEC-014 구제품 wire protocol/플러그인 ABI 호환 계층은 만들지 않고 새 클라이언트로 일괄 전환한다. 새 제품 자체 버전 간 호환 범위를 정의한다. 검증: `migration/RULEBOOK.md` §10(API v1 추가만, protocol 불일치 변경 거부, schema 전진 전용·새 schema 거부), `tests/integration/api.rs::protocol_mismatch_blocks_mutations_but_not_reads`, e2e protocol 배너.
- [ ] DEC-015 기존 TUI·외부 CLI provider·Hub·채널 봇의 실제 사용 여부를 확인하고 유지 범위를 결정한다.
- [ ] DEC-016 브라우저·컴퓨터 자동화의 실행 위치를 서버 PC로 고정할지 명시적인 client capability로 확장할지 정한다.
- [ ] DEC-017 디지털 서명·업데이트 키·Android package ID의 이전 가능성과 새 설치 필요 여부를 정한다.
- [ ] DEC-018 기능 범위와 성능 목표가 확정된 뒤 단계별 작업 크기와 일정 추정치를 산정한다.

## 4. 단일 서버 구조와 실행 수명

- [x] ARCH-001 Rust workspace를 만들고 기본 제품 실행 파일을 하나로 구성한다. 검증: `Cargo.toml`(단일 crate, 실행 파일 `grove`), `tests/integration/cli.rs`.
- [x] ARCH-002 서버 API, 세션/엔진 코어, provider, 도구, 저장을 내부 모듈로 구분한다. 검증: `src/lib.rs` 모듈 경계(API·sessions/runner·provider·tools·store)와 Rust 전체 시험.
- [x] ARCH-003 crate 분리는 의존성·컴파일 경계가 필요한 곳에만 적용하고 기능별 과도한 분할을 피한다. 검증: 단일 crate 결정 `migration/RULEBOOK.md` §1.
- [x] ARCH-004 데몬과 엔진 사이 JSON Lines·중복 세션 객체·별도 Node 프로세스 계층을 제거한다. 검증: `src/runner.rs`가 provider·도구를 같은 프로세스에서 직접 호출(Node·JSON Lines 없음), `tests/integration/turns.rs`.
- [x] ARCH-005 세션 ID, turn ID, tool call ID, event ID의 생성·소유권을 통일한다. 검증: `src/util.rs::new_id`(서버 생성 UUID v7)·DB 이벤트 seq, `tests/integration/turns.rs`.
- [x] ARCH-006 실행 상태와 UI 투영 상태를 분리하고 서버만 실행 상태를 변경한다. 검증: 실행 상태는 서버만 `turns`/`tool_calls`를 변경하고 UI는 이벤트로 재조회(`web/app/state/store.ts`), `tests/integration/turns.rs`.
- [x] ARCH-007 CLI의 `serve/start/stop/status/doctor/version/config/auth/pair` 계약을 정의한다. 검증: `src/cli.rs` 도움말·명령(`doctor` 문제 시 종료 코드 1, `config` 비밀값 없이 실제 적용 설정, `auth token|unlock`, `pair [이름]`은 실행 중 서버에서 기기 토큰 발급·원문 1회 출력). 실제 실행 파일로 서버 전·실행 중·강제 종료 후를 시험(`tests/integration/cli.rs::doctor_config_auth_and_pair_against_running_server`, doctor는 데이터 디렉터리를 만들지 않음, 발급 토큰은 device로 인증).
- [x] ARCH-008 foreground 서버와 background daemon이 동일한 초기화·종료 경로를 사용한다. 검증: `grove start`(process 방식)도 같은 `serve` 경로로 띄우고, 종료는 신호·관리 API 모두 `Server::stop` 한 경로(`scripts/test_update.py` start/stop, `cli::serve`).
- [x] ARCH-009 사용자별 데이터 경로·설정 경로·캐시 경로를 OS 규칙에 맞게 정의한다. 검증: Linux `$XDG_DATA_HOME/grove`(비었거나 상대 경로면 무시)·`~/.local/share/grove`, Windows `%LOCALAPPDATA%\Grove`, 정할 수 없으면 시작 거부(`config::tests::data_dir_follows_os_rules`). 설정은 DB 안, 재생성 캐시는 없어 설정·캐시 경로를 따로 두지 않는다(RULEBOOK §2 데이터 경로).
- [x] ARCH-010 로컬 서버 중복 기동 방지, 잠금, stale lock, 포트 충돌을 처리한다. 검증: `tests/integration/api.rs::second_server_on_same_data_dir_is_refused`, `port_conflict_is_reported`; OS 파일 잠금이라 프로세스 사망 시 stale lock 없음.
- [x] ARCH-011 프로세스 존재·API 준비·인증 가능·모델 사용 가능 상태를 각각 표시한다. 검증: `grove doctor`가 `process`(데이터 디렉터리 잠금·pid)·`api`(health)·`auth`(소유자 토큰 whoami)·`models`(프로필별 마지막 연결 확인 결과, 진단 중 유료 호출 없음)를 따로 보고하고 앞 단계 실패 시 뒤 단계는 `skipped`(`tests/integration/cli.rs`). 화면에서는 기존 연결 배너·프로필별 연결 확인 결과로 표시.
- [x] ARCH-012 정상 종료 시 신규 작업 접수 중단, 실행 정리, 기록 flush, 연결 종료 순서를 보장한다. 검증: `Server::stop` 순서 = shutdown 신호(신규 접수 중단·SSE shutdown 이벤트) → 실행 턴 정리 → 작업·터미널 종료 → 연결 종료 대기(10s) → WAL TRUNCATE checkpoint. 재시작 시험(`tests/runner*`, `tests/integration/schedules.rs`), 업데이트 정지(`scripts/test_update.py`).
- [x] ARCH-013 Linux signal과 Windows 종료 이벤트에 같은 종료 정책을 적용한다. 검증: 원인을 Interrupt(SIGINT / Ctrl-C·Ctrl-Break)·Terminate(SIGTERM / CTRL_SHUTDOWN)·ConsoleClosed(SIGHUP / CTRL_CLOSE)로 묶고 같은 종료 순서를 쓰며, OS가 곧 강제 종료하는 원인은 연결 대기를 3초로 줄여 flush까지 끝낸다. 정리 중 요청이 다시 오면 즉시 종료(130), Windows 로그오프는 종료하지 않음(`server::Shutdown`). 이전에는 SIGHUP을 처리하지 않아 터미널을 닫으면 정리 없이 죽었다. 실제 실행 파일에 세 신호를 보내 정상 종료 코드·원인 기록·WAL checkpoint 확인(`tests/integration/cli.rs::signals_take_the_same_graceful_shutdown_path`), Windows는 교차 빌드로 컴파일 확인(실제 Windows 이벤트 시험은 Windows 환경 필요). Rust 전체 315개 통과.
- [x] ARCH-014 CPU 작업과 blocking I/O를 async executor에서 분리하고 무제한 thread 생성을 막는다. 검증: SQLite·파일 도구·PTY·관찰 작업은 `spawn_blocking`, blocking 스레드 최대 64(`cli::serve`), DB 쓰기는 연결 1개 직렬화.
- [x] ARCH-015 모델 연결 풀·카탈로그·도구 인덱스를 서버 단위로 공유한다. 검증: provider HTTP client를 timeout 값별 전역 1개로 공유해 연결 풀 재사용(`provider::client_tests::clients_are_shared_per_timeout`), 도구 정의는 코드 고정 정적 목록(`tools::specs`), 모델 프로필·카탈로그는 서버 DB 단일 출처로 세션별 복제 없음.
- [x] ARCH-016 세션별 상주 프로세스 없이 비활성 세션을 unload하고 필요 시 복원한다. 검증: 세션은 DB에만 있고 세션별 상주 프로세스·메모리 상태 없음(진행 중 partial만 메모리), 대화 50개 idle 16MB(RULEBOOK §15).
- [x] ARCH-017 서버 headless 설치에 UI/WebView·Node·Python을 기본 필수로 넣지 않는다. 검증: 서버 패키지 = 실행 파일 + 정적 웹 + licenses(`build.py package`), UI/WebView·Node·Python 런타임 불필요.
- [x] ARCH-018 외부 도구가 필요할 때만 의존성을 진단하고 설치를 명시적으로 안내한다. 검증: 서버 시작·doctor에서는 미리 검사하지 않고, git·셸(bash/sh/zsh/pwsh/powershell/cmd)·CLI provider(claude/codex) 실행이 실패했을 때만 진단해 무엇에 필요한지와 OS별 설치·셸 변경 방법을 알린다(`dependency_missing`·424, details `program`·`purpose`·`install`·`auto_install: false`, `src/deps.rs`). 자동 설치 없음. 빈 PATH 서버로 Git 조회·백그라운드 작업·CLI 연결 확인 시험(`tests/deps.rs`), 권한 오류는 설치 안내 대상 아님(`deps::tests`). Rust 전체 318개 통과.

## 5. 공용 프로토콜·연결·호스트

근거: S01, S07, S11.

- [x] NET-001 버전 handshake와 기능 capability 협상을 정의한다. 검증: protocol 버전은 모든 요청·응답 헤더·health·이벤트 `hello`로 주고받고 다르면 변경 요청을 막는다(기존). 기능 목록은 `grove::CAPABILITIES` 한 곳에서 정의해 health·`hello`·`grove version --json`이 같은 값을 알리고, 클라이언트가 `x-grove-require`로 밝힌 기능이 없으면 조회·변경을 실행하지 않는다(`capability_missing`, `tests/integration/api.rs::capability_negotiation_advertises_and_enforces_required_features`). 화면은 `hello`의 목록으로 기능을 숨기고 요청에 필요한 기능을 붙인다(`useCapability`, `web/app/state/capabilities.test.ts`, `web/e2e/worktrees.spec.ts` 기능 미지원 서버 흉내). 회귀: Rust 319개·Vitest 30개·Playwright 89개(opt-in 7·2개 제외).
- [x] NET-002 Rust 계약에서 TypeScript 타입과 런타임 검증 정보를 생성한다. 검증: `tests/integration/ts_bindings.rs`가 ts-rs 선언과 `web/scripts/contract-metadata.mjs`의 런타임 metadata를 함께 생성·drift 검사한다. 미지원 구문은 생성 실패로 처리하고 nullable·optional·배열·참조·중첩 필드를 보존한다. `parseContract`는 SSE 이벤트 적용 전과 명시적인 HTTP 계약 요청에서 응답을 검사하며 추가 필드는 허용한다. 선택 검사: Rust `ts_bindings`·`api` 23개, Vitest 검증·capability·이벤트 10개, 타입 검사, worktree E2E 2개 통과.
- [x] NET-003 request ID, timeout, 표준 오류 코드, 취소 응답을 정의한다. 검증: `web::request_context`가 UUID request ID·tracing span과 비정형 HTTP 오류의 표준 envelope를 제공한다. 공용 JSON·바이너리 요청은 body 수신까지 timeout·사용자 취소를 적용하고 전송된 변경의 결과 불명·같은 idempotency key를 보존한다. 응답 대기 취소와 실행 취소 접수·최종 상태를 `migration/RULEBOOK.md` §4에서 구분한다. 선택 검사: Rust `http_contract`·`api` 23개와 `tasks`·`turns` 41개, Vitest 클라이언트·검증 12개, 타입 검사, 작업 응답 유실·worktree E2E 5개 통과. 추가 회귀: 응답 유실 뒤 실행 상태 변화가 같은 글을 새 followup으로 만드는 결함과 기본 모델이 새 등록으로 바뀌는 결함을 재현·수정했다. Composer는 전송 옵션·위치·키를 snapshot으로 보존하고 실제 사용한 기본 모델을 고정한다. 변경 없는 재확인은 현재 실행 상태·capability와 무관하게 원래 요청을 확인하며, 글·옵션·첨부 변경은 새 요청이다. `sendOptions` Vitest 9개·타입 검사와 응답 유실/반대 방향 followup·기본 모델·기존 첨부/queue/steer/interrupt E2E 12개 통과. 새 followup 시험의 이중 취소 cleanup 409를 수정한 뒤 해당 시험을 재검증했다. 새로고침 후 불명 요청 snapshot 복원은 이 변경의 범위가 아니다.
- [x] NET-004 HTTP 요청·WebSocket 이벤트·파일 전송의 역할을 고정한다. 검증: 역할 결정 `migration/RULEBOOK.md` §2(HTTP 요청·SSE 이벤트·터미널 전용 WebSocket).
- [x] NET-005 로컬·LAN·VPN·원격에서 같은 API를 사용한다. 검증: 하나의 `/api/v1` router와 동일 origin 웹앱을 사용하며 외부 listen·Host 허용 목록·앞단 TLS 종료는 설정으로 분리한다. `tests/integration/network.rs`에서 실제 wildcard TCP 서버에 로컬·LAN·VPN·원격 authority의 Host/Origin을 보내 같은 인증·상태·idempotency 응답·SSE handshake와 Secure 쿠키를 확인하고 다른 Host/Origin을 거절했다(1개 통과). 실제 VPN 라우팅·방화벽·TLS 인증서 검증을 대신하지 않는다.
- [x] NET-006 이벤트 순서 번호와 재접속 cursor를 구현한다. 검증: `src/events.rs`(seq·Last-Event-ID/cursor), `tests/integration/api.rs::sse_cursor_replay_without_duplicates`.
- [x] NET-007 이미 수신한 이벤트의 중복 적용을 방지한다. 검증: 서버 `seq > cursor` + 클라이언트 `Cursor.accept`, `web/app/state/events.test.ts`, mutation M8.
- [x] NET-008 보존 기간 밖 cursor는 snapshot 재동기화로 처리한다. 검증: `tests/integration/api.rs::sse_expired_cursor_requires_resync`, 클라이언트 `onResync` 전체 재조회.
- [x] NET-009 화면에서 구독하는 세션만 상세 스트림을 전송한다. 검증: partial snapshot은 구독 세션에만 전송, `tests/integration/turns.rs::text_turn_streams_partial_then_persists_answer`.
- [x] NET-010 연결별 bounded queue와 느린 클라이언트의 backpressure·재동기화를 구현한다. 검증: SSE 연결별 bounded channel(64)·200개 배치 재생으로 느린 클라이언트 backpressure, 보존 범위 밖·미래 cursor는 `resync`(`tests/integration/api.rs::sse_expired_cursor_requires_resync`).
- [x] NET-011 heartbeat, 연결 끊김 감지, 지수 backoff, jitter를 구현한다. 검증: SSE heartbeat 15초(`KeepAlive`), 클라이언트 끊김 감지 후 지수 backoff + jitter·상한 30초 재접속(`web/app/state/events.test.ts`).
- [x] NET-012 클라이언트 재접속이 실행 중인 모델·도구 호출을 재시작하지 않게 한다. 검증: 턴·도구 실행은 연결과 독립된 서버 task, 탭 닫기·재접속 후에도 계속 실행(e2e "봇 대화 탭을 닫아도 서버 실행은 계속되고…"), 재접속은 cursor 재생만.
- [x] NET-013 여러 기기의 동시 접속과 동일 승인·설정 충돌을 처리한다. 검증: `tests/integration/multi_device.rs`가 서로 다른 기기 토큰의 동시 설정 저장·승인 경합·기기별 idempotency 범위와 부작용 1회 실행을 확인한다. `ScopedSettings`는 SSE로 최신 값이 도착해도 편집 시작 revision을 유지하고 충돌한 초안을 보존하며 최신 값 사용·명시적 덮어쓰기를 제공한다. 두 독립 브라우저 context에서 조용한 덮어쓰기(409 대신 200)를 먼저 재현한 뒤 수정했다(`web/e2e/multi-device.spec.ts`). 선택 Rust 5개, 타입 검사, 다중 기기·기존 범위 설정 E2E 4개 통과. 셸 부작용 경합 시험은 Unix 대상이다.
- [x] NET-014 호스트 추가·수정·삭제·별명·최근 연결을 구현한다. 검증: 로그인 전·후의 호스트 관리에서 정규화한 HTTP(S) origin·별명과 최근 열기 기록을 현재 origin의 브라우저에 저장한다(`web/app/state/hosts.ts`, `web/app/components/Hosts.tsx`). URL 자격증명·경로·query·fragment와 중복·초과 등록을 거절한다. 최근 기록은 연결 성공이 아닌 열기 시각으로 명시하고 주소 변경 시 초기화한다. 목록 삭제는 서버 데이터·인증을 폐기하지 않는다. 호스트 상태 단위 15개와 실제 UI 등록·수정·삭제·새로고침·390px·Escape focus 복귀 E2E 통과. 초기 E2E의 focus 복귀 실패는 native dialog를 먼저 닫도록 수정한 뒤 호스트 E2E 2개·타입 검사를 재실행해 통과했다.
- [x] NET-015 호스트 전환 시 이전 요청·구독 결과가 새 호스트 화면에 섞이지 않게 한다. 검증: 호스트 선택은 해당 origin의 독립된 새 탭(`noopener noreferrer`)에서 실행하며 API base·인증·메모리 cache를 전역 전환하지 않는다. 원래 탭의 실행·초안은 유지하고 각 탭이 자기 origin의 API·SSE·파일·PTY에만 접속한다(`migration/RULEBOOK.md` §4). 같은 hostname의 다른 포트끼리 refresh 쿠키를 덮어쓰던 결함을 Rust 시험으로 먼저 재현하고 authority별 이름으로 분리했다. 기존 쿠키는 다음 refresh에서 회전·이전한다(`tests/integration/hosts.rs`). 실제 서버 두 개로 로그인·지연 응답·초안·새로고침·한쪽 API 실패/복구의 격리를 확인했다(`web/e2e/hosts.spec.ts`). 선택 Rust `hosts`·`api`·`network` 23개, Vitest 호스트·클라이언트·정리 23개, 타입 검사, 호스트·연결·로그아웃 E2E 6개 통과(통과 근거 재사용 포함). 브라우저 쿠키는 포트별 비밀 전송 경계가 아니므로 신뢰하지 않는 서버는 별도 hostname으로 운영한다. 기존 bundle 크기·React Router future flag 경고는 남아 있다.
- [x] NET-016 QR와 페어링 링크 생성·스캔·만료·폐기·재발급을 구현한다. 검증: 소유자 설정의 페어링 UI가 5분짜리 일회용 코드·QR·링크를 발급하고 사진 스캔·대상 확인·등록을 연결한다(`src/pairing.rs`, `web/app/components/Pairing.tsx`). migration 37의 hash·만료·폐기·소비·기기 연결을 transaction으로 저장하며 재발급은 이전 링크를 원자적으로 폐기한다. 등록 경합에서 기기·브라우저 한 쌍만 만들고 일반 기기 권한만 발급한다. 기존 기기 폐기로 자식 브라우저도 차단하며 이미 로그인된 브라우저의 인증·초안을 덮어쓰지 않는다. 재시작·만료·폐기·재발급·권한·경합·대기 제한 회귀와 실제 QR 이미지 스캔·링크 진입·같은 탭 hash 변경 E2E 통과. 초기 타입 오류와 같은 탭 재발급 링크 처리 실패를 수정하고 영향받은 웹 검사를 재실행했다. 실기기 카메라 선택은 미검증이며 파일 스캔 시험과 구분한다.
- [x] NET-017 페어링 링크·QR·로그에 비밀번호나 장기 자격증명을 넣지 않는다. 검증: 링크는 서버 origin과 fragment의 256-bit 일회용 코드만 포함하고 주소의 fragment는 최초 진입·동일 탭 변경 때 즉시 제거한다. QR 사진은 브라우저 내부에서만 처리한다. 코드 원문은 최초 발급 응답에서만 표시하고 idempotency에는 `code_redacted`, DB에는 hash, 이벤트·감사 로그에는 비밀 없는 metadata만 저장한다(`tests/integration/pairing.rs`). 장기 기기 토큰 원문은 등록 응답에도 없고 기존 HttpOnly refresh·메모리 access 자격만 사용한다. 등록은 자동 refresh·재시도하지 않으며 응답 유실은 새로고침과 소유자의 기기 목록 확인·폐기·재발급으로 복구한다. 선택 Rust `pairing`·`api`·`hosts`·`network`·`storage`·`task_logs`·`cli`·`ts_bindings` 67개, 관련 Vitest 45개(클라이언트 수정 후 10개 재실행 포함), 타입 검사, 페어링·호스트·연결·로그아웃 E2E 8개 통과. 추가한 `qrcode@1.5.4`·`jsqr@1.4.0`은 지연 로드하며 라이선스 검사·기존 notice 갱신 통과. `npm audit`의 기존 Vitest 계열 critical 2·moderate 1과 기존 bundle·Router 경고는 남아 있고 의존성 업그레이드는 하지 않았다.
- [x] NET-018 기기별 인증 토큰 발급·목록·폐기·분실 기기 해제를 구현한다. 검증: `tests/integration/api.rs::devices_issue_list_revoke`, `device_token_redacted_on_replay`, `browser_login_refresh_logout`.
- [ ] NET-019 릴레이 연결·인증·재연결·비밀번호 재설정·기존 연결 폐기를 구현한다.
- [ ] NET-020 릴레이 로그인 실패 횟수·잠금의 영속성과 로컬 복구 경로를 유지한다.
- [ ] NET-021 기존 5회 실패 잠금 정책 유지 또는 변경을 결정하고 보안 회귀를 검증한다.
- [x] NET-022 릴레이의 암호화·신뢰 경계를 확인하고 중계자가 볼 수 있는 데이터를 명시한다. `src/e2ee.rs`의 앱↔데몬 E2EE는 Ed25519 pin·연결별 X25519·HKDF-SHA256·방향별 AES-256-GCM과 순번 nonce를 사용한다. 중계자는 연결 주소·시각·크기를 볼 수 있지만 API·로그인·SSE·파일·터미널 본문은 복호화하지 못한다. 데몬·AI 제공자와 웹앱 JavaScript 배포자는 별도 신뢰 대상이다. `grove connect-link wss://서버/api/e2ee --data-dir 경로`는 `https://grove.choondoggy.com`용 공개키 고정 링크를 만들고, 기존 5분 일회용 페어링은 같은 경로에서 동작한다. 원격 refresh 자격은 브라우저 IndexedDB의 non-extractable AES 키로 봉인한다. 로컬 직접 접속은 유지하고 외부/TLS 입구의 평문 API는 426으로 거절한다. Rust E2EE·network·pairing·Origin 회귀, 웹 타입·전송 단위 검사, 모바일 viewport 페어링/파일·실제 TLS proxy 로그인/재접속/터미널 E2E 통과. 운영 WSS 주소·Cloudflare Tunnel/Pages 배포·실기기·독립 암호 프로토콜 감사는 미검증이며, 이 변경은 운영 배포를 포함하지 않는다.
- [ ] NET-023 SSH 접속·터널 기능의 실제 노출을 조사하고 유지 시 host key 검증·인증·재연결을 구현한다.
- [x] NET-024 원격 명령 접수, 서버 저장, 앱 전달, 사용자 열람 상태를 구분한다. 검증: 접수는 기존 commit 후 영속 receipt·`202` 계약을 유지하고 실행 완료로 취급하지 않는다. 결과 알림의 저장(`created_at`)·인증된 앱의 최초 확인(`delivered_at`)·명시적 읽음/모두 읽음(`read_at`)을 분리했다(`src/notifications.rs`, migration 38, `web/app/components/NotificationsPanel.tsx`). 목록 조회·SSE 전송은 전달로 간주하지 않으며 확인이 없으면 미확인, 기능 미지원이면 미지원으로 표시한다. 결과 참조 `ref_id`로 원래 run과 연결하고 알림이 없는 직접 응답의 앱 도착을 추정하지 않는다. 전달 batch는 100개 상한·ID 집합 정규화·기존 idempotency transaction을 사용하고 재전송 시 최초 상태·응답을 보존한다. 읽음 이벤트 저장 실패에도 읽음만 남던 결함을 먼저 재현하고 상태·이벤트를 같은 transaction으로 수정했다. 초기 E2E의 시험 예약 정리 API 오류를 수정한 뒤 명령 접수·저장·앱 전달·열람·네트워크 실패/재확인·모델 재실행 없음과 기존 예약 UI 흐름을 확인했다. 선택 Rust `notifications`·`schedules`·`api`·`storage`·`task_logs`·`cli`·`ts_bindings` 69개, 관련 Vitest 10개, 타입 검사, 새 전달 E2E 2개·기존 예약 E2E 1개 통과(변하지 않은 근거 재사용 포함). 전달·읽음은 기존 단일 사용자 서버의 공유 상태이며 모든 기기의 수신·주의 집중을 보장하지 않는다(`migration/RULEBOOK.md` §4). 기존 bundle·Router 경고는 유지한다.
- [x] NET-025 호환되지 않는 버전은 명확히 거절하고 업데이트 안내를 제공한다. 검증: `X-Grove-Protocol` 불일치 변경 요청은 `409 protocol_mismatch`, 화면은 새로고침 배너(`tests/integration/api.rs::protocol_mismatch_blocks_mutations_but_not_reads`, e2e protocol 배너), DB schema가 더 새로우면 시작 거부.

## 6. 저장·트랜잭션·복구

- [x] DB-001 SQLite schema version과 순방향 migration을 구성한다. 검증: `src/store.rs::MIGRATIONS`(user_version 순방향), `tests/integration/api.rs::newer_schema_is_refused`.
- [x] DB-002 프로젝트·세션·턴·메시지·도구 실행·승인·이벤트 테이블을 정의한다. 검증: `src/store.rs` migration 1·3, `tests/integration/turns.rs`.
- [x] DB-003 모델/계정 참조·설정·사용량·예약·백그라운드 작업 테이블을 정의한다. 검증: `model_profiles`·`secrets`(모델/계정 참조), `settings`, 턴별 `usage`, `schedules`·`schedule_runs`, `tasks` 테이블(migration 1~12, `store::tests::migrations_are_append_only`), 각 API 시험(`tests/{settings,usage,schedules,tasks}.rs`).
- [x] DB-004 대화 표시 기록과 모델 입력 표현을 분리하되 공통 ID로 연결한다. 검증: messages의 같은 id 행에 content/model_input을 분리 저장하고 표시 API는 content만 반환한다. 서버 재시작 후 모델 입력 미리보기와 실제 로컬 provider 요청이 model_input을 사용하며 원본 화면 기록을 유지한다(`tests/integration/context.rs::display_and_model_input_share_identity_but_keep_distinct_content_after_restart`).
- [x] DB-005 요청 receipt를 영속 저장한 뒤 접수 성공을 응답한다. 검증: `src/idem.rs`(commit 후 응답), `tests/integration/api.rs::idempotency_replay_conflict_and_missing_key`.
- [x] DB-006 상태 변경과 전달할 이벤트를 같은 트랜잭션에 기록한다. 검증: `events::append`를 같은 transaction에서 호출(`idem::run`), `tests/integration/api.rs::sse_*`.
- [x] DB-007 DB 기반 outbox 전달을 구현하고 별도 메시지 브로커를 두지 않는다. 검증: SQLite `events` outbox + SSE, 브로커 없음, `tests/integration/api.rs::sse_cursor_replay_without_duplicates`.
- [x] DB-008 클라이언트 요청 idempotency key와 결과 조회를 구현한다. 검증: `tests/integration/api.rs::idempotency_replay_conflict_and_missing_key`, `tests/integration/turns.rs::one_active_turn_per_session_and_idempotent_create`.
- [x] DB-009 외부 부작용은 exactly-once를 보장한다고 주장하지 않고 불확실 결과를 보존한다. 검증: `tests/integration/turns.rs::crash_during_tool_marks_unknown_and_requires_review`, mutation M4.
- [x] DB-010 WAL·busy timeout·checkpoint·쓰기 직렬화 정책을 정하고 잠금 경합을 시험한다. 검증: RULEBOOK §13(WAL·쓰기 연결 1개·busy timeout 5초 후 retryable busy·자동/종료 시 TRUNCATE checkpoint), `tests/integration/db_lock.rs::short_lock_waits_and_long_lock_returns_retryable_busy`.
- [x] DB-011 검색·목록·사용량 조회에 필요한 인덱스와 cursor pagination을 구현한다. 검증: migration 13에 `notifications(created_at,id)`·`messages(created_at)` 인덱스 추가, 주요 조회(알림·메시지 페이지·사용량 기간·프로젝트별 대화·이벤트 재생·도구 호출·예약 due)의 query plan이 전체 scan·임시 정렬 없이 인덱스 사용(`store::tests::hot_queries_use_indexes`), 대화 검색·메시지는 cursor, 알림은 `(created_at,id)` keyset cursor(`tests/integration/api.rs::notifications_paginate_by_keyset_cursor`).
- [x] DB-012 전체 히스토리 대신 필요한 페이지·컨텍스트 구간만 메모리에 적재한다. 검증: `sessions::visit_model_history`가 필요한 입력 표현을 한 행씩 읽고 압축 이전·fork 경계 이후 구간을 제외한다. `history`의 공통 순차 변환기가 도구 짝·중단 결과·비동기 note·연속 user 병합을 유지하며 미리보기는 선택한 페이지와 항목당 4000자만 보관하고 사용량 추정은 본문을 누적하지 않는다. 실제 모델 호출은 필요한 활성 컨텍스트만 보관하며 표시 원본과 입력 표현을 중복 적재하지 않는다. 미리보기 시간은 의미상 메시지 수를 계산하기 위해 활성 구간에 비례하며 SQL LIMIT만으로 자르지는 않는다. 다단계 fork의 과거 압축 경계·Unicode·전체 개수·원본 보존을 확인했다. 선택 단위 5개·통합 71개(`model_input_pages`·`context`·`turns`·`tasks`·`agents`·`attachments`)와 컨텍스트 E2E 1개 통과.
- [x] DB-013 첨부파일·로그 blob의 파일 경로, 소유권, 크기, hash, 참조 수를 저장한다. 검증: 변경 blob의 hash 기반 정규 저장 경로·크기·file_changes 참조(migration 29·30), 첨부의 프로젝트·업로더·저장 key·크기·SHA-256·이미지 치수·메시지/대기열 FK 참조(migration 31~33), 작업 로그의 상대 저장 key·크기·SHA-256·보관 상태·task FK 소유권을 저장한다(migration 34). 소유 프로젝트/세션·참조 수는 관계에서 계산한다. 이전 로그 이관·재시작·원문 손상·누락·만료 검증(`tests/{attachments,task_logs,storage}.rs`, RULEBOOK §25), Windows x64/ARM64 Linux 교차 빌드와 격리 Wine 로그 실행·hash 조회·손상 거부 확인. 실제 OS/기기 검증은 PC·QA 범위로 유지한다.
- [x] DB-014 파일 생성과 DB commit 중간 실패의 orphan·누락 복구를 구현한다. 검증: 변경 blob·첨부의 고아 원문/소유 staging은 1시간 유예 후 정리하고 참조 원문을 보존하며 누락·상한 초과 metadata는 사용 불가로 전환한다. 손상 blob 재사용·hash/크기/일반 파일 확인·symlink/Unix hardlink/FIFO 거부, 첨부 참조 transaction 롤백, 작업 로그·직접 작업 시작의 실패/중단 복구를 확인했다(`tests/{storage,attachments,task_logs,task_start}.rs`). 휴지통은 부작용 전 결과 불명 접수와 migration 35 완료 journal로 intent/최종 DB 실패·metadata 제거 중단·250행 cursor·34→35 이관을 복구한다. undo/redo는 두 동작×5개 실패 지점(접수/완료 SQL·실제 COMMIT·이벤트), 파일 도구는 blob metadata·변경 이력·이벤트·실제 COMMIT 실패 후 원문 보존·전체 DB 롤백·재시작 unknown·재실행 금지를 확인했다. 탐색기 저장·폴더 생성·이름 변경·복제도 부작용 전 접수와 완료 receipt/이벤트를 적용하고 네 동작×5개 실패 지점(20개 경우), 동시 동일 키·입력 충돌·키 누락·재시작·중단 복제 원문 보존을 검증했다. 관련 Rust 통합 48개·복제 충돌/다른 staging 보존 단위 1개, Chrome 13개(새 파일 복구 6개 포함), 웹 타입/빌드, Windows x64/Linux ARM64 교차 빌드, 격리 Wine의 파일 작업 4개와 undo/redo·파일 도구 실패 시험이 통과했다. 실제 Windows/ARM64 기기 실행은 PC·QA 항목에 유지한다. 상세 계약·이전 검증은 RULEBOOK §23~26.
- [x] DB-015 DB 손상·디스크 부족·권한 오류를 숨기지 않고 안전한 읽기/복구 상태로 전환한다. 검증: SQLite FULL·READONLY/PERM·CORRUPT/NOTADB·IOERR/CANTOPEN을 구분하고 첫 치명 오류 후 DB 작업을 차단한다. 서버는 새 접수를 막고 모델·작업·PTY를 중지하며 저장하지 못한 결과는 재시작 시 unknown/interrupted로 유지한다. `health`는 `recovery_required`와 원인을 표시하며 자동 재시도·자동 수리·원본 덮어쓰기·자동 정상화는 하지 않는다. `grove doctor --offline`은 서버·migration·키 발급 없이 읽기 전용 무결성 검사를 하고 별도 복원을 안내한다. `tests/integration/recovery.rs`는 실제 SQLite page 한도 FULL, query_only 쓰기 거부, 손상 원본·구버전·없는 경로 보존, I/O 오류 주입, 복구 HTTP 차단, 늦은 PTY 회수·실행 중지·재시작 결과 불명을 검증한다(6개). 관련 선택 단위 3개·통합 110개 및 응답 유실·worktree E2E 5개 통과. 실제 디스크·장치 I/O 장애와 Windows OS 장애 유도는 미검증이다.
- [x] DB-016 백업 중 실행·쓰기 일관성을 보장하는 snapshot 방식을 구현한다. 검증: SQLite online backup API(`src/backup.rs`), `tests/integration/cli.rs::snapshot_and_restore_into_new_directory`. 후속 안전성 수정: 기존 고정 `*.partial`을 지우던 결함과 dangling symlink 대상을 덮어쓰던 결함을 재현한 뒤 고유 private staging·원자적 덮어쓰기 금지 게시로 바꿨다. 실패 시 원본·다른 파일 보존, staging 정리, Unix 0600 권한을 확인했다(`tests/integration/backup.rs` 3개·CLI 회귀 7개 통과).
- [x] DB-017 백업 복원은 별도 candidate 데이터 경로에서 검증하고 원본을 덮어쓰지 않는다. 검증: `tests/integration/cli.rs::snapshot_and_restore_into_new_directory`(비어 있지 않은 대상·손상 snapshot 거부, 원본 불변).
- [x] DB-018 보관·휴지통·명시적 영구 삭제·보존 기간을 정의한다. 검증: 대화 자동 삭제 없음, 파일 휴지통 목록·복원·경로 확인 후 영구 삭제, 기본 무기한/설정된 보존 기간, 결과 불명 보존 정책을 구현했다(RULEBOOK §23). Linux API·서버 재시작·서로 다른 파일 시스템(폴더 권한·symlink 보존)·실제 Chrome의 응답 유실/두 창 동기화 검증 완료(`tests/{storage,projects,api}.rs`, `web/e2e/trash.spec.ts`). Windows x64 교차 빌드와 Wine에서 메타데이터 파일명·덮어쓰기 거부·삭제/복원/영구 삭제 재전송·폴더 영구 삭제도 확인했다. 실제 Windows OS 검증은 PC·QA 항목에서 별도로 유지한다.
- [x] DB-019 로그 회전·첨부파일 정리·DB 정리를 제한된 자원으로 수행한다. 검증: GC는 디렉터리 항목을 포함해 종류별 cursor로 최대 2500항목/행을 검사하며, 이벤트·완료 receipt는 각각 2000행씩 정리한다. 참조 첨부·결과 불명 receipt·실행 중/unknown 로그는 보존한다. 작업 stream은 8MiB, 이전/중단 로그 hash는 호출당 32MiB로 제한한다. 휴지통 metadata는 256KiB까지만 읽고 정리 stack은 64단계로 제한한다. 깊이 초과는 needs_review로 남겨 다른 항목 정리를 계속하며, 이벤트 저장 실패·재시작 후에도 원문을 보존한다. 새 관리 CLI의 파일 로그는 현재 파일+보관본 3개를 각 2MiB(합계 8MiB), 포맷 단계부터 이벤트 16KiB로 제한한다. 대용량 이전 로그는 최대 2MiB tail만 복사하고 고정 staging의 소유 형식·크기·Unix 권한을 검사해 중단을 복구한다. 자세한 정책과 이전 CLI 적용 범위는 RULEBOOK §23·26. 관련 Rust 통합 72개·단위 15개·실제 Chrome 휴지통 2개, Windows x64·Linux ARM64 교차 빌드, 격리 Wine의 1GiB 로그 정규화·중단 staging·중복 writer 거부·5회 시작/종료·보관본 교체·8MiB 상한·다른 staging 보존을 확인했다. `scripts/test_update.py`의 새 설치·기존 설치 전환·변경 없음·활성 작업 유예·실패 복구와 중복 시작/PID 보존도 통과했다. 실제 Windows·ARM64 OS 검증은 PC·QA 항목에 유지한다.
- [x] DB-020 설정 저장에는 revision 검사를 적용해 여러 기기의 변경 덮어쓰기를 방지한다. 검증: 설정 PUT은 `expected_revision` 불일치 시 409와 현재 적용값을 반환(`tests/integration/settings.rs`), 프로필·정의·봇·예약도 revision 검사.

## 7. 인증·권한·격리

- [x] SEC-001 기본 바인딩은 loopback으로 하고 외부 listen은 명시적 설정을 요구한다. 검증: 기본 `127.0.0.1:7740`(`src/config.rs`), 외부 listen은 `--listen`/`GROVE_LISTEN` 명시.
- [x] SEC-002 loopback 요청도 인증하고 임의 웹사이트의 로컬 서버 접근을 차단한다. 검증: `tests/integration/api.rs::health_is_public_and_api_requires_token`, `cross_site_and_foreign_host_are_rejected`, mutation M1.
- [x] SEC-003 원격 연결 TLS와 WebSocket origin 검사를 구현한다. NET-022의 E2EE 도입 후 TLS 종료만으로 원격 API를 허용하지 않는다. `GROVE_TLS_TERMINATED=1` 또는 외부 바인딩에서는 `/api/e2ee`로 연결하며 외부 Host/port를 보존하고 `GROVE_ALLOWED_HOSTS`를 설정한다. 브라우저 Origin은 같은 origin·명시한 개발 origin·Pages 앱 `https://grove.choondoggy.com`만 허용한다. 위조 forwarded/내부 bridge 헤더, 키 불일치, 평문 frame, 변조·재전송을 거절한다. 기존 로컬 HttpOnly 쿠키 인증·Origin·일회용 터미널 티켓 검사는 유지한다. `tests/integration/e2ee.rs`, `tests/integration/tls_origin.rs`, `tests/integration/network.rs`, `web/e2e/encrypted.spec.ts`, `web/e2e/tls.spec.ts`로 API·SSE·파일·터미널·재접속 및 CA/hostname 오류를 검증했다. 운영 인증서·도메인·방화벽·실기기는 미검증이다.
- [x] SEC-004 브라우저 인증의 CSRF·CORS·쿠키/토큰 보관 정책을 검증한다. 검증: `tests/integration/api.rs::browser_login_refresh_logout`, `browser_login_lockout_persists_and_can_be_cleared_locally`, `web/e2e/workspace.spec.ts`(토큰 비저장·CSP).
- [x] SEC-005 소유자·기기·세션·작업별 권한 검사를 서버에서 수행한다. 단일 사용자의 등록 기기는 대화·작업을 공유하되 소유자 전용 기기·페어링·비밀·프로필 관리와 감사·관리 API는 서버 `Owner` 추출기가 강제한다. 기기와 자식 브라우저의 권한 상승·다른 기기의 idempotency 결과 재사용을 거부하고, 폐기·부모 만료 후 세션·작업 조회·출력·취소를 차단한다(`tests/integration/access.rs`). 기존 작업 long-poll도 대기 중 폐기·만료를 재검사한다. 로그아웃이 refresh 비밀 없이 브라우저 ID만으로 폐기하던 결함을 실패 시험으로 확인해 수정했다. `api`·`access`·`tasks`·`task_wait`·`auth::tests` 회귀와 실제 기기 폐기·로그아웃·페어링 E2E·타입 검사 통과. 단일 사용자 공유 범위를 기기·페어링 화면과 RULEBOOK §4에 명시하고 별도 사용자·세션 ACL로 확대하지 않는다.
- [x] SEC-006 `ask/allow/deny` 정책과 read-only 모드를 정의하고 deny 우선순위를 고정한다. 검증: `tools.mode`(ask|read_only)·`tools.deny`·`tools.allow` 설정, 모든 범위를 합쳐 deny > read_only > allow > 기본 순서 고정, 대화 범위 allow·모르는 도구 이름 거부(`tests/integration/turns.rs::tool_policy_deny_wins_and_read_only_cannot_be_loosened`, RULEBOOK §17).
- [x] SEC-007 도구 이름이 바뀌거나 deferred 호출을 거쳐도 같은 정책 검사를 적용한다. 검증: 정책은 계획 단계의 정식 도구 이름으로 판단하고 승인 시점에 다시 검사, 대기 중 정책 변경 시 승인해도 실행 안 함(`tests/integration/turns.rs::policy_change_while_pending_blocks_approval`). Grove에는 별칭·deferred 도구 경로가 없다.
- [x] SEC-008 승인 내용에 정확한 대상·인자·작업 revision을 결합한다. 검증: 승인 revision·target 결합과 실행 직전 precondition 재검사, `tests/integration/turns.rs::approved_edit_applies_once_and_conflicts_if_file_changed`.
- [x] SEC-009 일회 승인과 세션 범위 승인을 구분하고 범위를 UI에 표시한다. 검증: `approve`(이번만)·`approve_session`(이 대화에서 계속, 위임 제외) 구분, 호출별 `approval_scope`(once/session/policy) 기록·표시, 다른 대화로 넘어가지 않음, 금지·읽기 전용 우선, 해제 API(`tests/integration/turns.rs::session_scoped_approval_is_limited_to_that_session_and_revocable`, e2e 쓰기 도구 흐름·위임 카드에 대화 범위 버튼 없음, RULEBOOK §17).
- [x] SEC-010 승인 만료·거부·중복 응답·연결 끊김·세션 종료를 안전하게 처리한다. 검증: `tests/integration/turns.rs::approval_expires`, `denied_write_keeps_file_absent_and_model_sees_denial`, `cancelling_turn_cancels_pending_approvals`, `approval_survives_restart_and_resumes`.
- [ ] SEC-011 파일 경로 traversal·symlink·UNC·대소문자 차이·TOCTOU를 검증한다. 진행: 준비 후 부모 디렉터리를 외부 symlink로 바꾸면 파일 저장이 외부 원본을 덮어쓰는 결함을 실패 시험으로 확인했다. `cap-std=4.0.3`의 열린 디렉터리 capability를 사용하는 후보를 파일 API·모델 read/list/write/edit/patch·검색의 내용 읽기·변경 기록/되돌림·휴지통 이동/복원에 적용했다(`src/project_fs.rs`). 부모/leaf 교체·새 파일 덮어쓰기 금지·외부 symlink 비추적·삭제/복원 회귀와 기존 선택 단위·통합·브라우저 흐름은 Linux에서 통과했다. 새 의존성의 Windows 구성요소 `winx 0.36.4`가 기존 정책 밖 `Apache-2.0 WITH LLVM-exception`이라 라이선스 검사가 실패했고, 이어지는 Windows 교차 빌드는 미실행이다. 예외 승인이 없어 허용 목록 변경·후보 커밋은 보류한다. 실제 Windows의 UNC·대소문자·junction·TOCTOU와 검색 walker 내부 ignore 파일 접근 검토가 남아 있어 완료로 표시하지 않는다.
- [ ] SEC-012 사용자 파일 삭제·프로세스 종료·Git 파괴 작업의 대상을 확인하고 필요한 승인을 요구한다.
- [x] SEC-013 셸/MCP 자식에 전달하는 환경변수·자격증명을 최소화한다. 검증: 모델 셸 도구 자식에서 자격증명형 이름·`GROVE_*`·`SSH_AUTH_SOCK` 제거(`tools::shell::tests::child_env_has_no_sensitive_vars`를 `GITHUB_TOKEN`·`OPENAI_API_KEY`·`GROVE_LISTEN` 설정 상태로 통과, 비밀 아닌 실행 표식 `GROVE_SHELL`·`GROVE_TASK_ID`만 예외), Git은 프롬프트 차단, 사용자 터미널은 사용자 환경 유지(RULEBOOK §17). MCP 자식 프로세스는 아직 없음.
- [x] SEC-014 Linux process group/cgroup과 Windows Job Object로 소유한 프로세스 트리를 관리한다. 검증: `src/procs.rs` 한 경로를 셸 도구·백그라운드 작업·CLI provider가 공유. Linux는 실행마다 새 process group + 실행 표식(`GROVE_TASK_ID`), cgroup은 쓰지 않음. Windows는 실행마다 Job Object(`KILL_ON_JOB_CLOSE`), 일시정지로 생성해 Job에 넣은 뒤 재개하므로 손자도 빠짐없이 포함. Windows 실행 파일을 wine에서 실행해 취소·서버 강제 종료 시 손자까지 종료됨을 확인(`procs::win_tests` 2개, wine 서버 시험 — 셸 `cmd`), Linux `procs::tests`.
- [ ] SEC-015 격리 실패 시 실행을 거부하고 실패를 무시하는 fallback을 두지 않는다. 진행: Windows는 Job 할당·재개 실패 시 프로세스를 끝내고 `isolation_failed`로 거부(`procs::adopt`), Linux는 process group 생성 실패가 곧 spawn 실패다. Linux에서 실제 음수 PGID의 그룹 생성 실패와 exec 전 `EPERM` 주입을 통해 `prepare`/spawn 경계가 오류를 반환하고 사용자 payload의 marker를 만들지 않는 회귀를 추가했다(`procs::tests::isolation_setup_failures_never_execute_the_payload`). 기존 소유 표식·다른 그룹 보존 회귀도 통과했다. 이 검사는 공통 spawn 경계의 근거이며 각 서버 소비자 전체의 오류 주입이나 Windows Job 생성·할당·재개 실패 주입을 대체하지 않는다. Windows 해당 실패 주입과 실제 Windows 검증은 남아 있다.
- [x] SEC-016 PID 재사용과 다른 서비스 오인 종료를 방지한다. 검증: leader가 회수된 뒤에는 그룹 번호만 보고 신호를 보내지 않고, 같은 실행 표식의 구성원이 남아 있는 그룹만 종료(구성원이 있는 동안 그룹 번호는 재사용되지 않음). 재시작 정리도 PID가 아닌 표식 기준. `procs::tests::group_kill_requires_matching_tag`(표식 없는 그룹·다른 표식 그룹 유지, 우리 그룹은 표식 없는 `env -i` 자식까지 종료), `tests/integration/tasks.rs::crash_leftover_processes_are_reaped_by_task_marker_only`. Windows는 Job handle 기준이라 PID를 쓰지 않음.
- [ ] SEC-017 CPU·RAM·출력 크기·작업 수·timeout 한도를 적용한다. 진행: 출력(셸 결과 128KiB·작업 로그 8MiB)·작업 수(세션당 백그라운드 8, 터미널 16, 자식 에이전트 16)·timeout(기본 120초, 백그라운드 최대 24시간)은 기존 적용. 메모리·CPU 시간은 서버·프로젝트 설정 `exec.max_memory_mb`·`exec.max_cpu_seconds`(기본 0=제한 없음)로 추가하고 모델 셸 승인 대상에 고정(`procs::Limits`). Linux는 프로세스별 `RLIMIT_AS`·`RLIMIT_CPU`로 실제 강제 확인(`tests/integration/tasks.rs::memory_and_cpu_limits_apply_to_tasks_and_model_shell`: 300MB 할당 실패, CPU 무한 루프는 SIGXCPU/SIGKILL). Windows는 Job 전체 메모리·CPU 시간 한도로 설정하고 wine에서 생성·실행만 확인(`procs::win_tests::limited_job_runs`). 남은 일: 실제 Windows에서 한도 강제 확인.
- [ ] SEC-018 비밀정보는 OS credential store를 우선 사용하고 headless 환경의 보호 대안을 정의한다.
- [x] SEC-019 비밀번호 hash·토큰·OAuth refresh token은 평문 로그/응답/백업에 노출하지 않는다. 검증: 접근 토큰은 hash(`tokens.secret_hash`)만 저장, 한 번만 보이는 토큰 응답은 재전송 저장본에서 제거(`idem::run_redacted`), API 키는 `secret.key`로 암호화 저장(DB·snapshot에 평문 없음, `tests/integration/secrets.rs`, `vault::tests`), 목록은 마스킹, 로그에 토큰·키 출력 없음. 추가 보안 회귀: 자격 헤더 문자열이 등록 기기 조회·프로필 이벤트/receipt에 노출되는 경로를 합성 키로 재현했다. 새 자격 헤더는 `options.headers.<name> = {"secret_id":"..."}` 참조로만 받으며, 공개 이름의 헤더도 명시적 vault 참조이면 오류/모델 목록 비밀 제거 대상이다(`private_model_headers_v1`). 참조는 삭제/실행 중 교체 차단·revision/연결 확인 무효화에 포함한다. migration 40과 `src/model_headers.rs`의 원자적 backfill은 기존 프로필·이벤트·receipt 값을 vault에 암호화 보존하고 참조로 바꾸며 옛 receipt 재생·실제 전송을 유지한다. 완료 표식·bounded cache/행 처리를 사용하고, 중간 실패 rollback·재시작/재시도·중복 방지·등록 기기 비노출·전송/오류/키 수명·설정 UI 회귀가 통과했다(`tests/integration/header_credentials.rs`, `tests/integration/header_legacy.rs`, `web/e2e/header-credentials.spec.ts`). 기존 평문 입력 가정과 v33/v34 fixture에 남은 새 표를 수정한 뒤 실패 범위를 재검증했다. 기존 백업/외부 복사본은 변경하지 않으며, 예전에 이 헤더에 실키를 저장했다면 외부 서비스에서 키 교체가 필요하다. 실계정·Windows 실행은 미검증이다.
- [x] SEC-020 첨부파일·Markdown·SVG·HTML·도구 출력의 XSS와 임의 URL 실행을 차단한다. 검증: 웹 앱 전체에 HTML 문자열 삽입 코드 없음(innerHTML·dangerouslySetInnerHTML 0건). Markdown은 React 요소로만 그려 `<script>`·`onerror`가 글자로 보이고 링크는 http·https·mailto만(`rel=noopener noreferrer nofollow`). e2e에서 alert 0건 확인. 파일 원본·티켓 응답은 `sandbox` CSP·nosniff, HTML은 text/plain(`tests/integration/files.rs::raw_preview_is_sandboxed_and_html_is_not_rendered`, `web/e2e/markdown.spec.ts`, `markdown.test.ts`). 첨부 업로드 API도 HTML을 text/plain으로 반환하고 인증·sandbox·nosniff를 검증했다(`tests/integration/attachments.rs`). 첨부 UI는 인증된 원문을 Blob URL로 미리보고, HTML/SVG는 텍스트로만 표시한다(`web/e2e/attachments.spec.ts`).
- [x] SEC-021 원격 상태 조회·웹 fetch·OAuth callback의 SSRF·redirect 정책을 정의한다. 소유자가 등록한 모델 endpoint만 접속하고 로컬 모델·LAN/VPN 주소의 명시적 허용과 비신뢰 URL fetch를 구분한다. 모델 요청의 기존 redirect 차단을 유지하고 doctor·기기 발급·업데이트 서버 제어도 Location을 자동 추적하지 않도록 고쳤다. 서버 제어가 307 뒤 다른 작업으로 POST를 재전송하던 경로를 실패 시험으로 확인했으며, CLI 301/302/303/307/308과 provider 키·추가 헤더·생성 POST의 비전달을 격리 HTTP fixture로 검증했다(`tests/integration/cli_redirects.rs`, `tests/integration/provider_redirects.rs`, `update::tests`). CLI·프로필 확인·업데이트 단위 회귀 통과. 웹 fetch·직접 OAuth callback은 미구현이고 이후 별도 목적지/DNS/redirect 검증·등록 URI·state/PKCE·만료/취소 요구를 RULEBOOK §17에 정의했다. 정책 정의의 완료이며 fetch/OAuth 구현·실제 로그인·서명 산출물 다운로드의 인수 완료를 뜻하지 않는다.
- [x] SEC-022 모델 출력·웹 페이지·도구 결과를 시스템 명령이나 사용자 승인으로 취급하지 않는다. 공통 프롬프트에 비신뢰 데이터/승인 경계를 명시하고 비동기 작업·자식 결과는 비신뢰 표식과 JSON 문자열 인용으로 전달한다. 모델이 만든 Goal 제목을 다음 시스템 알림에 그대로 보간하던 경로를 실패 시험으로 재현해 JSON 데이터 인용으로 고쳤으며 저장 원문은 유지한다. 문서 속 역할/승인 위장과 모델의 최종 승인 주장은 실행·grant를 만들지 않고, `approved`·`approval_scope` 인자 및 미인증 승인 API는 거부한다(`tests/integration/trust_boundary.rs`). 선택 턴·자식·작업·질문·봇·컨텍스트·Goal 통합, history·runner·CLI 단위, Goal 브라우저 회귀 통과. fixture는 서버의 구조적 권한 경계 근거이며 실모델 prompt-injection 저항성이나 미구현 외부 web fetch의 인수 근거로 주장하지 않는다(RULEBOOK §17).
- [x] SEC-023 승인·설정·기기 연결 변경을 비밀정보 없는 감사 기록으로 남긴다. 검증: 영속 `audit_log`에 승인 결정·정책 차단·대화 범위 허용 해제·설정 변경(이전/새 값)·기기 연결/폐기·비밀 저장/교체/삭제를 행위자 토큰과 같은 transaction으로 기록, 비밀 값·토큰 원문 없음(응답·DB 모두 확인), 조회는 소유자만(`tests/integration/audit.rs` 2개, `audit::tests`, RULEBOOK §17).
- [x] SEC-024 단일 사용자 서버에서도 여러 기기의 신뢰 경계를 유지하고 다중 사용자 지원은 자동 확대하지 않는다. 기기 폐기 뒤 기존 SSE·WebSocket과 미사용 파일·터미널 티켓이 남던 결함 및 만료된 부모가 브라우저를 인증하던 결함을 재현·수정했다. 티켓에는 원문 토큰 없이 발급 주체·당시 자격의 수명을 결합하고 사용 시 재검증하며 idle 연결도 폐기·로그아웃·만료 시 닫는다. refresh가 기존 연결·티켓의 access 만료를 연장하지 않는다(`auth::tests`). 폐기된 기기·자식 브라우저만 차단하고 다른 기기·이미 접수한 작업·공유 PTY는 유지한다(`tests/integration/access.rs`, `web/e2e/device-access.spec.ts`). 선택 인증·파일·PTY·작업·TLS 회귀와 기기 폐기·기존 연결·로그아웃·호스트·페어링·TLS E2E 통과. 기기 폐기가 내려받은 데이터 회수나 실행 취소는 아니라는 경계를 UI·RULEBOOK §4에 기록했다. 실제 Windows PTY는 미검증이며 Linux 결과로 대체하지 않는다.

## 8. Provider·모델·계정

근거: S03, S04, S17, S18. 구독 OAuth 지원은 DEC-010/011의 확인이 선행한다.

- [x] MODEL-001 공통 요청·응답·stream delta·tool call·usage·error 모델을 정의한다. 검증: `src/provider/mod.rs`(ChatMsg·ToolCall·Usage·ProviderError).
- [x] MODEL-002 Anthropic Messages API 어댑터를 구현한다. 로컬 HTTP fixture로 인증·SSE·read 도구 왕복·cache 포함 usage·오류를 인수했다(`tests/integration/http_provider_roundtrip.rs`). thinking·signature delta·redacted_thinking과 원래 블록 순서를 별도 `model_input`에 보존해 도구 응답과 함께 재전송한다. 재시작 후에도 복구하며 표시용 메시지·이벤트·미리보기에는 서명을 노출하지 않는다. 다른 protocol·endpoint·모델에는 원문을 보내지 않는다. 실제 공급자 계정·유료 추론은 미실행이다.
- [x] MODEL-003 OpenAI Chat Completions API 어댑터를 구현한다. 로컬 HTTP fixture로 Bearer 인증·UTF-8/SSE 조각·도구 인자 조각·tool_call_id 왕복·usage 합산과 오류를 검증했다. 공급자가 자격 증명을 오류에 되돌려도 저장·이벤트 전달 전에 기존 비밀 제거 규칙을 적용한다. OpenAI Responses API·실제 계정·유료 추론 검증으로 확대하지 않는다. 공통 provider/history 단위와 turns·context·trust_boundary·model_catalog·profile_check·secrets 통합 회귀 통과.
- [x] MODEL-004 Gemini GenerateContent stream 어댑터를 구현한다. 로컬 HTTP fixture로 헤더 인증·모델 경로·SSE·functionCall/functionResponse ID·thought 포함 usage를 인수했다. 원래 parts·thoughtSignature·서명만 있는 빈 part를 분리·순서 보존해 도구 응답과 함께 재전송하고 재시작에서도 복구한다. 다른 protocol·endpoint·모델에는 서명을 보내지 않으며 오류 비밀 노출 회귀도 통과했다. 실제 공급자 계정·유료 추론은 미실행이다.
- [x] MODEL-005 OpenAI-compatible endpoint 어댑터를 구현한다. 검증: 실제 로컬 OpenAI 호환 서버(Ollama v0.40.14, qwen2.5:1.5b·3b)로 대화·이력 전달·도구 루프(read)·쓰기 승인 대기를 확인(`tests/integration/real_model.rs`: 대화·이력·쓰기 승인 대기는 안정적, `read` 도구 시험은 12회 중 6회가 모델 품질로 실패(잘못된 인자·경로, 재시도 안 함 — Grove는 정확한 오류 반환), `web/e2e/real-model.spec.ts` 3회 통과). 실모델이 보낸 offset 0·큰 limit·선택 인자 null 처리 결함을 고침(RULEBOOK §19).
- [ ] MODEL-006 OpenRouter·DeepSeek·xAI·Groq·Mistral의 기존 노출 설정과 호환 차이를 검증한다.
- [x] MODEL-007 공급자별 모델 목록·새로고침·수동 endpoint·활성화/비활성화를 구현한다. 소유자가 등록한 OpenAI 호환·Anthropic·Gemini endpoint의 목록을 새로고침해 revision과 결합해 선택하고 수동 endpoint/모델 입력을 유지한다(`src/provider/catalog.rs`, `web/app/components/ProfileCatalog.tsx`, `model_management_v1`). 공급자별 페이지·ID를 정규화하고 반복 cursor·비정형 성공 응답·과다/부분 응답·비밀 echo·조회 중 프로필 변경을 오류로 구분한다. Gemini 모델 ID는 URL의 한 segment로 인코딩한다. CLI 자동 목록은 미지원으로 표시하고 수동 입력을 유지한다. migration 39의 `enabled`는 기존 프로필을 활성으로 보존하며 비활성 프로필은 접수·실행에서 거부하고 다른 모델로 전환하지 않는다. 사용 중 비활성화는 거부하며 기존 선택·초안·봇/예약 참조는 보존한다. 봇 준비 상태와 cache, doctor의 활성 프로필 집계도 반영했다. 비밀 참조 유지/명시적 해제의 receipt 충돌도 재현·수정했다. 계약 생성·타입·선택 단위/통합·목록→선택→비활성→재활성→실행 및 기존 봇/예약/Composer 브라우저 회귀 통과. E2E 정리 요청의 잘못된 필드를 수정한 뒤 실패 범위만 재실행해 통과했다. 실제 공급자 계정·유료 추론·Windows 실행은 별도이며 파일 안전 후보의 라이선스 보류와 구분한다(RULEBOOK §20).
- [x] MODEL-008 모델 capability에 context 크기·출력 한도·이미지/PDF·도구·effort·fast 지원을 포함한다. `ModelProfile.capabilities`와 `model_capabilities_v1`으로 소유자가 확인한 context·출력 상한·이미지·Grove 도구·effort·temperature를 제공한다(`src/model_capabilities.rs`, `web/app/components/ProfileCapabilities.tsx`). 미확인(null)과 미지원(false)을 구분하며 모델명으로 추측하지 않는다. 현재 미구현인 native PDF·fast와 CLI transport의 이미지·Grove 도구·temperature·출력 token 상한은 지원으로 등록할 수 없다. 모델/endpoint 변경 시 이전 확인값은 지우고 명시적인 요청 설정은 보존한다. 입력 양수·u32 범위·출력 상한 및 thinking budget의 관계를 검증하고 실제 요청과 context 여유 계산에 같은 출력 상한을 쓴다. 계약 생성·영속화/재시작·선택 단위/통합·브라우저 회귀 통과. 자동 모델별 capability 조회·실계정·유료 추론 검증으로 확대하지 않는다.
- [x] MODEL-009 지원하지 않는 옵션을 보내지 않고 UI에서도 명시한다. 접수 transaction과 실행 직전에 실제 프로필의 도구·effort·현재/이력 이미지 지원을 확인하고 미지원이면 provider 요청 없이 오류를 반환한다. 봇 binding·대기열의 명시적 시작/steer·예약 실행·요약 입력도 같은 경계를 지킨다. UI는 미지원 선택·초안을 임의로 바꾸지 않고 auto/도구 끄기/다른 모델 선택으로 해결하게 하며, 봇 대화에는 실제 결합된 모델을 표시한다. 기능 편집은 시작 revision을 보존해 다른 기기 변경을 덮어쓰지 않는다. `tests/integration/model_capabilities.rs`, sendOptions 단위·모델 기능/목록·Composer·effort·followup·첨부·봇/예약 브라우저 회귀 통과(실 CLI opt-in 제외). 최초 대기열 시험의 잘못된 취소 후 자동 실행 가정은 기존 계약에 맞춰 수정했다. 첨부 전송 abort 회귀에서 API의 `result_unknown`을 놓쳐 재전송 키를 버리는 결함을 재현·수정하고, 원래 응답 유실 시나리오에서 같은 키·단일 메시지/참조를 확인했다. 기존 chunk 크기 경고는 남아 있다.
- [x] MODEL-010 SSE/기타 stream의 부분 frame·UTF-8 분할·중복·조기 종료를 처리한다. 검증: `src/provider/sse.rs` 단위 시험(1바이트 분할·UTF-8·CRLF·미종료 tail), `openai::tests::truncated_stream_is_error`.
- [x] MODEL-011 도구 인자의 부분 JSON·잘못된 JSON·여러 tool call 조합을 처리한다. 검증: `openai::tests::accumulates_parallel_tool_calls_in_index_order`, `invalid_json_arguments_are_marked_not_dropped`, `anthropic::tests::tool_use_and_text_accumulate`.
- [x] MODEL-012 reasoning/text/tool call 채널을 구분하고 provider별 순서를 보존한다. 검증: reasoning·text·tool 누적 채널 분리, provider index 순서 보존(`src/provider/*` 단위 시험).
- [x] MODEL-013 취소 시 네트워크 요청·stream·예약된 retry를 함께 중단한다. 검증: `tests/integration/turns.rs::cancel_while_streaming_discards_partial`; 자동 retry 없음.
- [x] MODEL-014 연결 timeout·첫 응답 timeout·무응답 timeout을 구분한다. 검증: 연결(`connect_timeout`·`connect_failed`, client 15초)·첫 응답(`first_response_timeout`, 헤더 전 무응답)·무응답(`idle_timeout`, 본문 조각 사이)을 요청 단계로 구분, 모두 재시도 가능으로 표시(`provider::timeout_tests::timeouts_are_distinguished_by_phase`, 로컬 TCP 서버로 세 경우 재현).
- [x] MODEL-015 401·403·429·5xx·context 초과·모델 미지원 오류를 정규화한다. 검증: 401·403·429·408/504·5xx·context 초과·모델 미지원·redirect를 provider 오류 code·본문까지 보고 표준 code로 정규화, 키 비노출(`provider::error_tests::classify_distinguishes_context_and_model_errors`, `tests/integration/turns.rs::provider_errors_are_normalized_and_retried_only_when_safe`).
- [x] MODEL-016 Retry-After·bounded retry·backoff를 적용하고 사용자 취소 후 재시도하지 않는다. 검증: 응답 조각 전의 재시도 가능 오류만 최대 2번, Retry-After 준수(30초 상한 초과 시 포기)·지수 backoff+jitter, 대기 중 취소 시 재시도 없음, CLI 백엔드 미재시도(`retry_delay_respects_retry_after_and_cap`, `cancel_during_retry_wait_stops_retrying`, RULEBOOK §20).
- [x] MODEL-017 이미 도구가 실행된 턴은 전체 replay하지 않도록 재시도 경계를 정한다. 검증: 자동 replay 없음, `tests/integration/turns.rs::provider_errors_fail_without_retry`, `running_turn_interrupted_by_restart_is_not_rerun`.
- [x] MODEL-018 공급자·계정별 동시 실행 한도와 대기열을 공유한다. `runs.provider_max_active`·`runs.account_max_active`(각 기본 4, 서버 범위 1~64)를 추가하고 대화·요약·제목 추론이 공통 한도를 사용한다(`src/model_limits.rs`). HTTP 공급자는 정규화된 origin, API 계정은 origin+실제 key hash로 묶어 같은 key의 별도 secret/프로필·추가 헤더 변경으로 한도가 갈라지지 않는다. 키 없는 익명/헤더 인증 endpoint는 origin 단위로 보수적으로 공유하고 CLI는 설치 로그인 종류별로 묶는다. 큐·화면에는 자격 증명·hash 대신 `account`/`provider` 대기 이유와 개수만 표시한다. 서로 다른 key가 같은 상위 공급자 계정인지 자동 추측하거나 실제 quota를 조회하지 않는다(AUTH-005~009의 별도 계정 연동 범위). 로컬 HTTP 포화·독립 계정/공급자 진행·대기 취소·제어 요청·보조 호출과 브라우저 회귀 통과. 제목 생성의 출력 상한도 선택한 모델 capability에 맞췄다. 실계정·유료 호출·Windows 실행은 미검증이다.
- [x] MODEL-019 fallback 모델 순서와 전환 조건을 설정하고 사용한 모델을 기록한다. 기본 off·명시적 HTTP 후보 최대 4개와 전송 확인을 저장하고 기존 retry 소진 뒤 첫 응답 전 429/허용 5xx에만 전환한다. 원래/실제 선택·시도·이유·가격 snapshot을 기록하고 실제 모델/endpoint를 표시한다. 기능 Rust 33개·웹 단위 3개·E2E 1개와 통합 Rust 13개·타입·관련 E2E 8개 통과. CLI fallback·실공급자/실기기 검증은 포함하지 않는다.
- [x] MODEL-020 fallback 때문에 권한·비용·데이터 전송 대상이 조용히 달라지지 않게 한다. 삭제된 명시적 선택은 초안·보류 요청을 보존하고 전송을 막으며 기본값 조회 실패도 임의 모델로 보내지 않는다(`web/e2e/model-defaults.spec.ts`). fallback은 사용자 확인한 후보의 revision·전송 identity·가격 snapshot을 고정하고 변경/삭제/비활성/secret 교체를 재검사한다. capability·예산·FAIR·취소를 유지하며 인증/입력·timeout/transport·부분 응답·도구 실행 뒤 비전환과 재시작 비재호출을 Rust 및 실제 브라우저에서 확인했다. 서로 다른 통화나 예산 아래 가격 미확인 후보를 거절한다.
- [x] MODEL-021 모델 변경 시 기존 대화의 표현과 새 모델 입력 호환성을 검증한다. 로컬 HTTP fixture의 OpenAI/Anthropic/Gemini 3×3 전환에서 원래 메시지·도구 결과·표시 모델 기록을 고쳐 쓰지 않고 새 프로필 ID를 기록하며, 도구/결과 쌍을 대상 protocol로 변환하고 외부 endpoint·모델의 서명 원문은 보내지 않는 것을 확인했다(`tests/integration/http_provider_roundtrip.rs`). 서명 검증용 가짜 값·validator 우회는 추가하지 않았다. 실행/대기/승인 중인 프로필의 모델·endpoint·비밀 참조·전송 헤더 변경과 공유 secret의 값 교체는 먼저 완료/취소하도록 차단한다. 표시 이름·trim 후 같은 secret 값·헤더 이름의 대소문자만 바뀌는 편집은 전송 대상 변경과 구분한다(`tests/integration/model_switching.rs`, header_identity 단위). 단순 프로필 필드뿐 아니라 secret 본문·추가 헤더를 통한 변경도 실패 시험으로 확인한 뒤 고쳤다. 선택 서버·암호화·프로필/목록·브라우저 회귀 통과. 실계정의 공급자 수용성·유료 추론 품질·CLI 원격 세션/실행 검증은 별도로 남긴다.
- [x] MODEL-022 수동 effort·auto effort·fast/ultrafast capability와 실제 적용값을 표시한다. 검증: 프로필 기능 요약에 추론 강도 지원/미지원/미확인과 fast·native PDF 미지원을 보여 주고(`ProfileCapabilities.tsx`), 실행 중 설정에 요청 강도와 실제 전송값(auto는 "보내지 않음: 모델 기본값")을 나눠 표시한다(EFF-002, `web/e2e/effort.spec.ts`). 자동 판정 effort는 아직 없어 판정값 표시 대상이 없다(MODEL-023·EFF-004).
- [ ] MODEL-023 auto effort 판정기의 배포·자원·ARM64 지원을 검증하고 미지원 시 명시적 수동값을 사용한다.
- [x] MODEL-024 요약·제목·웹 검색용 모델 경로와 주 대화 모델 경로를 분리 설정한다. 검증: 제목(`session.title_profile`)·압축 요약(`context.summary_profile`) 모델을 주 대화 모델과 따로 설정하고 각 요청이 설정한 endpoint로만 간다(`tests/integration/titles.rs::title_and_summary_models_are_configured_separately_from_main_model`). 웹 검색 기능은 없어 별도 경로가 없다.
- [x] MODEL-025 선택적 로컬 모델 endpoint 연결·상태·모델 조회를 구현한다. 38이 사용자가 명시한 OpenAI-compatible HTTP endpoint와 기존 프로필 API로 연결·상태·목록·명시적 선택·실제 fixture 대화까지 연결했다. 자동 설치·시작·탐색·다운로드는 하지 않는다. `validation-kslynbo0`의 local_models/definition_updates Rust 7개·관련 E2E 18개와 기능 웹 단위 근거를 인수했다. 이후 Settings 변경은 Profiles/로컬 연결·차단 계약을 바꾸지 않아 유효 근거를 재사용했다.
- [x] MODEL-026 모델 다운로드·로컬 추론 엔진은 필요 시에만 활성화하고 기본 데몬에 상주시키지 않는다. 검증: Grove는 추론 엔진을 내장·상주시키지 않고, 로컬 모델은 별도 opt-in endpoint로만 연결. 시험용 Ollama도 시스템 서비스 없이 필요할 때만 사용자 권한으로 실행(RULEBOOK §19).
- [x] AUTH-001 API 키 저장·변경·삭제·연결 상태 조회를 구현한다. 검증: API 키는 암호화 저장·교체·삭제(`/secrets`), 프로필 연결 확인 `POST /model-profiles/{id}/check`는 생성 요청 없이 모델 목록을 한 번 조회(OpenAI 호환·Anthropic·Gemini, 비용 없음)하거나 CLI 버전을 확인하고 성공·실패 코드·지연·시각을 남겨(migration 22) 목록·설정 화면에 표시한다. provider가 키를 오류 본문에 되돌려도 응답·기록에서 가린다(`tests/integration/profile_check.rs`: 정상·auth_failed·connect_failed·없는 프로필, `web/e2e/profile-check.spec.ts`). 실제 설치 CLI: Claude Code 2.1.318·codex-cli 0.166.0 확인(`tests/integration/real_cli.rs::cli_profile_check_reports_installed_version`, opt-in). 후속 안전 회귀: 모델·endpoint·비밀 참조·전송 헤더 변경 시 예전 연결 확인을 지우며, 늦은 확인 응답은 현재의 실제 대상·키와 비교해 다르면 `profile_changed`로 거부한다. 공유 secret의 실제 값이 바뀌면 참조 프로필 revision과 상태를 함께 갱신해 이전 계정의 모델 목록도 stale로 만든다. 이름·정규화 후 같은 키/헤더는 기존 확인 근거를 유지한다. 문서화된 `grove_try_decrypt`의 null(옛 키 해독 불가)은 동일성 미확인으로 처리해 명시적 키 교체를 막지 않는다. `tests/integration/profile_check_state.rs`의 캐시·지연 응답·키/헤더/대상 변경·목록 경합과 선택 연결/전환/암호화 서버·실제 화면 회귀가 통과했다. 실계정·유료 추론 검증으로 확대하지 않는다.
- [ ] AUTH-002 지원이 확인된 Claude/Codex 구독 로그인 흐름을 구현한다.
- [ ] AUTH-003 OAuth state·PKCE·callback 검증·만료·취소를 구현한다.
- [ ] AUTH-004 원격 서버에서 로그인 URL과 완료 상태를 클라이언트로 안전하게 전달한다.
- [ ] AUTH-005 복수 계정 추가·이름·선택·로그아웃을 구현한다.
- [ ] AUTH-006 refresh token 갱신을 계정별 singleflight로 수행한다.
- [ ] AUTH-007 만료·철회·읽기 실패와 실제 로그아웃을 구분한다.
- [ ] AUTH-008 사용자가 비활성화한 계정을 자동 재활성화하지 않는다.
- [ ] AUTH-009 계정별 quota·갱신 시각·조회 실패·stale 상태를 표시한다.
- [ ] AUTH-010 선택적 계정 전환 정책과 quota 초과 후 재개 조건을 명시한다.
- [ ] AUTH-011 upstream에만 있는 추가 OAuth provider는 실제 사용·허용 지원 여부를 조사 후 개별 결정한다.
- [x] AUTH-012 기존 개인 Claude/Codex 프로필은 명시적 가져오기 없이는 수정하지 않는다. 검증: Grove는 Claude/Codex 설정·자격증명 파일을 읽거나 수정하지 않고 호출별 플래그로만 권한을 강제(`--setting-sources ""`, `-c sandbox_mode=...`), 사용자 설정(bypassPermissions)은 그대로 둠(RULEBOOK §20, `provider::cli::tests::read_only_flags_are_always_forced`).

## 9. 에이전트 실행 루프·취소·질문

- [x] RUN-001 `idle/queued/running/awaiting_approval/awaiting_input/canceling/completed/failed/interrupted` 전이를 정의한다. 검증: 저장 상태 전이표 `runner::TURN_TRANSITIONS`와 idle·awaiting_input·canceling의 의미를 RULEBOOK §36에 정의했다. 모든 종료 전이는 시험 빌드에서 표 밖 전이를 assert로 막고, 턴을 만드는 통합 시험 18개 target이 assert 없이 통과했다(`runner::tests::turn_transition_table_is_closed_and_terminal_states_are_final`).
- [x] RUN-002 세션마다 하나의 실행 소유자를 두고 중복 턴 실행을 방지한다. 검증: DB unique index `turns_one_active` + `Cancels::register_unique`, `tests/integration/turns.rs::one_active_turn_per_session_and_idempotent_create`.
- [x] RUN-003 사용자 요청 저장, 모델 호출, 도구 실행, 결과 반영, 최종 답변 저장을 일관되게 연결한다. 검증: `tests/integration/turns.rs::read_tool_runs_automatically_and_result_reaches_model`.
- [x] RUN-004 한 턴의 여러 모델 step과 tool batch를 추적한다. 검증: `turns.step`·턴별 `tool_calls`, `tests/integration/turns.rs`.
- [ ] RUN-005 병렬 도구는 독립성과 권한이 확인된 경우에만 실행한다. 진행: 같은 모델 응답의 사전 허용 셸 두 개가 겹치는 결함을 재현하고, 같은 턴의 직접 도구 호출은 공유 읽기 그룹만 병렬로 시작하도록 admission을 추가했다. mutation·셸·위임·대화 상태 변경·미확인 도구는 앞 호출의 승인/답변·실행 종료를 기다린다. 실행 직전 금지·읽기 전용·자동 허용/대화 승인 철회를 재확인하며, 취소 접수와 앞 도구 종료 사이에도 뒤 호출을 시작하지 않는다. 대기 진입 직전 도착한 소유 작업 결과의 snapshot 경합도 수정했다. 새 batch 통합 3개·approvals 단위 2개와 agents·turn_completion·followups·questions·schedules·tasks·trust_boundary·turns 통합 67개, 서버/웹 빌드와 승인·질문·위임·완료 보류 E2E 5개 통과. 이 경계는 직접 도구 호출의 수명에 적용한다. 백그라운드로 전환한 프로세스·자식/다른 세션·파일 API/Git의 공유 자원 충돌 제어는 RUN-006에 남아 있어 전체 완료로 표시하지 않는다.
- [ ] RUN-006 파일·저장소·세션 공유 자원의 충돌을 잠금 또는 큐로 제어한다. 진행: 프로젝트별 공유 읽기/배타 변경 guard를 모델 파일·셸 도구, 파일/티켓·변경 검토/되돌리기·휴지통·Git/worktree API에 연결했다. 백그라운드 접수와 실제 spawn도 같은 경계를 쓰고, 실행 중 task가 있으면 자동 도구는 이벤트로 기다리며 UI 파일/Git 작업은 `resource_busy`로 원문·편집을 보존한다. 다른 프로젝트의 협력적 작업은 독립이며 같은 프로젝트 worktree는 공유 Git metadata 때문에 보수적으로 묶는다. 짧은 서버 조회/변경은 큐로 직렬화하고 프로젝트 guard 뒤에 저장 공간 전역 lock을 얻어 다른 프로젝트의 대기를 전파하지 않는다. task 접수 큐는 프로젝트별이며 기존 UI 병렬 프로세스·동일 키 접수 1회와 결과 불명 복구를 유지한다. 자원 대기 뒤 기기 권한·도구 정책/승인 철회·중지/종료를 재검사하고 자원 대기는 취소할 수 있다. 새 통합 `shared_resources` 6개를 포함한 관련 Rust 통합 130개·approvals 단위 2개, 타입·서버/웹 빌드, 파일 편집 보존·기존 Git/worktree/질문/위임/작업 E2E 11개 통과. 저장 장애 fixture의 일회 승인 표식을 보완했고, worktree 조회와 제거가 겹쳐 정상 작업도 거절하던 문제는 실제 내부 작업 큐로 수정했다. 임의 셸은 승인된 명령으로 프로젝트 밖에도 접근할 수 있고 직접 병렬 프로세스/터미널·외부 편집기는 이 guard에 강제 격리되지 않는다. 이 공유 자원까지 보장하려면 전역 직렬화와 OS 파일시스템 격리 중 정책·플랫폼 계약을 확정해야 하므로 전체 완료로 표시하지 않는다.
- [x] RUN-007 추가 메시지의 queue/steer/interrupt 동작을 명시한다. 검증: 실행 중 추가 메시지 동작을 `migration/RULEBOOK.md` §21에 명시(queue=다음 턴·completed 뒤 자동 시작·실패/취소면 멈춤, steer=다음 모델 호출 경계, interrupt=취소 후 즉시 시작, 실행 중 아님=바로 시작, 대화당 20개). 구현 `src/followups.rs`·migration 20(`tests/integration/followups.rs` 5개: 순서·멈춤·수동 시작·삭제·interrupt 재전송 1회·상한).
- [x] RUN-008 steering을 모델 호출 경계에서 반영하고 입력을 잃거나 두 번 반영하지 않는다. 검증: steer는 그 턴의 도구 호출이 모두 끝난 모델 호출 직전에만 user 메시지(`source.kind=steer`)로 넣고 항목 삭제와 같은 transaction으로 처리한다. 승인 대기 중 보낸 steer가 도구 결과 뒤 다음 요청에 정확히 한 번 들어가고 새 턴을 만들지 않으며, 반영 경계 없이 끝나면 다음 턴으로 넘어가 한 번만 보낸다(`tests/integration/followups.rs::steer_is_applied_once_at_next_model_call_after_tool_results`, `queue_starts_after_completion_and_late_steer_becomes_next_turn`, `web/e2e/followups.spec.ts`).
- [x] RUN-009 활성 턴 중 모델·effort·워크플로 변경의 적용 시점을 표시한다. 검증: 모델 프로필·추론 강도·워크플로·에이전트는 접수 때 턴 정의에 고정되고, 실행 중 화면에 '이번 요청: 모델·강도·워크플로 — 바꾸면 다음 요청부터 적용'을 표시한다. 실행 중 강도를 바꿔도 이번 요청은 처음 값, 다음 요청은 새 값(`web/e2e/effort.spec.ts`). 승인 대기 중 워크플로 본문 수정·대화 워크플로 변경은 진행 중 요청에 반영되지 않고 다음 요청부터 적용(`tests/integration/turns.rs::workflow_change_during_turn_applies_from_next_turn`). 이 과정에서 PATCH의 `null`(기본으로 되돌리기·비밀 연결 끊기)이 무시되던 결함을 `util::double_option`으로 수정(`tests/integration/profile_check.rs`).
- [x] RUN-010 stop 요청을 모델·도구·서브에이전트에 전파한다. 검증: 턴 중지가 모델 stream(`tests/integration/turns.rs::cancel_while_streaming_discards_partial`, `cancel_during_retry_wait_stops_retrying`), 승인 대기 도구(`cancelling_turn_cancels_pending_approvals`), 실행 중 셸 프로세스(`cancelling_turn_stops_running_tool_process`: 도구 cancelled·프로세스 종료, 승인 대기 분기의 도구 취소 호출 제거 시 실패 확인), 자식 에이전트(`tests/integration/agents.rs::parent_cancel_cascades_and_restart_interrupts_children`), CLI 백엔드 프로세스(`tests/integration/real_cli.rs::cli_backend_cancel_stops_process`, opt-in)에 전파된다.
- [x] RUN-011 취소 후 늦게 도착한 stream/result를 종료된 턴에 잘못 반영하지 않는다. 검증: 확정 전 취소·소유 epoch 검사, `tests/integration/turns.rs::cancel_while_streaming_discards_partial`.
- [x] RUN-012 반복 도구 실패·무한 루프·토큰/비용/시간 초과를 감지한다. 검증: 같은 도구·인자 호출이 연속 3회 실패한 뒤 또 오면 `repeated_tool_failure`, 같은 호출 5번째면 `loop_detected`로 멈추고 그 호출은 실행하지 않으며 인자가 다르면 감지하지 않는다. 사용자 명시 예산(기본 없음) 초과를 원인별로 감지: token(`kind=tokens`, 예약 한도와 작은 쪽·source), 추정 비용(`kind=cost`, 접수 시 고정한 프로필 가격표로 사용량 보고와 같은 계산, 가격표 없으면 접수 거절), 시간(`time_budget_exceeded`, 모델 호출 중에도)(`tests/integration/turns.rs::repeated_failing_call_and_identical_loop_are_stopped`, `explicit_token_and_time_budgets_stop_turn_with_distinct_causes`, `cost_budget_needs_pricing_and_stops_when_estimate_exceeds`).
- [x] RUN-013 질문 도구의 단일/다중 선택·자유 입력·취소 응답을 구현한다. 검증: `ask_user` 도구(선택지 ≤8·고유 label, multi_select, allow_free_text)와 답변 API. 단일 선택·복수 선택+직접 입력·닫기(cancelled로 모델에 전달)·잘못된 답(없는 선택지·복수·입력 불가·빈 답·오래된 revision) 거절·같은 key 재전송 1회 재개·턴 취소 시 질문 종료·잘못된 질문 즉시 실패(`tests/integration/questions.rs` 4개, `web/e2e/question.spec.ts` 2개). 정책 `migration/RULEBOOK.md` §22.
- [x] RUN-014 승인 대기와 사용자 질문 대기를 UI·영속 상태에서 구분한다. 검증: 질문 호출은 `tool_calls.status=awaiting_input`(migration 21)로 승인 대기 `pending_approval`과 영속 구분되고 승인 대기 수에 세지 않는다. 대화·최근·봇 목록은 질문만 기다리면 '답변 대기'(awaiting_input), 대화 화면 상태 줄은 '답변을 기다리는 중'/'승인과 답변을 기다리는 중'으로 구분하며 질문 카드와 승인 카드를 따로 표시한다(`tests/integration/questions.rs::single_choice_question_waits_for_input_then_resumes_with_answer`, `web/e2e/question.spec.ts`). 턴 자체 상태를 공통 사용자 대기로 둔 결정은 RULEBOOK §22.
- [ ] RUN-015 로그인·CAPTCHA·2FA는 사용자 handoff로 넘기고 완료·취소·만료를 처리한다.
- [ ] RUN-016 handoff 첨부파일·화면·대상 세션의 소유권을 검사한다.
- [x] RUN-017 서버 재시작 후 안전한 읽기 작업과 불확실한 변경 작업을 구분한다. 검증: `tests/integration/turns.rs::restart_distinguishes_read_only_from_mutating_calls`.
- [x] RUN-018 결과 불명의 shell/API 변경을 자동 재실행하지 않는다. 검증: `tests/integration/turns.rs::crash_during_tool_marks_unknown_and_requires_review`.
- [x] RUN-019 중단된 턴의 재개·새 요청·포기를 사용자가 선택할 수 있게 한다. 검증: 실패·중단된 마지막 요청 배너에 '이어서 진행'(모델이 시작한 요청은 대화에 보이지 않는 지시만 새 요청으로 보냄, `source.kind=continue`)·'다시 실행'(시작 전에 끝난 요청은 같은 글·프로필·에이전트·도구·강도로 새 요청, 출처 `source.kind=retry`, 원래 요청 확인 처리, 같은 key 재전송 1회, 이후 요청이 있거나 정상 완료면 거절)·'새 요청 쓰기'(입력창 이동)·'닫기(포기)'(`acknowledged_at` 기록, migration 24, 결과는 그대로·새로고침과 다른 기기에서도 닫힘)를 둔다(`tests/integration/turns.rs::ended_turn_can_be_retried_once_or_acknowledged`, `web/e2e/turn-error.spec.ts`). 자동 재실행은 하지 않는다.
- [x] RUN-020 final answer 확정 전에 필요한 소유 작업의 완료 여부를 반영한다. 검증: 소유 백그라운드 작업 실행 중 모델 final만으로 completed가 되는 결함을 실패 시험으로 재현했다. 소유 작업이 남거나 모델 호출 중 도착한 결과가 입력에 없으면 응답에 `pending_work`·`completion_deferred`를 보존하고 running을 유지한다. 슬롯을 놓고 이벤트로 기다린 뒤 실패·취소·불명 결과도 다음 입력에 전달한다. 대기 중 steer·취소·시간 예산·재시작 중단을 유지하고 UI 직접 작업은 제외한다. 자식 send의 소유권·취소도 현재 부모 턴으로 이전한다. `tests/integration/turn_completion.rs` 6개와 agents·followups·model_limits·schedules·tasks·trust_boundary·turns를 합친 통합 66개, runner/history 단위 6개, 타입·웹/서버 빌드, 중간 응답/새로고침·기존 자식 위임 E2E 2개 통과. 옛 완료/결과 순서 가정·평문 인증 헤더 fixture·새 E2E의 nullable 배열 접근을 수정했다. 링크 Bus error는 공통 디스크 여유 부족 상태에서 발생했으며 이번 세션이 만든 이전 시험 실행 파일만 정리한 뒤 검증이 통과했다. 자연어 요청 전체의 완료·품질 판정이나 유료 실모델 비교를 대신하지 않는다(RULEBOOK §21).

### 장시간 작업의 실행 연속성과 중단 원인

기존 제품에서는 정상 작업 중에도 턴 시작 후 고정 시간(기본 120분, 관찰된 설정 240분)이 지나면 강제 취소되고, 원인이 일반 `[Request interrupted]`로 축약되어 설명 없이 멈추는 문제가 있었다. Grove에서는 연결 수명·작업 수명·사용자 취소를 분리하며, RUN-012의 시간 초과 감지는 아래의 명시적 예산과 단계별 timeout에 한정한다.

- [x] RUN-021 정상 진행 중인 턴을 기본 총 경과시간 제한으로 강제 종료하지 않는다. 총 실행시간 예산은 사용자가 명시적으로 설정한 경우에만 적용하고, 적용 범위·기준 시각·남은 시간·초과 정책을 실행 전과 실행 중에 표시한다. 검증: 시간·token 예산 설정(`runs.budget.max_minutes`·`max_tokens`, 서버·프로젝트·대화 범위)은 기본 0=제한 없음이고, 정한 경우에만 접수 시점 값을 턴 정의에 고정해 적용한다(시간: 시작부터·승인/답변 대기 포함, 모델 호출 중에도 남은 시간 안에 끝나지 않으면 `time_budget_exceeded`; token: 예약 한도와 작은 쪽, 원인에 source). 대화 화면은 실행 전 '다음 요청 예산'(값·출처·초과 정책), 실행 중 고정값·시작 기준 시각·남은 시간·사용 token을 표시하고 예산이 없으면 표시하지 않는다(`tests/integration/turns.rs::explicit_token_and_time_budgets_stop_turn_with_distinct_causes`, `web/e2e/budget.spec.ts`).
- [x] RUN-022 provider 응답 대기·무진행 감시·도구별 timeout·사용자 명시 예산을 분리한다. 모델/도구/서브에이전트의 실제 진행과 소유 작업 heartbeat를 추적하며, 승인·질문 대기와 장시간 셸 실행을 정체로 오판하지 않는다. 진행 snapshot 누락·조회 실패를 곧바로 무진행으로 간주하지 않고, 실제 정체 감시와 자원 한도는 유지한다. 검증: provider 대기는 연결(15초)·첫 응답·무응답 timeout으로 단계별 구분(`provider::timeout_tests`). CLI provider도 전체 실행 시간 제한을 없애고 출력 사이 무응답만 감시(`provider::cli::tests::idle_watch_and_process_exit_are_distinct`: 0.8초 timeout에서 2.4초 동안 출력이 이어지면 끝까지 받음, 출력이 멈추면 `idle_timeout`). 도구는 도구별 hard timeout·자원 한도만 적용하고 무진행으로 끊지 않음(EXEC-004·007, SEC-017). 승인·질문 대기는 승인 만료(TTL) 외 시간 제한 없음. 사용자 예산은 명시한 경우만 별도 원인으로 적용(RUN-021). 정체 판정은 진행 snapshot 조회가 아니라 실제 응답 바이트·출력 줄 도착 기준.
- [x] RUN-023 사용자 stop·명시 예산 초과·무진행 감시·provider timeout·연결 만료·프로세스 종료·서버 재시작을 구조화된 서로 다른 원인으로 기록한다. 완료 검증(남았던 항목): 무진행은 HTTP·CLI 모두 `idle_timeout`, CLI 프로세스가 결과 없이 끝나면 종료 코드·신호를 담은 `cli_exited`, 연결 단절은 `transport`·잘린 stream으로 별도(`provider::cli::tests::idle_watch_and_process_exit_are_distinct`, `provider::openai::tests::truncated_stream_is_error`). stream 중 실제 진행 시각을 5초 간격으로 `turns.progress_at`(migration 26)에 기록해 강제 종료 뒤 복구에서도 단계 갱신 시각이 아닌 마지막 진행 시각을 원인에 남김(`tests/integration/turns.rs::stream_progress_time_survives_forced_stop`). 원인·발생 시각·설정값·마지막 진행 시각을 실행 계층부터 DB/API·모델 입력·UI까지 보존하고, 자동 중단을 사용자 취소나 일반 `[Request interrupted]`로 덮어쓰지 않는다. 부분 진척: 종료 원인 이력 기능 구현. `user_stop`·`parent_cancelled`·`interrupted_by_user`·예산 초과·provider 오류·재시작/종료 원인을 `turn_ended` note와 턴 오류에 보존하고 최초 기록 원인을 유지한다. 발생 시각·마지막 진행 시각·사용자 예산·provider timeout 설정을 화면과 다음 모델 입력에 전달한다. 종료 이력은 배너를 닫거나 다시 실행해도 남고, 미결 도구 결과의 순서를 깨지 않는다(`tests/integration/turns.rs::provider_timeout_cause_survives_into_next_request`, `cancel_while_streaming_discards_partial`, `explicit_token_and_time_budgets_stop_turn_with_distinct_causes`, `running_turn_interrupted_by_restart_is_not_rerun`, `tests/integration/agents.rs`, `tests/integration/followups.rs`, `runner::tests::end_cause_is_preserved_after_pending_tool_results`, `web/e2e/turn-error.spec.ts`). 회귀: Rust 216개·Vitest 28개·Playwright 62개 통과(각 opt-in 7개·2개 제외), 웹 타입 검사·서버/웹 빌드 통과. (이전 남은 일 세 가지는 위 완료 검증에서 해결)
- [x] RUN-024 자동 중단 시 명시적인 상태·원인·미완료 범위·진행 중 명령의 확정/불명 결과와 다음 가능한 조치를 표시한다. 마지막 중간 경과만 남겨 완료처럼 보이거나 이유 없이 멈추지 않게 하고, 새로고침·재접속 후에도 같은 중단 사유를 복원한다. 검증: 중단 시 서버가 원인과 함께 미완료 범위(`error.scope`: 끝낸 모델 응답 단계 수, 도구 호출 상태별 개수, 실행 중 호출, 이 요청이 시작해 계속 실행 중인 백그라운드 작업)를 턴과 `turn_ended` 기록에 같은 값으로 저장하고 모델 입력에서는 뺌(`tests/integration/turns.rs::end_scope_records_progress_and_running_tasks`). 화면은 배너·기록에 상태·원인·"최종 답변 없음"·도구 상태·계속 실행 중인 작업·다음 조치(결과 불명 확인, 다시 실행, 새 요청, 닫기)를 보여 주고 새로고침 뒤에도 같음(`web/e2e/turn-error.spec.ts`). 중간 응답은 저장하지 않음(기존 `cancel_while_streaming_discards_partial`). 회귀: Rust 232개·Vitest 28개·Playwright 65개(opt-in 7·2개 제외).
- [x] RUN-025 provider의 WebSocket 연결 수명 제한(예: 60분)과 일시적인 transport 단절을 작업 완료·사용자 취소와 분리한다. 안전한 모델 호출 경계에서 연결을 교체하고 필요한 context를 복원하되, 실행된 도구·변경 요청을 재생하지 않는다. 결과가 불명확하면 RUN-018·019에 따라 상태 확인과 사용자 선택으로 넘긴다. 검증: Grove provider는 장기 WebSocket 없이 모델 호출마다 전체 context로 새 HTTP stream을 연다(연결 풀만 공유). 응답 조각 전 단절은 같은 호출 경계에서 제한 재시도, 조각 뒤 단절은 `stream_incomplete`로 완료·사용자 취소와 구분해 실패시키고 부분 응답은 저장하지 않음(`tests/integration/turns.rs::provider_errors_are_normalized_and_retried_only_when_safe`). 도구 실행 뒤 다음 호출이 끊겨도 실행된 도구를 재생하지 않고 진행 범위에 남기며, 다시 실행은 사용자 선택(`stream_drop_after_tool_step_does_not_replay_tools`, RUN-019 배너).
- [ ] RUN-026 요청 범위가 남아 있고 실행 가능한 경우 기능별 완료는 중간 경과로만 알린다. 최종 완료·사용자 중단·구체적인 blocker·명시 예산 종료를 구분하며, 모델이 조기에 final을 반환해도 이를 전체 작업 완료로 자동 확정하지 않고 미완료 범위와 종료 상태를 표시한다.
- [ ] RUN-027 가상 시계와 로컬 provider/프로세스 fixture로 120·240분 경계를 넘는 정상 진행, 장시간 도구·서브에이전트 실행, 승인·질문 대기, snapshot 누락, 실제 정체, 명시 예산 초과, 사용자 stop, 연결 만료·재연결·서버 재시작을 회귀 검증한다. 중단 원인 전파·UI 복원·늦은 결과 격리·변경 작업 중복 실행 방지를 확인하고, 실제 provider·실기기 장시간 검증과 fixture 결과를 구분한다.

## 10. 세션·대화·프로젝트

근거: S05, S07, S09, S11, S12.

- [x] SESSION-001 세션 생성·조회·목록·열기·이름 변경을 구현한다. 검증: `tests/integration/api.rs::sessions_messages_and_pagination`, `session_rename_archive_restore`, `web/e2e/workspace.spec.ts`.
- [x] SESSION-002 제목 직접 입력·AI 생성·생성 끄기·제목 생성 실패 fallback을 구현한다. 검증: 직접 입력(세션 PATCH), 수동 생성 `/sessions/{id}/title`, 자동 생성 `session.auto_title`(기본 꺼짐·임시 제목은 완료 턴마다, 생성 제목은 완료 턴 2번마다와 되감기·압축·context 초기화 직후·봇/분기 제외), 실패·빈 출력 시 기존 제목 유지, 생성 중 사용자 변경은 덮어쓰지 않음(`tests/integration/titles.rs`, `titles::tests`).
- [x] SESSION-003 최근 메시지 preview·활성 상태·마지막 활동·읽음/안 읽음을 표시한다. 검증: 세션 응답의 `preview`(최근 메시지 120자)·`unread`(최근 항목 읽은 위치 기준)·`active_turn`·`updated_at`, 프로젝트 대화 목록 표시(`tests/integration/search.rs::session_list_shows_preview_and_unread_until_seen`).
- [x] SESSION-004 즐겨찾기·고정·보관·보관 해제·명시적 삭제를 구현한다. 검증: 고정(최근 항목 pin)·보관·보관 해제(`tests/integration/api.rs`, 최근 e2e), 영구 삭제는 보관 후·제목 확인·분기/위임/봇 home/예약 의존 시 거부, 관련 행·이벤트 payload·초안·작업 로그 정리(`tests/integration/projects.rs::permanent_session_delete_requires_archive_title_and_no_dependents`), 화면 "영구 삭제".
- [x] SESSION-005 세션 검색·본문 검색·날짜/프로젝트/상태 필터를 구현한다. 검증: `/sessions/search`(제목·본문 `json_extract` 검색·발췌·프로젝트·날짜·상태 필터·페이지), `tests/integration/search.rs`, 프로젝트 기록 대화상자 검색(`web/e2e/history-search.spec.ts`).
- [x] SESSION-006 긴 세션 목록과 대화 이력을 cursor 기반으로 조회한다. 검증: `tests/integration/api.rs::sessions_messages_and_pagination`(페이지 경계 누락·중복 없음).
- [x] SESSION-007 fork 시 대화 계승과 모델 컨텍스트 계승 여부를 표시한다. 검증: `tests/integration/turns.rs::fork_shows_history_and_inherits_context_only_when_chosen`, 세션 화면 분기 표시.
- [x] SESSION-008 conversation rewind는 안정적인 message ID로 지정하고 파일 undo와 분리한다. 검증: 사용자 메시지 ID 직전으로 되감는 API·확인 UI. 원문은 `messages.rewound_at`으로 보관(migration 25), 남긴 메시지 ID 유지·seq 재사용 없음. 파일·Git·실행 감사 기록은 유지하고 CLI 자체 대화만 초기화한다. revision·마지막 메시지 seq 충돌, 실행/승인/미검토 작업·대기 입력·기존 fork 참조·턴 중간 메시지·다른 대화 메시지를 거절하고 같은 key 재전송은 한 번만 반영한다(`tests/integration/rewind.rs`, `web/e2e/rewind.spec.ts`).
- [x] SESSION-009 rewind 후 타임라인·모델 입력·검색 인덱스·클라이언트 cache를 일치시킨다. 검증: 활성 메시지 조건을 타임라인·모델 입력·본문 검색·preview·제목 입력·context 사용량에 공통 적용한다. `session.rewound`가 메시지·턴·검색·context cache를 갱신하고 `timeline_revision`이 이전 페이지와 늦게 도착한 응답의 재삽입을 막는다. 원문·실행 비용/감사 기록은 보관하며 제거된 요청의 retry는 거절한다. 재시작·브라우저 새로고침, 검색어를 바꾸지 않은 검색 결과, 다른 기기의 rewind와 오래된 페이지 응답을 검증했다(`tests/integration/rewind.rs`, `web/e2e/rewind.spec.ts`).
- [x] SESSION-010 압축된 구간의 rewind 제한과 가능한 복구 범위를 설명한다. 검증: 최신 압축 경계 이하의 rewind는 `compacted_range`와 경계 seq로 거절하고 UI에서 버튼을 비활성화한다. 경계 이후 rewind는 유효한 요약을 유지하며 원문을 모델 입력에 되살리지 않는다. 진행 중이던 오래된 요약도 `timeline_revision` 변경 시 적용을 거절한다. 화면·확인창에 되감을 수 있는 범위, 파일·Git 변경 분리, 원문 보관 및 자동 복원 UI 미제공을 설명한다(`tests/integration/rewind.rs`의 압축·경합 시험, `web/e2e/rewind.spec.ts`).
- [x] SESSION-011 모델이 실제로 보는 context를 페이지 단위로 조회한다. 검증: `GET /sessions/{id}/model-input?offset&limit`이 runner와 같은 경로(history_for_model → to_chat)로 다음 요청의 모델 입력을 페이지 단위로 반환. 압축 뒤 요약이 먼저 오고 압축된 원문·고아 tool이 없으며, 실제 전송 입력과 개수가 일치(`tests/integration/context.rs::manual_compaction_replaces_old_history_and_keeps_tool_pairs`).
- [x] SESSION-012 session read/send/wait/cancel의 접수·실행·완료 상태를 구분한다. 검증: 자식 작업 요약에 `phase`(accepted=접수·실행 차례 대기, running, awaiting_approval, done)와 마지막 자식 턴 상태를 함께 반환하고, 끝나지 않은 단계는 '완료로 보고하지 마세요'로 안내(`agents::tests::phase_distinguishes_accepted_running_waiting_and_done`, `tests/integration/agents.rs::runs_belong_to_their_parent_session`).
- [x] SESSION-013 다른 세션에 메시지를 보낼 때 소유권·허용 정책을 검사한다. 검증: 모델이 다른 세션에 지시를 보내는 유일한 경로(agent send·status·wait·cancel)는 실행 전에 그 대화가 만든 자식 작업인지 검사하고, 아니면 `not_found`로 거부한다. 자식 대화에 턴이 생기지 않고 모델도 호출하지 않는다(`tests/integration/agents.rs::runs_belong_to_their_parent_session`).
- [x] SESSION-014 관련 없는 세션 접근 허용 설정과 기본 차단을 유지한다. `sessions.allow_unrelated`는 기본 false이며 서버→프로젝트→대화 상속·즉시 적용을 지원한다. 모델 `recall`은 기본으로 현재 대화와 실제 상속한 원본 각각의 분기 seq까지만 조회하고, 무상속 분기·형제/무관한 대화·분기 뒤 원본 내용을 읽지 못한다. `scope=all`은 사용자 설정으로 허용되지 않으면 명시적 오류이며 모델 인자로 허용을 위조할 수 없다. 허용하면 기본 프로젝트 범위·명시적 전체 범위를 구분해 응답하고 대기 도구도 실행 시 최신 설정을 다시 확인한다. 사용자 직접 검색은 별도로 유지한다. 기본 경계 실패를 재현한 뒤 다단계 분기·범위별 허용/철회·승인 대기 중 철회·기존 위임 소유권을 통합 19개·타입/빌드·선택 E2E 6개로 검증했다(`tests/integration/session_access.rs`, `web/e2e/session-access.spec.ts`, RULEBOOK §31). 앱의 모델 조회 정책이며 임의 셸·외부 CLI의 OS 접근 격리를 대신하지 않는다. 이미 전달한 결과/사본은 회수하지 않는다.
- [x] SESSION-015 원본 세션과 imported 세션의 ID 매핑·중복 가져오기 방지를 구현한다. 검증: `import_map(source, source_id) → session_id`를 대화 저장과 같은 transaction에 기록, 같은 원본 재실행은 `already_imported`, 원본이 바뀌면 덮어쓰지 않고 `changed_since_import`(`tests/import.rs`, 실데이터 945개 재실행 무중복).
- [x] PROJECT-001 프로젝트 폴더 선택·등록·생성·열기를 구현한다. 검증: 서버 PC 폴더 둘러보기 `GET /fs/dirs`(인증 필요, 하위 폴더 이름만, 숨김 선택, 500개 상한), 등록 시 `create: true`면 상위 폴더가 있을 때 마지막 폴더 하나만 생성(`tests/integration/projects.rs::browse_dirs_and_create_project_in_new_folder`). 화면은 `prompt()` 대신 프로젝트 추가 대화상자(경로 입력·폴더 이동·상위 폴더·새로 만들기)로 등록 후 바로 열기(`web/e2e/project-add.spec.ts`). 처음 열 때 불러온 홈 목록이 입력 중인 경로 칸을 덮어써 경로가 이어 붙던 경합을 e2e로 발견해 수정(처음 목록은 "현재 위치"로만 표시). 회귀: Rust 234개·Vitest 28개·Playwright 66개(opt-in 7·2개 제외). 참고: 전체 실행 1회에서 `workspace.spec.ts`의 백그라운드 작업 시험이 "출력" 버튼 대기 시간 초과로 실패한 원인은 작업이 끝날 때 패널이 닫히던 결함으로 확인해 GIT-014 묶음에서 수정.
- [x] PROJECT-002 프로젝트 이름·아이콘·최근 항목·목록 정렬을 구현한다. 검증: 이름 변경(기존)과 아이콘 설정·해제(`projects.icon`, migration 27, 8자 이하·제어 문자 거부, 필드 생략 시 유지), 목록 `sort=name|recent`와 마지막 활동 시각 `last_activity_at`(대화 갱신 시각 중 가장 늦은 값, `julianday` 비교)(`tests/integration/projects.rs::project_icon_and_sort_by_recent_activity`). 화면은 프로젝트 화면의 이름·아이콘 편집, 사이드바 아이콘·기기별 정렬 선택(새로고침 뒤 유지, 대화 활동 이벤트로 순서 갱신)(`web/e2e/project-identity.spec.ts`). 최근 항목은 기존 최근 탭(RECENT)이 프로젝트·대화를 함께 다룸. 회귀: Rust 235개·Vitest 28개·Playwright 67개(opt-in 7·2개 제외).
- [x] PROJECT-003 프로젝트 제거와 실제 디렉터리 삭제를 분리한다. 검증: 프로젝트 보관은 목록에서만 제거하고 디렉터리·파일·대화를 건드리지 않으며 복원 가능, 외부에서 폴더를 지워도 서버는 삭제·재생성하지 않고 사용 불가로 표시(`tests/integration/projects.rs::archive_removes_from_list_but_never_touches_directory`). 디렉터리 삭제 API는 없다.
- [x] PROJECT-004 프로젝트당 기본 작업공간 하나에 여러 세션을 연결한다. 화면 분할은 작업공간 생성과 분리하고 worktree는 명시적으로 선택한다. 검증: 프로젝트 = root 하나의 단일 작업공간에 세션 여러 개, 분할은 화면 배치만 바꾸고 탭 닫기는 세션을 건드리지 않음(`tests/integration/workspace.rs::two_projects_recent_and_split_survive_restart`, `web/e2e/workspace.spec.ts` 분할 시험). worktree는 대화마다 명시적으로 선택한다(GIT-007·008).
- [x] PROJECT-005 프로젝트 열기 뒤 별도 workspace 생성 단계를 없애고 단일 워크스페이스의 기존 사용자 흐름을 보존한다. 검증: workspace 생성 API·화면이 없고, 새 프로젝트를 만든 직후 프로젝트 화면 입력창에서 보내면 바로 그 프로젝트의 대화가 하나 생기고 열림(`web/e2e/project-add.spec.ts`).
- [x] PROJECT-006 세션의 cwd 변경과 셸의 일시적인 cwd를 구분한다. 검증: 대화의 실행 위치는 프로젝트 root 또는 연결된 worktree로만 바뀌고(worktree 연결), 셸의 `cwd` 인자와 명령 안의 `cd`는 그 호출에만 적용된다. 다음 호출은 다시 root에서 시작하고 대화 실행 위치는 그대로다(`tests/integration/turns.rs::shell_cwd_is_per_call_and_does_not_move_session_root`).
- [x] PROJECT-007 폴더 이동·누락·권한 변경·네트워크 경로 오류를 복구 UI로 안내한다. 검증: 폴더 이동·누락 시 `available=false`·실행 410, 프로젝트 화면 안내와 "새 경로로 다시 연결"(`root_path` 변경: 정규화·중복·실행 중 거부), `tests/integration/projects.rs::relink_moved_folder_keeps_history_and_rejects_conflicts`.
- [x] PROJECT-008 작업공간 제목·고정·라벨 생성/수정/할당/삭제의 실제 사용 범위를 유지한다. 검증: 원본 고정 커밋의 작업공간 라벨·고정 계약(대소문자 무시 고유 이름, 10색, 이름 충돌 병합 거절, 삭제 시 할당 제거·영향 수, 고정 시각 순 상단)을 프로젝트에 구현했다(RULEBOOK §37, migration 48). 제목은 기존 이름 변경(PROJECT-002). 사이드바 행 메뉴로 고정·라벨 할당·새 라벨, 라벨 필터(OR·라벨 없음·기기별 유지)와 라벨 관리(이름·색 수정, 영향 수 확인 뒤 삭제)를 제공하고 실패 시 입력을 보존한다. Rust projects 6·storage 21·legacy migration 시험 3종·ts_bindings·`labels::tests`·Vitest 4·타입·선택 E2E 28(`web/e2e/project-labels.spec.ts` 포함) 통과.
- [x] PROJECT-009 archive와 복구 검사·복구 실행을 구현한다. 검증: 원본 작업공간 복구(검사→실행, 불가 사유 구분)를 따라 보관 프로젝트(`unarchive`/폴더 없음 시 `unarchive_relink`)와 제거·유실 worktree(남긴 브랜치로 같은 경로 재생성, 경로 점유·브랜치 삭제·다른 폴더 사용 시 거절)에 검사·복원 API를 두었다(RULEBOOK §37). 화면은 프로젝트 메뉴의 보관, 사이드바 "보관됨"의 복원 검사·복원, worktree 패널의 제거한 worktree 복원. Rust worktrees 5(`removed_and_missing_worktrees_are_inspected_then_restored_from_kept_branch`, `archived_project_recovery_inspects_folder_and_restores`)·projects 6·타입·선택 E2E 4(`web/e2e/project-recovery.spec.ts`) 통과.
- [x] PROJECT-010 초기 setup script의 상태·실행·실패·재시도를 명시적으로 관리한다. 검증: 원본 worktree setup(명령별 상태·종료 코드·재실행)을 명시적 실행 원칙에 맞춰 구현했다(RULEBOOK §37, migration 49). 프로젝트 script 하나를 초기 설정으로 지정하고(지정만으로 실행 안 함) 프로젝트 폴더·활성 worktree별 마지막 설정 상태(미실행·실행 중·성공·실패·시간 초과·취소·결과 불명)·종료 코드·시도 횟수를 보이며, 실행·재시도는 그 위치의 새 대화에서 기존 확인 실행 경로로 접수한다. 지정 외 script·다른 위치 확인값은 작업을 만들지 않는다. Rust project_scripts 6(`setup_script_status_failure_and_retry_are_tracked_per_location`)·projects 6·tasks 8·worktrees 5·storage 21·legacy migration 3종·Vitest 9·타입·선택 E2E(`web/e2e/project-scripts.spec.ts` 6) 통과. 원본의 forge change-request `blocked` 상태는 Grove에 해당 기능이 없어 제외.
- [x] PROJECT-011 프로젝트 스크립트 목록·시작·중지·로그를 제공한다. 검증: FILEUI-010의 프로젝트 script 목록·시작·실행 로그와 기존 작업 중지(`/tasks/{id}/cancel`)를 같은 작업/로그 경로로 제공한다(`tests/integration/project_scripts.rs`, `web/e2e/project-scripts.spec.ts`, `tests/integration/tasks.rs`).
- [x] PROJECT-012 프로젝트 clone·저장소 검색·경로 제안을 유지 대상으로 검증한다. 검증: 원본 고정 커밋의 GitHub 저장소 검색(gh, 상태 4종)·clone(owner/name+https|ssh 또는 원격 URL, 기존 경로 거절, 임시 폴더 후 이름 변경, 실패 시 임시 폴더만 정리)·경로 제안을 구현했다(RULEBOOK §37, `src/repos.rs`). 화면은 프로젝트 추가 대화상자의 경로 제안과 "저장소에서 clone"(검색·직접 입력·방식·대상 폴더, 결과 불명 시 같은 키 확인). Rust repos 3(로컬 file 원격 clone·재전송·실패 정리, 가짜 gh로 성공/미설치/미인증/오류·`--` 인자, 경로 제안)·`repos::tests`·projects 6·타입·선택 E2E 2(`web/e2e/project-clone.spec.ts`, `project-add.spec.ts`) 통과. 실제 GitHub 네트워크·인증된 gh 검색과 ssh clone은 이 환경에서 미검증.
- [ ] PROJECT-013 프로젝트별 워크스페이스 모드(단일·프로젝트)를 제공한다. 결정(2026-11-13, 사용자): 단일 모드가 기본이며 프로젝트 → 대화로 쓰고 워크스페이스(Git worktree)를 만들거나 연결하지 않는다. 프로젝트 모드는 프로젝트 → 워크스페이스(프로젝트 폴더 + worktree) → 대화다. 워크스페이스나 워크스페이스에 연결된 대화가 남아 있으면 단일 모드로 바꿀 수 없다. 구현: `projects.workspace_mode`(migration, 기존 worktree 사용 프로젝트는 project로 이전), 단일 모드의 worktree 생성·복원·대화 연결은 서버가 같은 transaction에서 409 `single_workspace_mode`로 거부, 전환 거부는 409 `workspaces_in_use`(남은 수 포함). 화면은 워크스페이스 패널의 모드 전환, 단일 모드의 생성 UI·대화 워크스페이스 선택 숨김, 프로젝트 모드의 사이드바 워크스페이스별 묶음과 새 대화 워크스페이스 선택. 검증: Rust worktrees 6(`single_mode_blocks_workspaces_and_switch_back_requires_cleanup`)·worktree_receipts 5·exec_cwd 8·project_scripts 6·projects 6·`store::tests::workspace_mode_migration_keeps_projects_that_use_worktrees_in_project_mode`·ts_bindings, Vitest sidebar 25·타입, 선택 E2E 16(`web/e2e/workspace-mode.spec.ts` 포함) 통과. 새 사이드바(UI-031)의 프로젝트 트리에 같은 묶음을 들여쓰기로 보인다(`web/e2e/workspace-mode.spec.ts`·`sidebar-status.spec.ts` 통과). 남은 일: 실제 설치본에서 모드 전환·워크스페이스 묶음 수동 확인.

## 11. 컨텍스트·압축·지침·메모리

- [x] CTX-001 모델별 context 한도와 현재 사용량 추정/실측을 구분한다. 검증: `/sessions/{id}/context`가 프로필 `context_window`, 실측 input token(마지막 응답), 문자 수 추정을 구분(`tests/integration/context.rs`, 사용량 미제공 시 추정), 화면에 (실측)/(추정) 표시.
- [x] CTX-002 context percent와 절대 token 한도의 우선순위를 정의한다. 검증: 절대 한도는 프로필 `context_window`, percent는 실측 우선·없으면 추정 기준, 자동 압축 임계치는 `context.auto_compact_percent`(`tests/integration/context.rs`).
- [x] CTX-003 출력·도구·다음 사용자 입력을 위한 buffer를 확보한다. 검증: 여유분 = 프로필 `max_tokens`(없으면 4096) + `context.input_reserve_tokens`(기본 2000), 사용량 응답 `reserve_tokens`·`available_tokens`, 여유가 모자라면 사용률 기준 아래여도 자동 압축, 화면 "여유 부족" 표시(`tests/integration/context.rs::reserve_for_output_and_next_input_triggers_compaction_below_percent`). 실측 입력에 이후 메시지 추정을 더하고 전체 이력 추정보다 작게 잡지 않도록 고침.
- [x] CTX-004 수동 compact와 임계치 기반 자동 compact를 구현한다. 검증: 수동 `/compact`와 턴 시작 전 임계치 자동 압축(`tests/integration/context.rs`, e2e 수동 압축).
- [x] CTX-005 요약 모델 선택·실패·취소·비용 기록을 구현한다. 검증: 요약 모델 설정 `context.summary_profile`(없으면 요청 프로필), 실패·취소 시 무변경과 자동 압축 실패 note, 요약 사용량을 압축 note에 기록(`tests/integration/context.rs`).
- [x] CTX-006 요약 생성과 새 context 적용을 원자적으로 수행한다. 검증: 요약 성공 시에만 경계 seq와 요약을 한 transaction으로 기록, 같은 범위 중복 압축 방지(`tests/integration/context.rs`).
- [x] CTX-007 compact 전후 tool call/result 짝과 시스템 지침을 보존한다. 검증: 경계를 마지막 사용자 메시지 직전으로 잡아 tool call/result 짝을 함께 요약, 다음 입력에 고아 tool 메시지 없음·시스템 지침 매 턴 재구성(`tests/integration/context.rs::manual_compaction_replaces_old_history_and_keeps_tool_pairs`).
- [x] CTX-008 모델 변경 시 필요에 따른 압축과 사용자 설정을 반영한다. 검증: 자동 압축 판단은 새 턴의 모델 기준(작은 context 모델로 바꾸면 첫 호출 전 압축, 요청에는 요약만), 기준·여유분은 사용자 설정 반영(`tests/integration/context.rs::switching_to_smaller_model_compacts_for_that_model`).
- [x] CTX-009 auto-clear의 활성화·idle 시간·provider별 override·무제한을 구현한다. `context.auto_clear_minutes`는 서버→프로젝트→대화 상속(기본 0=시간 제한 없이 유지), 공급자 프로필 `options.auto_clear_minutes`는 범위별 값보다 우선하며 빈 편집값은 상속·0은 명시적 끔이다. 새 사용자 턴 접수 transaction에서 마지막 메시지/요청 종료의 실제 시각을 기준으로 판단하고 실행·승인·백그라운드·자식·추가 입력 대기 중에는 적용하지 않는다. 접수 실패 rollback·동일 키 재생·재시작·정확한 idle 경계·UTC offset·분기/요약 연결을 검증했다. 관련 통합 57개·타입/서버/웹 빌드·선택 E2E 7개 통과(`tests/integration/context_clear.rs`, RULEBOOK §28). 초기 공간 부족으로 링크가 실패해 이 세션이 만든 시험 실행 파일만 정리했으며 공통 cache 경로·의존성은 유지했다. 새 시험의 변수 shadowing·TS `findLast` 호환성과 기존 설정 E2E의 중복 locator도 수정 후 해당 실패 범위를 재검증했다.
- [x] CTX-010 auto-clear가 화면 히스토리를 지우는 것과 모델 context를 정리하는 것을 구분한다. `context_clear` note로 이전 입력을 요약 없이 제외한 경계를 영속화하며 화면에 이유·이력/파일 보존을 표시한다. 모델 입력 보기·사용량·분기 상속도 같은 경계를 쓰고 이전 실측 token은 초기화한다. 압축/초기화 뒤에는 제외한 원문이 남은 CLI native resume를 폐기한다. 수동 요약 도중 새 턴이 시작되면 요약을 적용하지 않아 실행 중 native context를 바꾸지 않는다. 원본 화면 이력·파일·원본 분기의 context를 보존하고 새로고침·재시작 뒤에도 경계를 유지함을 서버·브라우저에서 검증했다.
- [x] CTX-011 recap·최근 요약·압축 이벤트를 UI에 표시한다. 검증: 대화에 압축 요약 note(자동/수동·압축 전후 추정 token)와 자동 압축 실패 note 표시(`SessionView` `MessageView`), e2e "context 사용량을 추정/실측으로 표시하고 수동 압축 결과를 이전 대화 요약으로 보여 준다". 별도 recap 기능은 없음.
- [x] CTX-012 큰 도구 출력을 파일로 offload하고 모델에 제한된 발췌와 조회 참조를 제공한다. DB 정본·화면 원문을 보존하고 제한된 모델 발췌·영속 call 참조·UTF-8 범위 조회를 연결했다. 대화/fork 권한·파일 누락/쓰기 실패·재시작 비재실행을 검증했다. 고정 candidate `151cbe5`의 hook/cwd 공존 인수 Rust 33개·E2E 4개·타입 검사 통과. 이후 34/37 변경은 위임 역할 정책·설정 링크에 한정되며 출력 구현·조회 권한 분기·선택 시험 입력은 불변이다.
- [x] CTX-013 tool schema deferred loading과 캐시 안정성을 구현한다. 유한 loader catalog에서 registry schema를 읽고 마지막 성공 호출의 정규화된 선택을 다음 모델 요청에 결정적인 순서로 적용한다. 정책/승인·legacy 턴·tools-off/CLI·native/fallback·응답 유실/재시작 경계를 보존한다. 고정 `7ec5119`의 공통 인수 Rust 106개·타입·E2E 6개 통과. 동일 선택 집합의 입력 안정성을 검증했으며 실제 provider cache hit·성능 개선은 주장하지 않는다.
- [x] CTX-014 프로젝트/상위/전역 지침 파일 로딩 우선순위를 정한다. 검증: RULEBOOK "지침 계층"에 정했다. 실행 위치(프로젝트 또는 worktree) 루트의 `AGENTS.md`→`CLAUDE.md`만 읽고, 상위 폴더·호스트 홈 전역 파일은 프로젝트 경계 밖이라 자동으로 읽지 않으며 대신 쓰지도 않는다. 전역 계층은 서버의 사용자 배경·응답 설정이다. 모델 입력에 우선순위(서버 정책·현재 요청 → 프로젝트 파일, `priority` 작은 값 우선 → 사용자 배경·응답 설정)를 명시하고 record마다 `priority`를 넣었다. 단위 `settings::tests::instruction_files_load_from_exec_root_only_in_fixed_order`, Rust instruction_trust·settings·response_preferences·context 16개 통과. 호스트 전역 파일 가져오기는 SEC-011 이후 별도 범위이며 실제 모델의 우선순위 해석은 미검증이다.
- [x] CTX-015 `AGENTS.md`·`CLAUDE.md` 선택 모드와 끄기를 구현한다. 검증: `tests/integration/settings.rs`(agents_md 모드·off 후 다음 턴 제외, 턴별 hash 고정).
- [x] CTX-016 지침 파일 중복·symlink·크기 초과·읽기 실패를 처리한다. 검증: 표시만 64KiB로 자르면서 파일 전체를 읽던 결함과 사전 metadata 뒤 파일이 줄면 slice 범위 panic이 나는 결함을 실패 시험으로 재현·수정했다. 실제 스트림에서 최대 64KiB+길이 판정 1바이트만 읽고 열린 handle의 정규 파일 여부를 확인한다. Unix는 경로 확인 뒤 leaf symlink 교체를 거부하고 FIFO writer를 기다리지 않는다. 같은 파일 1회·밖 symlink 무시·읽기 실패 건너뜀을 유지하며, 단위 5개와 설정 통합 4개에서 큰 지침의 제한된 원문·잘림 표시·모델 전달·공개 hash·원문 비노출을 검증했다(`src/settings.rs`, `tests/integration/settings.rs`). 부모 디렉터리 교체·Windows 파일 경계 전체는 SEC-011의 별도 미완료 범위다.
- [x] CTX-017 파일에 담긴 지침과 비신뢰 작업 데이터를 구분한다. 설정으로 선택해 턴 접수 시 고정한 프로젝트 지침만 `project_instruction_file` 출처·파일명·hash와 JSON 인용 원문으로 모델 시스템 입력에 전달한다. 지침의 역할 위장·승인 주장은 도구 권한이 아니며, 도구로 읽은 파일은 이름이 `AGENTS.md`라도 tool 결과의 비신뢰 작업 데이터로 유지한다. 원문 hash·후행 공백·줄바꿈을 보존하고 승인 대기 중 파일 변경/모드 끄기는 다음 턴부터 반영한다. 관련 통합 10개 통과(`tests/integration/instruction_trust.rs`, `tests/integration/settings.rs`, `tests/integration/trust_boundary.rs`, `tests/integration/response_preferences.rs`). 새 시험의 최초 실패는 `read`의 줄 끝 정규화 기대값을 수정한 뒤 재검증했다. 실모델 prompt-injection 저항성 평가는 별도이며 권한은 서버 정책·인증된 승인으로만 결정한다.
- [x] CTX-018 출력 스타일 선택·사용자 프로필·언어 설정을 모델 입력에 반영한다. `output.style`은 모델 기본/간결/자세히와 서버→프로젝트→대화 상속·초기화를 지원하며, 기본값은 기존 모델 입력을 바꾸지 않는다. `user.profile`은 직접 작성하는 서버 전체 배경 정보(최대 Unicode 문자 4000개)이며 선택 모델의 다음 대화 턴에 JSON 데이터로 전달한다. 스타일·프로필·언어는 접수 시 고정해 승인 대기 중 변경이 현재 턴을 바꾸지 않고 재시작 뒤 다음 턴에는 새 값을 적용한다. 프로필의 승인 주장으로 도구 권한을 만들지 않으며 감사 로그에 원문을 복제하지 않고 턴 응답·SSE에는 hash만 공개한다. 설정 화면은 저장·새로고침·범위·적용 시점·변경 충돌/잘못된 값의 초안 보존을 지원한다. 설정/선호/감사/신뢰 경계 통합 11개·설정 단위 5개·타입/서버/웹 빌드·선택 E2E 8개 통과. 신규 E2E 첫 실행은 모델 fixture의 응답 대본 누락으로 실패했으며 대본을 추가한 뒤 해당 검사만 재검증했다. 실모델의 문체 준수·품질 평가는 별도 미검증이다(`tests/integration/response_preferences.rs`, `web/e2e/response-preferences.spec.ts`, RULEBOOK §27).
- [x] MEMORY-001 사용자 승인에 따른 장기 기억 추가·수정·삭제·목록을 구현한다. 인증된 사용자가 설정 화면에서 정확한 내용·범위를 확인해 직접 저장하며 변경 API는 `confirmed=true`와 수정/삭제 revision을 요구한다. 범위당 20개·항목당 Unicode 1000자, 동일 범위·같은 내용의 재등록은 기존 항목으로 수렴한다. 충돌·실제 응답 유실에서 초안을 보존하고 원래 요청/같은 키로만 확인한다. 다음 턴 snapshot에 고정해 승인 대기 중 변경은 현재 입력을 바꾸지 않고, 공개 턴/SSE·감사·receipt에는 원문을 복제하지 않는다. 관련 통합 27개·단위 7개·타입/빌드·선택 E2E 8개 통과(`tests/memories.rs`, `web/e2e/memories.spec.ts`, RULEBOOK §30). 새 migration fixture의 누락된 FK 부모와 옛 열 개수 전제·라우팅 import·React `unknown` 렌더링 오류를 수정 후 해당 범위를 재검증했다.
- [x] MEMORY-002 기억의 프로젝트/전역 범위와 출처를 표시한다. 프로젝트 기억은 그 프로젝트에서만, 전역 기억은 모든 프로젝트에서 사용한다. 항목별 적용 범위·사용자 직접 입력 출처·선택적 출처 대화 ID를 표시하고 범위 변경을 암묵적으로 수행하지 않는다. 출처 대화 삭제는 출처 참조만 해제하며 이미 확인한 기억을 자동 취소하지 않는다. 같은 프로젝트가 아닌 대화를 프로젝트 기억의 출처로 등록할 수 없다. 프로젝트 간 격리·새로고침/재시작·다음 모델 입력과 공개 hash를 검증했다.
- [x] MEMORY-003 임시 작업 결과를 사용자 성향으로 자동 저장하지 않는다. 기억 저장은 사용자 확인 API/화면만 제공하며 모델용 쓰기 도구·자동 추출·압축 결과의 자동 기억 전환은 없다. 모델의 `memory` 호출이나 “사용자가 승인했다”는 생성 텍스트가 기억을 만들지 못함을 통합 시험으로 확인했다. 저장한 기억도 JSON 배경 데이터이며 도구 승인을 만들지 않는다. 기억 입력의 context 비용을 빠뜨리는 결함을 실패 시험으로 재현해 여유·자동 압축 계산에 반영했고, 압축/idle 초기화와 독립적으로 확인한 기억은 유지한다. 시스템 입력이 달라진 CLI native context는 재사용하지 않는다.
- [x] MEMORY-004 과거 세션 recall의 키워드 검색·기간 필터·원문 근거를 구현한다. `/recall`과 읽기 전용 `recall` 도구는 사용자/assistant의 표시 본문만 부분 일치 검색하며 메시지 작성 시각·프로젝트·보관 포함·페이지를 지원한다. 모델 기본 범위는 현재 대화·실제 상속한 원본의 분기 시점까지이며, 사용자 설정으로 무관한 대화를 허용할 때만 프로젝트/전체 범위로 넓힌다(SESSION-014). 최대 320자 발췌와 원문 session/message ID·seq·작성 시각을 제공하고 화면 결과는 첫 페이지 밖의 정확한 원문으로 이동한다. reasoning·native metadata·도구/시스템 기록은 검색하지 않으며 인용의 승인 주장은 쓰기 권한이 아니다. 별도 embedding·검색 인덱스·모델 호출은 없고 재시작·되감기·삭제를 원본 DB에서 바로 반영한다. 관련 통합 11개·타입/빌드·선택 E2E 9개 통과(`tests/integration/recall.rs`, `web/e2e/recall.spec.ts`, RULEBOOK §29). 영구 삭제 뒤 화면에 남는 결과를 E2E에서 재현해 세션 삭제·프로젝트 보관 이벤트의 공용 검색 cache 무효화를 고쳤다. 의미 검색은 별도 미완료 범위다.
- [ ] MEMORY-005 의미 검색을 유지한다면 embedding 생성·저장·재색인·비활성화를 구현한다.
- [ ] MEMORY-006 선택적 embedding 모델을 기본 서버 시작 시 로딩하지 않는다.
- [ ] MEMORY-007 삭제한 세션·기억이 검색 인덱스와 캐시에 남지 않게 한다. 진행: 키워드 회상·직접 등록 기억은 원본 DB를 조회하며 별도 검색 인덱스가 없다. 삭제/보관 이벤트의 화면 검색 cache, 기억 삭제/출처 해제의 기억 cache와 기억 변경의 context cache 갱신을 검증했다. 삭제한 기억은 다음 HTTP 시스템 입력에서 빠지고 시스템 hash가 다른 CLI native context도 재사용하지 않는다. 과거 모델 요청·이미 전달한 사본·백업의 소급 삭제는 아니며 화면에 구분한다. 선택적 embedding의 삭제·재색인 계약은 아직 미완료다.
- [x] MEMORY-008 메모리 추출·압축 연동의 현재 지원 범위를 조사하고 미지원 옵션을 노출하지 않는다. 현재는 사용자 직접 확인한 기억 CRUD·다음 턴 배경 전달과 키워드 메시지 회상만 지원한다. 자동 추출·모델용 기억 쓰기·embedding/의미 검색 옵션은 없으며 압축은 대화 이력만 요약하고 확인한 기억은 별도 입력으로 유지한다. `user_memories_v1`을 알리지 않는 서버에서는 기억 편집·검색 항목을 숨긴다. 자동 쓰기 거부·압축 뒤 기억 유지·구형 서버 UI를 서버/브라우저 시험으로 검증했다.

## 12. 파일·검색·코드·편집 도구

근거: S18의 tool catalog와 builtin tool schema. 이름은 호환 가능하면 유지하고 실행은 Rust 내부로 통합한다.

- [x] TOOL-001 도구 registry에 입력 schema·권한·부작용·취소·출력 한도 metadata를 정의한다. 검증: `src/tools/mod.rs::specs`(schema·effect·cancellable·max_output_bytes), `GET /api/v1/tools`.
- [ ] TOOL-002 tool discovery·alias·`load_tool`·직접 호출이 같은 registry를 사용한다.
- [x] TOOL-003 지원하지 않는 도구 호출을 정상 결과처럼 반환하지 않는다. 검증: `tests/integration/turns.rs::user_tool_requests_and_boundaries`(unsupported_tool → failed).
- [x] TOOL-004 `find`의 경로 fragment·AND 검색·base 범위·결과 한도를 구현한다. 검증: `tools::search::tests::find_and_matches_fragments`.
- [x] TOOL-005 `glob`의 패턴 union·정렬·offset·ignore 설정을 구현한다. 검증: `tools::search::tests::glob_respects_ignore_and_noise`.
- [x] TOOL-006 `list`의 즉시 자식·숨김 파일·크기·mtime·mode·pagination을 구현한다. 검증: `tools::fs::tests::list_hidden_meta_and_pages`.
- [x] TOOL-007 `grep`의 정규식/문자열·복수 범위·glob filter·content/files/count를 구현한다. 검증: `tools::search::tests::grep_modes_context_offset`.
- [x] TOOL-008 검색 context·offset·잘림 표기·오류를 일관되게 반환한다. 검증: `tools::search::tests::grep_modes_context_offset`(context·offset·limit·잘림 표기).
- [x] TOOL-009 ignore와 gitignored 포함 옵션을 모든 검색 도구에서 일관되게 적용한다. 검증: find·glob·grep 공통 walker(`include_noise`), `tools::search::tests::glob_respects_ignore_and_noise`.
- [x] TOOL-010 `read`의 단일/배치·라인 범위·겹침 병합·인코딩 처리를 구현한다. 검증: 단일 `path` 또는 배치 `files[{path,offset,limit}]`(최대 10, 동시 사용 거부), 같은 파일의 겹치거나 맞닿은 범위 병합, 파일별 오류 격리, 배치 출력 한도, 항목별 경계 재검사, 줄 범위·큰 limit 축소·offset 0·UTF-8 이외 표시(`tools::fs::tests::batch_read_merges_overlaps_and_isolates_errors`, `read_ranges_binary_and_errors`).
- [x] TOOL-011 대형 파일을 전체 적재하지 않고 bounded range로 읽는다. 검증: 줄 단위 bounded 읽기, `tools::fs::tests::read_ranges_binary_and_errors`.
- [x] TOOL-012 이미지 metadata·resize·모델 첨부 표현을 구현한다. 검증: 기존 업로드 변환과 프로젝트 capability 읽기를 실제 `read`→runner→OpenAI/Anthropic/Gemini typed 이미지 입력에 연결했다. 원문 4MiB·해상도/픽셀/할당 제한, 방향 보정·최대 1024px·투명 배경 합성·첫 프레임 JPEG를 재사용하고 bytes/base64는 로그·이벤트·tool JSON에 저장하지 않는다. metadata에서 재시작·retry 입력을 복원하며 원문 변경·권한 철회·미지원 모델을 명시적으로 거절한다. 이미지 16개·첨부 15개·HTTP provider 6개·도구 배치 3개 및 웹 capability 검사 통과.
- [ ] TOOL-013 PDF 페이지 범위·텍스트 추출·이미지 페이지·OCR 지원을 선택 의존성으로 구현한다.
- [x] TOOL-014 binary의 제한된 hex와 잘못된 인코딩을 처리한다. 검증: `tools::fs::tests::read_ranges_binary_and_errors`(hex·invalid_utf8).
- [x] TOOL-015 없는 파일·디렉터리·special file·읽기 실패를 구분한다. 검증: `tools::fs::tests::read_ranges_binary_and_errors`(not_found·is_directory), special_file 분기.
- [ ] TOOL-016 `code_graph`의 파일 outline·symbol 검색·정의·참조를 구현한다.
- [ ] TOOL-017 `code_graph`의 callers/callees·imports/dependents·impact를 지원 언어별로 검증한다.
- [ ] TOOL-018 parser가 지원하지 않는 언어는 명확히 표시하고 추측한 관계를 사실로 반환하지 않는다.
- [ ] TOOL-019 코드 인덱스의 증분 갱신·파일 삭제·rename·대형 저장소 취소를 구현한다.
- [x] TOOL-020 `edit`의 정확한 원문 일치·유일성·변경 전 revision 검사를 구현한다. 검증: Linux: `tools::fs::tests::edit_requires_unique_match_and_preserves_permissions`, `tests/integration/turns.rs::approved_edit_applies_once_and_conflicts_if_file_changed`.
- [x] TOOL-021 `apply_patch`의 add/update/delete/move·다중 hunk·개행 보존을 구현한다. 검증: `tools::patch::tests`(add/update/delete/move·다중 hunk·위치 표시·End of File·CRLF·끝 개행 보존), `tests/integration/turns.rs::apply_patch_shows_per_file_diff_and_applies_once_after_approval`.
- [x] TOOL-022 여러 파일 편집의 부분 성공/실패와 실제 반영 목록을 정확히 반환한다. 검증: 사전 확인 실패 시 아무것도 쓰지 않음, 중간 쓰기 실패 시 반영분 되돌림과 실패 파일·되돌리지 못한 파일 보고(`tools::patch::tests::write_failure_midway_rolls_back_applied_files`), 성공 시 `applied` 목록.
- [x] TOOL-023 파일별 atomic write·동시 편집 충돌·권한·symlink 보존 정책을 구현한다. 검증: 파일별 임시 파일+fsync+rename(`atomic_write`, 권한 유지), sha256 조건으로 동시 편집 충돌 거부, 권한 오류 코드, symlink는 프로젝트 안 대상 파일만 수정(`resolve`).
- [x] TOOL-024 도구 오류·출력 truncation·timeout·취소가 후속 성공에 가려지지 않게 한다. 검증: 셸 오류에 출력 첨부(`ToolError::with_output`), 실패 결과는 모델 tool 메시지 `is_error`로 전달(`tests/integration/turns.rs`).
- [ ] TOOL-025 Windows path·UNC·Unicode·Linux permission·ARM64를 회귀 시험한다.

## 13. 셸·백그라운드 작업·터미널

- [x] EXEC-001 Bash/PowerShell 등 OS별 기본 셸과 사용자 지정 셸을 지원한다. 검증: 서버·프로젝트 범위 설정 `exec.shell`(default·bash·sh·zsh·pwsh·powershell·cmd, 목록 밖 값 거부). 기본은 Linux bash·Windows PowerShell(터미널은 로그인 셸). 모델 셸은 계획 때 셸을 승인 대상에 고정해 승인 후 설정이 바뀌어도 승인한 셸로 실행하고, 사용자 작업·새 터미널도 설정을 따른다(`tests/integration/tasks.rs::configured_shell_applies_and_is_fixed_at_approval`). Windows는 release 교차 빌드만 확인, 실제 Windows 실행은 TOOL-025·PC 검증에서 확인.
- [x] EXEC-002 cwd·환경·stdin·stdout·stderr·exit code·signal을 관리한다. 검증: `tools::shell::tests::runs_and_captures`(cwd·stdin null·stdout/stderr·exit code·signal 기록).
- [x] EXEC-003 대용량 stdout/stderr를 메모리 대신 제한된 buffer와 파일로 처리한다. 검증: `tests/integration/tasks.rs::large_output_goes_to_bounded_file_not_memory`(10MB 출력, 파일 8MiB 상한·생략 바이트 표시).
- [x] EXEC-004 foreground hold 후 background 전환과 즉시 background 실행을 구현한다. 검증: `tests/integration/tasks.rs::model_shell_with_hold_detaches_and_result_reaches_next_turn`(hold 안 완료는 도구 결과, 초과는 task_id).
- [x] EXEC-005 task list/read/wait/cancel과 안정적인 작업 ID를 구현한다. 검증: `tests/integration/tasks.rs`의 목록·offset 읽기·wait·cancel과 도구 실행, `tests/integration/task_start.rs`의 동시 동일 키·다른 본문/키 누락 거부·접수 transaction 실패·최종 receipt 저장 실패/정리/재시작·접수 직후 중단을 확인했다. 직접 시작은 receipt·작업·로그·이벤트를 먼저 commit하고 한 요청만 실행하며, 결과 불명은 같은 작업 ID를 보존하고 자동 재실행하지 않는다. 사전 검증 뒤 프로젝트 경로가 바뀌면 접수 transaction에서 `project_changed`로 거부해 다른 폴더에서 실행하지 않는다(`tasks::tests` 1개). 화면의 이중 submit 방지·동일 키 결과 확인·명시적 다음 명령을 실제 Chrome의 서버 도착 전/처리 후 transport abort·최종 DB 기록 실패로 검증했다(`web/e2e/task-start.spec.ts`). 관련 Rust 통합 53개·경로 변경 거부/정상 기록 단위 1개·새 작업 시작 Chrome 3개와 기존 로그 조회/시작·취소 2개, 웹 타입/빌드 통과. Windows x64·Linux ARM64 교차 빌드와 격리 Wine의 같은 ID 재전송·최종 receipt 실패/결과 불명·파일 부작용 1회도 확인했다. 지원 OS 실환경은 PC·QA 검증으로 별도 유지한다.
- [x] EXEC-006 wait를 busy polling 없이 완료·새 입력·알림에 반응하게 한다. 검증: 완료 watch와 영속 이벤트 cursor 변경 알림으로만 조회하며 주기적 polling은 없다. 같은 세션의 사용자 입력·대기 입력·작업/에이전트 결과·관련 알림에 반응하고, 다른 세션 입력은 무시한다. `wake_reason`으로 완료·새 입력·알림·timeout·서버 종료·cursor 만료(resync)를 구분하며 기다림 종료는 프로세스를 취소하지 않는다. `after_event_seq`와 반환 cursor로 호출 사이 입력 유실·중복 알림을 막는다(`tests/integration/task_wait.rs` 3개, 기존 `tests/integration/tasks.rs` 5개). 전체 회귀: Rust 224개·Vitest 28개·Playwright 65개 통과(opt-in 각각 7개·2개 제외), 타입 검사·서버/웹 빌드·업데이트 통합 시험 통과.
- [x] EXEC-007 hard timeout과 출력 대기 시간을 구분한다. 검증: `tests/integration/tasks.rs::cancel_timeout_and_wait_timeout_are_distinct`(wait 시간 초과는 작업 유지, hard timeout은 종료).
- [x] EXEC-008 종료 코드와 종료 신호·timeout·사용자 취소를 구분한다. 검증: `tools::shell::tests::runs_and_captures`, `timeout_kills_process_group`, `cancel_stops_command`.
- [x] EXEC-009 task 소유 세션과 외부 프로세스 트리를 연결한다. 검증: `tasks` 행의 session_id·call_id·pid(process group), `tests/integration/tasks.rs`(취소 시 그룹 전체 종료, call_id 연결).
- [x] EXEC-010 세션 종료·서버 종료·부모 사망 시 소유 프로세스 정리 정책을 적용한다. 검증: 세션 보관은 실행 중 작업이 있으면 거절(명시적 취소 필요, `tests/integration/tasks.rs::cancel_timeout_and_wait_timeout_are_distinct`), 서버 정상 종료는 작업 트리 취소(`tasks::stop_all`, `shutdown_cancels_and_crash_leftovers_become_unknown`). 부모 사망: Linux는 재시작 때 실행 표식이 일치하는 잔여 프로세스(setsid로 분리된 자손 포함)만 종료하고 상태는 `unknown` 유지·종료 개수를 사유에 기록(`crash_leftover_processes_are_reaped_by_task_marker_only`). Windows는 Job Object가 서버 사망과 함께 트리를 종료(wine에서 서버 SIGKILL 후 손자까지 종료·재시작 사유 "남은 프로세스는 없습니다" 확인). 한계: Linux에서 표식을 지운 자손(`env -i`)이 그룹까지 떠나면 재시작 정리 대상에서 빠짐.
- [x] EXEC-011 백그라운드 완료 결과를 모델 호출 없이 원래 세션에 저장한다. 검증: `tests/integration/tasks.rs`(note 1개, 다음 턴 모델 입력에 포함).
- [x] EXEC-012 결과 기록의 중복 방지·클라이언트 재연결 전달을 구현한다. 검증: 상태 전이 guard로 note 1회(`tests/integration/tasks.rs`), `message.created`·`task.changed` 이벤트 cursor 재전송.
- [x] EXEC-013 재시작으로 결과를 확인할 수 없는 작업은 결과 불명으로 표시한다. 검증: `tests/integration/tasks.rs::shutdown_cancels_and_crash_leftovers_become_unknown`.
> 2027-01-02 사용자 결정으로 원격 감시 기능을 제거했다(저장된 기록은 남긴다). EXEC-014~017의 원격 감시 구현·시험은 더 이상 제품에 없다.

- [x] EXEC-014 원격 job 상태 API 등록·조회·감시 취소를 구현한다. 검증: 대화별 등록(멱등)·목록·조회·지금 확인·감시 취소와 재시작 뒤 이어 감시, 기한 경과 `timed_out`(`tests/integration/remote_watches.rs` 6개, `remote_watches::tests`, `web/e2e/remote-watch.spec.ts`). 실제 외부 HTTPS 서비스는 loopback fixture와 별개로 미검증.
- [x] EXEC-015 승인된 정확한 HTTPS URL만 조회하고 redirect·원격 mutation을 실행하지 않는다. 검증: HTTPS·사용자 정보/fragment 없는 URL만 등록, GET만·인증/쿠키 없음, 3xx는 따라가지 않고 `redirect_refused`로 중단, 5xx·비 JSON은 기록 후 계속(`redirect_stops_watch_and_transient_errors_keep_watching`). 시험 전용 loopback 평문 예외는 설정으로만 켠다(RULEBOOK §33).
- [x] EXEC-016 원격 감시 취소와 원격 작업 자체 취소를 분리한다. 검증: 감시 취소는 revision 비교 후 조회만 멈추고 `remote_job_cancelled: false`를 돌려주며 원격에 추가 요청이 없다(`cancel_stops_only_watching_and_failure_value_fails`, E2E).
- [x] EXEC-017 로컬 명령 성공·원격 job 성공·알림 저장·앱 열람을 구분한다. 검증: 원격 상태·감시 결과·연결된 로컬 작업·알림 저장/앱 전달/열람을 다른 필드로 두고 화면에 나눠 표시한다. 결과만으로 모델을 부르지 않고 다음 요청에 신뢰하지 않는 note로 전달한다(`watch_reports_remote_success_separately_from_local_task_and_notification`, `result_reaches_next_model_request_as_untrusted_note`, E2E).
- [ ] TERM-001 Linux PTY와 Windows ConPTY 기반 터미널을 구현한다.
- [x] TERM-002 터미널 생성·목록·이름 변경·종료를 구현한다. 검증: `tests/integration/terminals.rs`(생성·revision 이름 변경·kill·exit 코드·삭제), e2e 터미널.
- [x] TERM-003 입력·resize·출력 stream·구독/해제를 구현한다. 검증: `tests/integration/terminals.rs::io_resize_single_use_ticket_and_exit`(입력·`stty size` 30 100·일회용 티켓), e2e 터미널.
- [x] TERM-004 snapshot·scrollback·wrap 정보·재연결 화면 복원을 구현한다. 검증: 재연결 snapshot(`tests/integration/terminals.rs`), cols/rows 저장, e2e 새로고침 후 화면 복원.
- [ ] TERM-005 모바일 키보드·Ctrl/Alt/Esc·한글 IME·붙여넣기를 지원한다. 진행: 다음 키 한 번에 적용되는 Ctrl/Alt와 Esc·Tab·화살표 보조키, IME 조합 중복 입력 차단, 여러 줄 붙여넣기 확인과 bracketed paste를 구현했다(`web/app/components/terminal/`). 단위 27개, 모바일 viewport의 실제 PTY 바이트 E2E와 기존 모바일·터미널 캡처 E2E 7개 통과. 남음: Android/iOS 실기기 한글 키보드·클립보드 확인.
- [x] TERM-006 출력 폭주 시 UI와 서버가 멈추지 않도록 backpressure를 구현한다. 검증: `tests/integration/terminals.rs::output_flood_does_not_block_server_and_slow_client_gets_reset`(30MB 출력 중 API 1초 내 응답, 느린 클라이언트 reset, scrollback 상한).
- [x] TERM-007 터미널 capture·프로젝트 script와의 연결을 구현한다. 검증: `FILEUI-010`의 프로젝트 script·작업 로그 연결에 더해 인증된 읽기 전용 `GET /terminals/{id}/capture`와 터미널 탭의 텍스트 사본/다운로드를 연결했다. 고정 원본의 화면 셀 기반·0부터 시작·끝 포함·음수 줄 번호·범위 clamp/역순 빈 결과 계약을 유지한다. Rust `vt100=0.16.2`가 UTF-8·CR/지우기·색·alternate screen·물리적 wrap을 해석하며 최근 최대 1024줄과 현재 화면을 원시 출력 ring과 분리한다. resize를 반영하고 화면 사본은 직렬·원자적으로 저장한다. 종료/재시작 후에는 보존된 화면이라고 표시하며 구형 raw 출력 복원은 `legacy_output`으로 구분한다. 손상/누락을 빈 성공으로 바꾸거나 명령을 재실행하지 않고, 캡처 사본은 자동 갱신/기기 저장하지 않으며 기록 삭제 때 서버 사본도 지운다. 단위 4개·실제 PTY 통합 5개(인증·범위·재시작·손상·삭제·30MB 출력 폭주)·선택 E2E 14개·타입/빌드 통과(`tests/integration/terminals.rs`, `web/e2e/terminal-capture.spec.ts`, script/자원 복원/기존 터미널 회귀). parser 16개의 scrollback을 채운 단독 debug 측정에서 추가 RSS는 80×24 약 42MiB, 500×300 약 325MiB였다(서버/PTY/브라우저 메모리 제외). 새 crate 4개의 개발 소스 약 2.1MiB·debug rlib 약 2.6MiB, 첫 변경 library 검사 빌드 37.8초·공통 cache의 parser warm build 0.16초; 완전 cache-cold 비용과 release 실행 파일 증가량은 미계측이다. 새 의존성은 모두 허용 라이선스이며 전체 라이선스 검사는 별도 파일 안전 후보 `winx` 때문에 실패 상태를 유지한다. Windows/ARM64 의존성 그래프는 확인했으나 실제 Windows ConPTY·ARM64 실행은 별도 미검증이다.
- [x] TERM-008 서버 재시작 뒤 복원 가능한 화면과 실제 생존 프로세스를 구분한다. 검증: `tests/integration/terminals.rs`(재시작 후 running 아님·화면 복원·티켓 거부, 비정상 종료 잔여 행은 lost).

## 14. Git·워크트리·변경 이력

- [x] GIT-001 상태·diff·untracked·staged diff를 정확히 조회한다. 검증: `tests/integration/git.rs`(Unicode 경로·untracked·staged diff).
- [x] GIT-002 파일/hunk 선택 stage와 stale diff 거부를 구현한다. 검증: `tests/integration/git.rs::hunk_level_stage_and_unstage`(hunk 선택 stage·unstage, 범위 밖·오래된 fingerprint 거부), 파일 단위 stale 거부.
- [x] GIT-003 commit·push·pull·fetch·merge의 권한과 결과를 처리한다. 검증: `tests/integration/git.rs::rename_remote_ops_merge_and_history`(fetch 작업 트리 불변, pull ff-only·갈라짐 거절, force 없는 push 거절, merge 충돌 시 abort로 원상태). Git 부작용 전에 결과 불명 receipt를 commit하고 최종 응답·이벤트를 함께 확정한다. 접수 SQL/COMMIT 실패는 실행하지 않으며, 실행 뒤 이벤트·receipt·COMMIT·HEAD/fingerprint 확인 실패는 같은 키와 재시작 후에도 재실행하지 않는다. 알려진 명령 오류도 저장해 재생한다. 화면은 원래 대상·fingerprint·키를 보존해 재확인하고 미확정 동안 새 변경을 막으며 새 커밋 초안을 지우지 않는다. 저장소를 조회할 수 없어도 재확인은 남는다. Git·receipt·공유 자원 통합 11개, Git 단위 4개, 타입/서버/웹 빌드와 실제 응답 유실·이중 submit·조회 복구·hunk·worktree E2E 6개 통과. 조회 복구 E2E의 첫 실행은 자동 재조회로 사라진 이전 버튼을 기다려 timeout이 났고, 현재 화면 상태의 조회 버튼을 선택하도록 fixture를 수정해 통과했다(`tests/integration/git_receipts.rs`, `web/e2e/git-recovery.spec.ts`).
- [x] GIT-004 branch 목록·생성·이름 변경·전환·이름 검증을 구현한다. 검증: 목록·생성·전환(`tests/integration/git.rs`), 이름 변경(덮어쓰기 거부), 이름 검증 단위 시험.
- [x] GIT-005 stash save/list/pop과 discard는 실제 노출 여부를 확인하고 명시적 승인 하에만 제공한다. 검증: Git 화면·route에 stash 저장·목록·pop과 파일 discard를 연결하고 대상·변경 요약 확인 뒤 fingerprint가 같을 때만 실행, untracked 보존·pop 충돌 시 stash 보존(`src/git.rs`, `web/app/components/git/`). `tests/integration/git_stash.rs` 9개·기존 `git`·`git_receipts`, 확인 화면 단위 4개, `e2e/git-stash.spec.ts`·`git-recovery.spec.ts` 통과.
- [x] GIT-006 작업 중인 사용자 변경을 자동 stash/reset/clean하지 않는다. 검증: `tests/integration/git.rs`(충돌 전환 거부 후 변경 보존, unstage 시 작업 트리 불변).
- [x] GIT-007 worktree 생성·진입·복귀·목록·merge·제거·prune을 구현한다. 검증: Grove가 만든 worktree는 `data/worktrees/<id>`·브랜치 `grove/<이름>`으로 만들고 `worktrees`에 기록한다. 생성 전 소유권과 결과 불명 receipt를 같은 transaction에 저장하며 migration 41은 기존 기록을 보존하고 `unknown`을 추가한다. 생성·merge·제거·prune의 최종 DB 저장 실패와 재시작·같은 키 확인은 새 파일·commit을 건드리지 않는다. 미확정 생성은 실행 위치로 선택할 수 없으며, 사용자가 검토한 현재 폴더·등록 경로·브랜치·공유 Git metadata가 일치할 때만 별도 확인으로 사용한다. 이 확인은 옛 생성 receipt를 성공으로 바꾸지 않는다. merge abort가 실제로 실패하면 원상 복구를 주장하지 않고 결과 불명으로 보존한다. 화면은 원래 대상·키·새 이름 초안을 보존하고 미확정 중 새 변경을 막는다. Git·worktree·공유 자원 통합 24개, TS 계약 3개, 저장소 migration 단위 5개, 타입/서버/웹 빌드와 관련 E2E 12개 통과(`tests/integration/worktree_receipts.rs`, `tests/integration/worktrees.rs`, `web/e2e/worktree-recovery.spec.ts`). 서버 빌드의 최초 실행은 공통 cache 공간 부족으로 실패했으며, 이 작업이 새로 만든 종료된 시험 실행 파일 4개만 정리하고 같은 경로·설정으로 재개해 통과했다. 실제 Windows 실행은 미검증이다.
- [x] GIT-008 새 작업의 현재 폴더/격리 worktree 선택을 명시하고 자동 격리 기본값은 별도 결정한다. 검증: 새 대화 생성 시 `worktree_id`를 명시하거나 대화 화면의 "작업 위치"에서 고른다. 들어가 있으면 도구·백그라운드 작업·승인 계획·지침 파일·파일 변경 되돌리기가 worktree 경로를 쓰고(`sessions::exec_root`), 분기·자식 에이전트는 부모 위치를 물려받는다. 경로가 사라지면 다른 폴더에서 실행하지 않고 거부한다. 기본값은 프로젝트 폴더(자동 격리 없음)로 두었고, 자동 격리를 기본으로 할지는 사용자 결정으로 남긴다.
- [x] GIT-009 dirty tree의 leave/carry 선택과 대형 저장소 경고를 처리한다. 검증: 원래 폴더에 커밋하지 않은 변경이 있으면 `worktree_dirty_choice`로 leave/carry 선택을 요구하고, carry는 추적 diff와 untracked 파일을 복사하되 원래 폴더는 그대로 둔다. 실패한 부분 생성물·소유권은 미확정으로 보존하며 자동 삭제하지 않는다. 추적 파일 20,000개 초과는 `worktree_large_repo` 확인 뒤에만 만든다. 큰 저장소 경고가 이미 고른 carry를 버려 확인 화면을 반복하는 결함을 실제 E2E로 재현·수정했다. 두 확인의 원래 이름·leave/carry·큰 저장소 승인값을 함께 보존하고, 경고 중 새 이름 입력과 원래 폴더의 변경도 보존한다. dirty→carry→large 및 large→새 변경→leave의 두 경로를 실제 20,000개 초과 저장소에서 검증했다(`tests/integration/worktrees.rs::large_repo_requires_confirmation`, `web/e2e/worktree-recovery.spec.ts`).
- [x] GIT-010 소유권 없는 worktree·변경 중인 tree를 자동 삭제하지 않는다. 검증: 소유 아닌 worktree는 목록 표시만 하고 제거·merge·prune 대상이 아니다. 대화가 들어가 있으면 제거 거부(`worktree_in_use`), 변경이 있으면 force 없이 거부하고 화면은 서버가 센 변경 개수로 다시 확인받은 뒤에만 강제 제거한다. 회귀: Vitest 28개·Playwright 88개(opt-in 2개 제외). Rust는 처음 기록한 241개가 실패 묶음에서 멈춘 집계였고, 뒤 묶음의 migration 흉내 시험(`tests/integration/task_logs.rs`)이 깨져 있던 것을 ARCH-013 묶음에서 고친 뒤 전체 315개 통과(opt-in 7개 제외).
- [x] GIT-011 세션별 파일 checkpoint·변경 목록·patch 조회를 구현한다. 검증: `write`·`edit`·`apply_patch`가 성공하면 실행 직전·직후 내용을 sha256 이름의 blob(`data/blobs`, 16MiB 초과는 sha만)으로 보관하고 `file_changes`(migration 28)에 도구 결과 확정과 같은 transaction으로 기록. `GET /sessions/{id}/file-changes`(턴·호출·종류·전후 sha), `GET /file-changes/{id}/diff`(`tests/integration/file_changes.rs`).
- [x] GIT-012 턴별/파일별 undo·redo에 현재 revision 검사를 적용한다. 검증: 대상 전체의 현재 sha를 먼저 확인하고(같은 파일의 여러 변경은 순서대로 계산) 충돌·실행 중 요청·다른 세션 ID를 거절한다. 부작용 전 결과 불명 receipt를 commit하고 완료 receipt·변경 상태·이벤트를 한 transaction에 기록한다. 쓰기 실패 시 이전 파일 복원을 시도하되 결과 불명을 보존하며 자동 재실행하지 않는다. 두 동작×5개 접수/완료 SQL·실제 COMMIT·이벤트 실패, 재시작과 같은 키 재전송을 검증했다(`tests/integration/file_changes.rs`). 화면의 요청 묶음/파일 단위 적용·같은 키 결과 확인·미확정 시 새 적용 잠금·실제 transport abort·이중 클릭·최종 기록 실패를 Chrome으로 확인했다(`web/e2e/changes.spec.ts`, RULEBOOK §23).
- [x] GIT-013 undo/redo와 대화 rewind를 별도 UI와 계약으로 유지한다. 검증: 파일 변경 이력은 별도 API(`file-changes`)·별도 패널("대화 되감기와 별개" 안내)이고 대화 메시지에 섞이지 않으며, rewind는 파일을 건드리지 않음(SESSION-008)(`tests/integration/file_changes.rs`, `tests/integration/rewind.rs`).
- [x] GIT-014 세션 전체 review diff와 기준 snapshot을 제공한다. 검증: `GET /sessions/{id}/review`가 파일마다 이 세션 첫 변경 전 상태(기준 snapshot)와 지금 디스크 내용을 비교하고, 되돌린 변경은 빼며 세션 밖 수정도 드러냄(`tests/integration/file_changes.rs`, `web/e2e/changes.spec.ts`). 회귀: Rust 236개·Vitest 28개·Playwright 68개 2회 연속(opt-in 7·2개 제외). 함께 고친 결함: 실행 상태로 열림을 계산하던 패널(백그라운드 작업·자식 작업·Goal·터미널 목록)이 항목이 끝나면 사용자가 연 패널까지 닫던 문제(`state/autoOpen.ts`) — 앞서 기록한 백그라운드 작업 e2e 간헐 실패의 원인.
- [x] GIT-015 commit 목록·commit별 파일 diff·base branch 변경을 지원한다. 검증: commit 목록(log)·commit별 파일·diff(`commits/{hash}`)·base 비교(`compare?base=`), `tests/integration/git.rs`.
- [x] GIT-016 저장소별 mutation 직렬화와 읽기 일관성을 보장한다. 검증: 저장소별 mutation 잠금, `tests/integration/git.rs::concurrent_mutations_are_serialized`(동시 커밋 중 하나만 성공), 읽기는 `--no-optional-locks`.
- [ ] GIT-017 GitHub 인증·저장소/issue/PR 검색·PR 생성·상태·timeline을 구현한다.
- [ ] GIT-018 CI/check 상세·merge·auto-merge는 명시적 권한과 정확한 head 검증을 적용한다.
- [ ] GIT-019 GitLab/Gitea forge 기능은 실제 노출과 사용 여부를 조사해 유지 범위를 결정한다.
- [ ] GIT-020 Git 실행 파일을 기본 패키지에 포함할지 선택 설치할지 라이선스·용량 기준으로 결정한다.

## 15. 서브에이전트·워크플로·Goal

- [x] AGENT-001 Lead와 자식 작업의 소유권·부모 ID·작업 ID를 정의한다. 검증: `agent_runs`(parent_session·parent_turn·parent_call·child_session·run ID), `tests/integration/agents.rs::runs_belong_to_their_parent_session`(다른 세션 run 조작 거부).
- [x] AGENT-002 역할 정의 목록·본문 조회·생성·수정·삭제를 구현한다. 검증: `tests/integration/definitions.rs`, `web/e2e/workspace.spec.ts` 설정 시험.
- [x] AGENT-003 builtin 정의와 사용자 override를 구분하고 원본 복원을 지원한다. 검증: `tests/integration/definitions.rs::edit_compare_restore_and_conflict`.
- [x] AGENT-004 역할 편집에 revision 검사와 잘못된 ID·빈 본문 검증을 적용한다. 검증: `tests/integration/definitions.rs::edit_compare_restore_and_conflict`, `custom_definitions_lifecycle`.
- [ ] AGENT-005 역할별 provider/model/effort/fast/context/fallback/disabled 설정을 구현한다.
- [x] AGENT-006 spawn/send/status/list/wait/cancel과 결과 전달을 구현한다. 검증: `agent` 도구 spawn/send/status/list/wait/cancel, `tests/integration/agents.rs`(결과 전달·같은 턴 wait·send 후속 지시).
- [ ] AGENT-007 동시 실행·깊이·비용·자원 한도를 적용한다. 진행: 깊이 2·부모 대화당 동시 4·서버 전체 16 한도와 자식 턴의 프로젝트/서버 token·시간·비용 예산 snapshot을 적용한다. 부모당 한도 초과 위임이 실행 없이 `limit`으로 실패하고 자식 턴이 프로젝트 예산을 받는 것을 시험했다(`tests/integration/agents.rs::per_parent_limit_refuses_extra_children_and_children_inherit_budget`). 깊이·서버 전체 한도의 통합 시험과 자식 전체 합산 비용 한도는 남았다.
- [x] AGENT-008 부모 취소·종료·재시작 시 자식 작업의 처리 정책을 구현한다. 검증: `tests/integration/agents.rs::parent_cancel_cascades_and_restart_interrupts_children`(부모 턴 취소→자식 취소, 재시작→interrupted 보고·자동 재실행 없음, 실행 중 보관 거부).
- [x] AGENT-009 agent 작업 진행·도구·최종 결과를 타임라인에 구분 표시한다. 검증: 부모 대화의 맡긴 작업 패널(진행 상태)·`agent_result` 결과 카드, 자식 대화에 도구·응답 타임라인, e2e 자식 에이전트 위임.
- [x] AGENT-010 다른 세션 메시지와 사용자 메시지의 출처를 보존한다. 검증: 자식 지시 메시지 `content.source`(agent_run·부모 세션) 기록과 "부모 에이전트의 지시" 표시(`tests/integration/agents.rs`, e2e).
- [x] AGENT-011 작업 결과·첨부파일이 올바른 부모 세션으로 한 번 전달되게 한다. 검증: `finish_turn`과 같은 transaction에서 부모 세션에 note 1회(`delivered_turn_id`), `tests/integration/agents.rs`(note 개수·send마다 1회).
- [x] AGENT-012 에이전트가 미완료 자식 작업을 완료로 보고하지 않게 상태 계약을 적용한다. 검증: spawn/send 결과는 running, 종료 상태에서만 note·완료 표시, 지침에 "running을 완료로 보고 금지"(`tests/integration/agents.rs`).
- [x] AGENT-013 solo/위임 등 orchestration 모드와 역할 허용 정책을 구현한다. 범위/부모 계층의 solo·off와 역할 허용 교집합을 discovery/승인/실행 transaction에서 재검사하고, 철회 후 기존 결과 조회·취소는 유지한다. 기능 Rust 22개·E2E 2개와 40 공존 인수의 agent_policy 6개·E2E 2개 통과. 37의 실행 설정 링크 실패는 별도 SETTINGS-021에 보존한다.
- [x] AGENT-014 자동 위임 여부는 사용자 정책으로 제어하고 기본값을 확정한다. 검증: 설정 `agents.delegation`(off/ask/auto, 기본 ask), `tests/integration/agents.rs`(기본 승인 대기·off 시 delegation_disabled·auto).
- [x] AGENT-015 workflow 목록·생성·본문 조회·편집·삭제·활성화/비활성화를 구현한다. 검증: `tests/integration/definitions.rs::custom_definitions_lifecycle`.
- [x] AGENT-016 workflow 변경의 새 턴 적용 시점과 세션 표시를 일치시킨다. 검증: WORKFLOW-006과 같은 구현. 요청 접수 때 워크플로 snapshot을 고정하고, 실행 중 표시는 이번 요청의 워크플로와 "바꾸면 다음 요청부터 적용"을 함께 보여 준다(`tests/integration/turns.rs::disabled_or_deleted_workflow_never_changes_active_turn_and_next_turn_uses_default`, `web/e2e/effort.spec.ts`).
> 2027-01-02 사용자 결정으로 Goal 기능을 제거했다(저장된 기록은 남긴다). AGENT-017·018의 구현·시험은 더 이상 제품에 없다.

- [x] AGENT-017 Goal/task 목록·추가·변경·완료·취소·순서를 영속 저장한다. 검증: `goals` 테이블·API·`goal` 도구, `tests/integration/goals.rs`(추가·상태·순서·revision 충돌·재시작 후 유지), e2e Goal.
- [x] AGENT-018 미완료 Goal 알림과 idle reminder가 무한 자동 턴을 만들지 않게 한다. 검증: 미완료 Goal은 다음 요청 지침에만 포함, 자동 턴 없음(`tests/integration/goals.rs::model_manages_goals_reminder_reaches_next_turn_and_no_auto_turns`).
- [x] AGENT-019 세션 간 작업 생성·결과 보고의 reportsBack 가능 여부를 명시한다. 검증: 에이전트가 지시한 턴만 부모에 보고, 사용자가 자식 대화에 직접 보낸 턴은 보고하지 않음(`tests/integration/agents.rs`).
- [ ] AGENT-020 §15.1의 최신 봇 분석을 기준으로 그룹 대화방·리액션·봇 간 전달의 구현 범위를 확정한다. 봇 자체와 위임용 에이전트·외부 채널 봇은 구분한다.
- [x] AGENT-021 사용 중인 기본 워크플로우·에이전트 목록과 원문 지침을 고정 기준에서 추출하고 첫 전환 필수로 제공한다. 검증: `assets/baseline-manifest.json`, `definitions::tests::builtins_match_baseline_manifest`, `tests/integration/definitions.rs::builtin_agents_and_workflows_preserved_byte_for_byte`.
- [x] AGENT-022 기본 역할·모델 연결·지침·실행 규칙을 한 화면에서 확인하고 별도 템플릿 설치 없이 사용할 수 있게 한다. 41의 인증된 조회 전용 개요를 실제 Settings 정의 편집에 연결했다. 통합에서 실제 역할 ID를 사용한 승인 판정, solo/허용 역할 교집합·상위 off·깊이 제한 표시를 보완했다. `validation-dnjdciwr`에서 agent_overview 5개·agent_policy 6개, 개요 Vitest 11개·E2E 5개와 타입 통과. 모델 상속/다음 기본값·미확인·민감정보 가림·권한·역순 응답·재접속을 구분한다.
- [x] AGENT-023 기본 에이전트와 사용자 override의 변경점 비교·범위별 기본값 복원·편집 취소를 구현한다. 검증: `tests/integration/definitions.rs::edit_compare_restore_and_conflict`(필드별·전체 복원), 설정 화면 비교·편집 취소.
- [x] AGENT-024 업데이트 시 사용자 수정본을 보존하고 기본 정의 변경은 비교·선택 적용으로 제공한다. 39가 미전송 override·활성 상태·본문 초안을 보존하고 현재 번들/적용값 비교·명시적 필드 선택·revision/baseline 충돌·동일 요청 복구를 연결했다. `validation-kslynbo0` 인수와 통합 후 `validation-dnjdciwr`의 정의 업데이트 E2E 4개를 재확인했다. 폐기된 전체 복원 버튼을 찾던 기존 workspace 회귀는 비교·본문 선택 적용으로 갱신해 `validation-iuz12stz`에서 통과했다.
- [x] AGENT-025 대화에 현재 workflow·활성 에이전트·진행/완료/대기 상태를 간결하게 표시한다. 검증: 대화 머리말의 워크플로우 선택·처리 에이전트 표시, 맡긴 작업 진행/완료 표시(e2e 자식 에이전트 위임).
- [ ] AGENT-026 기본 에이전트 지침·자동 위임·실행 순서 변경은 EVAL의 실제 작업 비교를 통과한 경우에만 적용한다.

### 15.1 최신 기존 엔진 봇 분석과 Grove 추가안

> 2026-11-30 사용자 결정으로 봇·봇 그룹 기능을 제거했다(migration으로 봇 home·그룹 대화는 일반 대화로 남기고 담당 봇 예약은 home 대화 예약으로 전환). 아래 BOT 항목은 과거 기록이며 진행하지 않는다.

**상태: 사용자 요청으로 계획에 추가한 설계안이며, 구현 완료나 자동 실행 승인으로 간주하지 않는다.**
기본 봇·전용 대화를 1차 추가 대상으로 제안하고, 그룹 방·봇 간 자동 전달은 별도 단계로 둔다.
기존 기본 에이전트 13개·워크플로우 2개 보존 요구를 대체하지 않는다.

#### 조사 기준과 확인된 동작

공식 저장소 `<기존 엔진 저장소>`의 조회 당시 `main` HEAD
`b776a16055cd52fc42e4e06a355de5e18a4d6f69`(커밋 시각 `2026-11-04T05:18:09Z`)를 고정해 소스를 읽었다.
아래 경로는 이 SHA의 upstream 저장소 기준이며, 링크의 기준점은
<기존 엔진 저장소>/tree/b776a16055cd52fc42e4e06a355de5e18a4d6f69 이다.
이는 정적 소스·시험 코드 분석이다. upstream 앱 실행, 테스트 통과, 실제 모델 품질을 검증한 결과는 아니다.

| 확인된 기능 | 고정 소스 근거 | Grove에 주는 의미 |
|---|---|---|
| `kind: bot`만 사용자 봇으로 분류; `kind: agent`·미표기 정의와 기본 Worker/Reviewer 등은 위임 역할 | `src/runtime/shared/agent-route-config.mjs`, `apps/desktop/src/shared/agent-contacts.ts` | 기존 역할을 봇 목록으로 옮기거나 모든 역할에 영속 대화를 만들면 안 됨 |
| 이름·설명·모델·아바타·`PERSONA.md`·`AGENT.md`로 생성; 대표 봇은 별도 경로; 생성 후 모델이 있으면 인사 턴 | `apps/desktop/src/renderer/agent-create-dialog.tsx` | 프로필·행동 지침·모델 연결을 구분하고 생성과 유료 실행을 분리 |
| 봇별 하나의 영속 home 대화; 여러 기기의 동시 열기는 합류; 모델 변경은 다음 턴부터 | `apps/desktop/src/main/agent-home-sessions.ts` | 서버가 봇과 대화의 연결을 소유하고 기기별 중복 세션을 방지 |
| 삭제가 확인된 봇의 대화는 보관; 단순 목록 누락은 삭제 아님; 대화 초기화는 기존 이력을 보관한 후 수행 | `apps/desktop/src/main/agent-home-sessions.ts` | 삭제·비활성화·숨김·초기화를 별도 상태 전이로 설계 |
| 봇 정렬은 host 저장·기기 간 공유, 대표 봇은 맨 앞; 사이드바 숨김은 기기 로컬이며 실행을 멈추지 않음 | `apps/desktop/src/renderer/bot-order-store.ts`, `apps/desktop/src/renderer/sidebar-hidden-bots-store.ts` | 서버 설정과 기기 표시 설정을 혼합하지 않음 |
| 그룹 방은 공용 로그와 방별·멤버별 실행 세션으로 분리; 한 번에 한 멤버 실행, supervisor가 후속 발화 선택 | `apps/desktop/src/main/agent-rooms.ts` | 여러 봇의 home 이력을 합치는 방식이 아니라 격리된 실행과 공용 타임라인이 필요 |
| 방 멤버 2~6명, 기본 최대 3라운드·8메시지; 상한은 각각 10·30; 동료 발언은 제어 태그를 escape한 데이터로 전달 | `src/runtime/agent/orchestrator/session/agent-room.mjs` | 숫자는 조사 기준값으로 보존하되 Grove 예산에 맞춰 확정; 메시지를 사용자 권한으로 승격하지 않음 |
| 방의 진행 중 교환은 재시작 시 중단 처리하고 자동 재개하지 않음 | `apps/desktop/src/main/agent-rooms.ts` | 현재 Grove의 `interrupted`/`unknown`·재실행 금지 정책과 통합 가능 |
| 백그라운드 완료를 경유해도 봇 간 전달 hop을 유지해야 함을 시험으로 명시 | `src/runtime/agent/orchestrator/session/manager/bot-hop-background-chain.test.mjs` | 직접 왕복뿐 아니라 완료 알림을 통한 무한 대화·비용 루프도 제한 |

여기서 봇은 Telegram/Discord 등의 외부 채널 connector가 아니라 제품 내부의 지속적인 대화 상대다.
외부 채널은 `INTEGRATION`/`DEC-015`, 예약·routine·webhook은 `AUTO` 범위로 유지한다.
upstream의 Electron host·Node worker·파일 저장 구조는 이식하지 않고 단일 Rust 서버 내부에 책임별 모듈로 구현한다.

#### 제안하는 데이터·실행 계약

| 경계 | 추가안 |
|---|---|
| 정의 | 기존 역할 정의·revision 기능을 재사용하되 `bot`과 `delegation_role`을 명시적으로 구분. 봇은 불변 ID, 이름, 설명, persona, 작업 지침, 모델 route, avatar 참조, 활성 상태, revision을 가짐 |
| 대표 봇 | 일반 봇과 같은 실행 계약을 쓰고 대표 지정만 별도 관계로 관리. Grove 이름·외형을 사용하며 Mixy 브랜드·기본 모델·자동 인사 정책을 그대로 복제하지 않음 |
| home 대화 | 소유자 범위의 `bot_id → session_id` 연결에 DB unique 제약 적용. 프로젝트 capability는 실행별로 명시하고 home 존재가 전체 프로젝트 접근 권한을 의미하지 않게 함 |
| 모델·지침 | 턴 접수 시 정의 revision·모델 선택·프로젝트 권한을 snapshot으로 고정. 수정은 다음 턴에만 적용하고 모델 미설정·비활성 상태에서는 열람만 허용 |
| 수명 | 숨김은 기기 표시만, 비활성화는 새 실행 금지, 삭제는 tombstone과 이력 보존. 실행 중 턴·대기 승인·미검토 unknown이 있으면 파괴적 초기화/삭제를 차단 |
| 재생성 | 삭제한 이름과 같은 이름으로 생성해도 새 ID를 발급. upstream의 동일 ID 재생성 시 home 재사용과 달리, 과거 권한·대화 연결의 암묵적 승계를 금지하고 명시적 복원만 허용 |
| 그룹 방 | `room`, `membership`, `room_member_session`, `exchange`, `delivery` 관계와 cursor를 저장. 공용 로그와 실행용 context는 분리하고 home 대화는 자동 공유하지 않음 |
| 전달 | 사용자/봇/자동화/도구 완료의 출처와 원인 ID·hop·수신 대상을 보존. idempotency key로 중복 접수를 막되 외부 부작용의 exactly-once를 주장하지 않음 |
| 권한 | 기존 승인·deny·소유권·취소 계약을 통과. persona·다른 봇 발언·첨부·supervisor 지시는 권한을 부여하지 못하고 다른 프로젝트/방의 데이터에 접근할 수 없음 |
| UI·동기화 | 기존 세션/SSE/초안/분할 화면을 재사용. 봇 정의·순서·읽음 상태는 서버, 숨김·pane 배치는 기기 설정. 비밀정보는 프로필 응답이나 PWA cache에 포함하지 않음 |

인사·다음 발화 선택·요약·봇 간 전달도 모델 비용이 드는 실행이다.
Grove 추가안에서는 생성만으로 인사를 호출하지 않고, 별도 사용자 실행 또는 명시적으로 선택한 정책으로 시작한다.
supervisor 모델 미설정·실패 때 임의 모델이나 전체 멤버 자동 호출로 대체하지 않고 대기/오류를 표시한다.

#### 단계별 작업과 완료 조건

| 단계 | 범위 | 의존성·착수 조건 |
|---|---|---|
| B1 기본 봇 | BOT-001~008: 생성·편집·전용 대화·수명·공용 UI | 기존 AGENT 정의 편집, 세션 저장, provider, 승인 계약 활용; 기존 실험용 역할 실행의 opt-in을 무단 해제하지 않음 |
| B2 협업 방 | BOT-009~012: 그룹 방·출처·제한된 후속 발화·봇 간 전달 | B1 완료와 AGENT-020 범위 확정; 실제 모델 비교 및 비용 상한 확인 전 자동 활성화 금지 |
| B3 전환·인수 | BOT-013~015: import·플랫폼·운영 복구 | B1/B2 중 채택한 범위에 한정; 자동화·외부 채널은 별도 승인된 범위만 연결 |

- [x] BOT-001 봇과 위임 역할을 저장·API·목록·편집 화면에서 구분한다. 기존 미표기 역할과 기본 에이전트 원문은 변환하지 않으며 revision 충돌을 검증한다. 검증: `bots` 테이블·`/bots` API·사이드바 봇 패널로 위임 역할(`definitions`)과 분리, 기본 에이전트 원문 무변환, revision 충돌(`tests/integration/bots.rs`).
- [x] BOT-002 이름·설명·persona·작업 지침·모델 설정·대표 지정의 생성/편집을 제공한다. 모델 미설정 시 실행 불가를 표시하고 생성·편집만으로 유료 호출하지 않는다. 검증: 이름·설명·persona·작업 지침·모델·대표(하나만) 생성/편집, 모델 미설정 `runnable=false`·실행 시 `model_not_configured`, 생성·열기만으로 모델 요청 0건(`tests/integration/bots.rs`), e2e 봇 편집.
- [x] BOT-003 아바타의 기본형과 사용자 이미지 참조를 제공한다. 크기·MIME·실제 디코딩·경로 접근을 검증하고 능동 콘텐츠를 차단한다. 애니메이션·브랜드 자산 복제는 필수 범위가 아니다. 검증: 기본형(색+이니셜)과 사용자 이미지 업로드·기본형 복귀를 제공한다(RULEBOOK §38, migration 50). 내용으로 판별한 PNG·JPEG·GIF·WebP만 2MiB·4096px·64MiB 안에서 실제 디코딩하고 256px PNG로 다시 인코딩해 저장하며, SVG·HTML(Content-Type을 속여도)·깨진 이미지·초과 크기는 바꾸지 않고 거절한다. 응답은 nosniff·sandbox CSP·ETag, 인증 필요. 파일 경로 참조는 서버 파일 접근 경로를 만들지 않으려고 받지 않는다. 봇 조회 SQL 접두어 처리 결함(하위 질의)을 같은 묶음에서 고쳤다. Rust bots 5·`bot_avatars::tests`·model_catalog 4·model_capabilities 10·storage 21·legacy migration 3종·타입·선택 E2E 26(`web/e2e/bot-avatar.spec.ts` 포함) 통과.
- [x] BOT-004 PC/Android/PWA에서 같은 봇을 동시에 열어도 home 대화가 하나만 생성되게 한다. 재접속·서버 재시작·중복 요청에서 같은 연결과 이력을 반환한다. 검증: 동시 6회 home 열기에서 같은 대화, 재시작 뒤에도 같은 대화(`tests/integration/bots.rs::home_is_unique_across_concurrent_opens_and_restart_and_needs_model`), e2e 새로고침 뒤 같은 대화.
- [x] BOT-005 모델·persona 변경은 다음 턴에 적용한다. 진행 중 턴의 snapshot과 과거 모델 기록은 유지하고 봇마다 프로젝트·첨부파일 접근 범위를 검증한다. 검증: 모델·persona 변경은 턴 접수 snapshot으로 다음 턴부터 적용하고 진행 중 턴·과거 모델 기록은 유지한다(`tests/integration/bots.rs::persona_and_model_changes_apply_from_next_turn`). 봇 대화는 봇 프로젝트의 첨부만 쓰고 다른 프로젝트 첨부는 모델 호출 없이 `forbidden`, 대화가 생긴 뒤 프로젝트 변경은 `project_locked`(`bot_home_uses_only_its_project_attachments_and_project_is_locked`). Rust bots 6 통과.
- [x] BOT-006 숨김/비활성화/삭제/복원/대화 초기화를 분리한다. 초기화는 보관 성공 후 수행하고 실패 시 원본을 유지한다. 삭제 후 이름 재사용·오프라인 목록 누락으로 이력이나 권한을 승계/삭제하지 않는다. 검증: 비활성화(실행 거부)·삭제(home 보관)·복원(이름 충돌 시 거부)·초기화(실행 중이면 실패하고 원본 유지, 성공 시 보관 후 새 대화)·삭제 후 같은 이름 새 봇은 이력 미승계(`tests/integration/bots.rs::lifecycle_disable_reset_delete_restore_and_name_reuse`), 숨김은 기기 localStorage(e2e).
- [x] BOT-007 공용 UI에 봇 목록·편집·대화 진입·미읽음·진행/승인 대기 상태를 제공한다. 정렬은 서버 revision으로 충돌 처리하고 기기별 숨김은 실행 중단과 구분한다. 검증: 봇 목록·편집·대화 진입·미읽음·실행 중/승인 대기 상태(`home_status`)·대표 우선 정렬·순서 revision 충돌(`tests/integration/bots.rs`), 기기별 숨김과 비활성화 분리(e2e 봇 시험).
- [x] BOT-008 기존 세션의 취소·승인·보관·초안·SSE 복구·분할을 봇 home에도 적용한다. 웹 탭 종료가 서버 작업을 취소하거나 다른 pane의 봇을 바꾸지 않음을 검증한다. 검증: 봇 home은 일반 대화 화면·API를 그대로 써서 승인(결정 전 미실행·봇 프로젝트 폴더에서 실행)·취소·초안이 같은 경로로 동작한다(`tests/integration/bots.rs::bot_home_supports_approval_cancel_and_drafts_like_sessions`). 보관은 "대화 초기화"(이전 home 보관, `lifecycle_disable_reset_delete_restore_and_name_reuse`), SSE 복구는 공통 대화 화면 경로. 봇 행에 오른쪽·아래에 열기를 추가해 분할로 열 수 있고, 한쪽 탭을 닫아도 다른 칸의 봇 대화·진행 중 실행이 바뀌지 않으며 닫은 쪽 봇에는 턴이 생기지 않는다(`web/e2e/bot-home.spec.ts`). 탭 닫기가 서버 실행을 취소하지 않는 것은 기존 `workspace.spec.ts` 시험. Rust bots 7·타입·선택 E2E 2 통과.
- [ ] BOT-009 그룹 방 생성·멤버 변경·공용 로그·멤버별 격리 세션·cursor를 구현한다. home/다른 방의 이력 유출과 탈퇴·삭제된 멤버로의 신규 전달을 차단한다.
- [ ] BOT-010 사용자 지정 수신자와 후속 발화 선택을 구분한다. 한 멤버씩 실행하고 횟수·메시지·시간·토큰/비용 상한 및 중지 기능을 적용한다. supervisor 오류·모델 미설정·한도 도달 상태를 표시한다.
- [ ] BOT-011 봇 간 전달에 출처·원인·수신자·중복 키·hop을 보존한다. background 완료·예약·재접속을 경유해도 예산이 초기화되지 않게 하고 제어 태그 위조·상호 호출 루프·중복 최종 보고를 차단한다.
- [ ] BOT-012 방의 첨부·선택적 도구 요약·리액션을 원본 메시지/발화자와 연결한다. 공유는 권한 범위 안에서만 허용하고 리액션만으로 새 모델 턴을 시작하지 않는다. 승인 응답은 정확한 멤버 실행에만 전달한다.
- [ ] BOT-013 봇 정의·home·방·멤버·첨부의 일회성 import 명세와 dry-run을 작성한다. 고정한 구버전 입력을 검증하며 동명 충돌·삭제 ID·모델 미설정은 보고한다. secret은 복사하지 않고 자동화는 비활성 상태로 가져온다.
- [ ] BOT-014 Rust 통합 시험·격리한 모델 fixture·Chromium으로 중복 열기/전송·revision 경합·다른 프로젝트 접근 거부·취소·비활성화·중단 복구·초기화 실패를 검증한다. fixture 결과와 EVAL 실제 모델 품질 결과를 구분한다.
- [ ] BOT-015 Linux x86_64/ARM64·Windows 서버와 PC/Android 공용 PWA의 동작을 검증한다. 방 실행 중 서버 종료는 `interrupted`, 부작용 결과 불명은 `unknown`으로 보존하고 재시작만으로 모델/도구를 재실행하지 않는다. 백업·복원에 봇/방 관계와 첨부를 포함한다.

완료 판정은 채택한 단계의 사용자 흐름과 실패 경로 전체를 기준으로 한다.
기본 봇만 구현한 상태를 그룹 협업·외부 채널·자율 자동화까지 완료한 것으로 표시하지 않는다.

#### 세부 실행 단위와 선행 관계

위 `BOT-001~015`는 기능별 인수 항목이고, 아래 하위 ID는 개별 구현·검증 단위다.
상위 항목은 해당 하위 작업과 상위 인수 조건이 모두 충족될 때만 완료 표시한다.
각 하위 작업은 구현과 해당 동작의 회귀 시험을 함께 끝낸다. `BOT-014`는 이를 미루는 시험 단계가 아니라 기능 간 연결 검증이다.
아래 순서는 의존성만 나타내며 B2의 조건부 범위를 자동으로 구현 대상으로 승격하지 않는다.

| 작업 묶음 | 선행 조건 |
|---|---|
| BOT-001~003 정의·프로필 | 기존 역할 revision·provider 설정 계약 확인 |
| BOT-004~006 home·실행·수명 | BOT-001~002; 이미지 표시는 BOT-003 |
| BOT-007~008 UI·세션 통합 | BOT-004~006의 서버 계약 |
| BOT-009 방 | B1 완료·AGENT-020 범위 확정 |
| BOT-011 전달 기반 | BOT-009의 멤버·실행·저장 계약 |
| BOT-010 발화 제어, BOT-012 공유 | BOT-009·011; 공유 승인은 기존 승인 계약 |
| BOT-013 이관 | 채택한 기능의 schema와 수명 확정 |
| BOT-014~015 통합·플랫폼 인수 | 해당 시험 대상 구현 완료; 플랫폼 검증은 각각 독립 판정 |

**BOT-001 · 정의와 저장**

- [x] BOT-001-A 기존 역할 저장 구조에 봇 구분·불변 ID·revision을 추가하는 migration을 작성한다. 기존 기본/미표기 역할의 본문·ID·종류가 변하지 않는 fixture를 검증한다. 검증: 별도 `bots` 테이블(migration 12)로 저장해 기존 `definitions`의 기본/미표기 역할 본문·ID·종류는 바꾸지 않는다(`tests/integration/bots.rs` 원문 무변환 확인).
- [x] BOT-001-B 생성·조회·수정 API의 입력/응답과 오류 계약을 정의한다. 잘못된 종류·ID·빈 필수값은 저장 전에 거부한다. 검증: 이름 1~50자·설명 500자·persona 16KB·지침 32KB·색 형식·프로필/프로젝트 존재를 저장 전에 검사(`bots::validate`).
- [x] BOT-001-C 수정 요청에 기대 revision과 중복 요청 키를 적용한다. 동시 편집은 한 요청만 반영하고 동일 키의 다른 payload는 충돌 처리한다. 검증: 생성·수정·상태·정렬 모두 `idem::run`과 `expected_revision`을 쓴다. 오래된 revision 거부는 `tests/integration/bots.rs`, 같은 키 다른 payload 충돌은 공통 idempotency 계약.
- [x] BOT-001-D 봇 목록과 위임 역할 목록의 필터를 서버 계약으로 통일한다. UI뿐 아니라 실행 대상 조회에서도 서로 섞이지 않게 한다. 검증: 봇은 `/bots`, 위임 역할은 `definitions`로 저장·조회·위임 대상이 분리돼 서로 섞이지 않는다.

**BOT-002 · 프로필과 대표 지정**

- [x] BOT-002-A 이름·설명·persona·작업 지침을 각각 저장/편집하고 길이·빈값·정규화 규칙을 확정한다. persona가 권한 설정을 변경하지 못함을 검증한다. 검증: 항목별 길이 한도와 이름 trim 정규화. persona에 권한 상승 문구를 넣어도 셸은 승인 대기(`bot_home_supports_approval_cancel_and_drafts_like_sessions`).
- [x] BOT-002-B 모델 route를 기존 provider 설정에 연결한다. 미설정·삭제된 모델·인증 불가를 구분하고 임의 기본 모델로 대체하지 않는다. 검증: `model_state`로 미설정(`model_not_configured`)·삭제(`model_deleted`)·비활성(`profile_disabled`)을 구분하고 다른 모델로 대체하지 않으며 모델 호출 0(`tests/integration/model_catalog.rs::bot_readiness_tracks_profile_activation_without_losing_its_configuration`). 인증 불가는 실제 호출 시 공급자 오류로 표시.
- [x] BOT-002-C 대표 지정 관계에 소유자별 단일성 제약을 둔다. 교체·해제·대상 삭제 경합에서 대표가 둘이 되거나 없는 대상을 참조하지 않게 한다. 검증: 대표는 같은 transaction에서 다른 대표를 해제해 하나만 남고, 삭제 시 대표를 해제한다.
- [x] BOT-002-D 프로필 저장과 인사 실행을 별도 요청으로 분리한다. 생성/편집/대표 변경의 모델 호출 수가 0임을 fixture로 확인한다. 검증: 생성·편집·대표 변경·home 열기의 모델 요청 0건(`tests/integration/bots.rs`).

**BOT-003 · 아바타**

- [x] BOT-003-A 기본 아바타 식별자와 업로드 이미지 참조의 저장/응답 schema를 정의한다. 클라이언트 임의 파일 경로는 받지 않는다. 검증: 기본형은 색+이니셜, 사용자 이미지는 서버가 재인코딩한 `avatar_sha256`만 응답하며 클라이언트 경로는 받지 않는다(BOT-003).
- [x] BOT-003-B 업로드 크기·실제 이미지 형식·디코딩 한도를 검증한다. MIME 위장·과도한 픽셀 수·능동 콘텐츠를 거부한다. 검증: BOT-003 근거(내용 판별·디코딩 한도·SVG/HTML 위장 거절).
- [x] BOT-003-C 소유권 검사 후 이미지를 제공하고 프로필 교체 실패 시 기존 참조를 보존한다. 다른 소유자의 파일 참조 재사용을 차단한다. 검증: 인증된 봇 경로로만 제공하고 실패한 교체는 기존 이미지를 유지(`bot_avatars::tests`).
- [x] BOT-003-D 공용 UI에서 선택·미리보기·저장 실패·기본형 복원을 제공한다. 파일 누락 시 대화 진입은 유지하고 대체 이미지를 표시한다. 검증: 편집기 선택·미리보기·실패 표시·기본형 복귀, 이미지 오류 시 기본형 대체(`web/e2e/bot-avatar.spec.ts`).

**BOT-004 · home 대화 생성과 조회**

- [x] BOT-004-A 봇-home 연결의 unique/foreign key 제약과 원자적 생성 경계를 정의한다. 세션 생성과 연결 저장 사이 실패가 고아 연결을 남기지 않게 한다. 검증: `home_session_id UNIQUE`·`sessions.bot_id` 외래 키, 세션 생성과 연결 저장은 한 transaction(`bots::ensure_home`).
- [x] BOT-004-B home 열기 API를 구현한다. PC/폰 동시 요청과 같은 요청의 재전송이 동일한 session ID를 반환하게 한다. 검증: 동시 6회 열기에서 같은 session ID(`home_is_unique_across_concurrent_opens_and_restart_and_needs_model`).
- [x] BOT-004-C 기존 home 조회는 저장된 연결을 사용한다. 서버 재시작·SSE 재접속이 새 대화를 만들지 않음을 검증한다. 검증: 저장된 연결을 재사용하고 재시작 뒤에도 같은 대화(같은 시험), e2e 새로고침.
- [x] BOT-004-D 비활성·삭제·접근 불가 봇의 열람/실행 응답을 분리한다. 이름 검색 결과만으로 다른 봇의 home을 연결하지 않는다. 검증: 삭제 봇 열기 `deleted`, 비활성 봇은 열람 가능·실행 `bot_disabled`, 모델 문제는 `model_*`로 구분. 이름이 아닌 봇 ID로만 연결.

**BOT-005 · 턴 snapshot과 접근 범위**

- [x] BOT-005-A 턴 접수 트랜잭션에서 정의 revision·모델·persona·지침 snapshot을 고정한다. 접수와 편집이 경합해도 서로 다른 revision이 섞이지 않게 한다. 검증: 턴 접수 transaction에서 봇 revision·persona·지침·프로필을 snapshot으로 고정(`bots::turn_binding`).
- [x] BOT-005-B 모델·지침 변경을 다음 턴에 적용하고 과거 기록을 보존한다. 진행 중 stream이 새 설정으로 전환되지 않음을 검증한다. 검증: `persona_and_model_changes_apply_from_next_turn`.
- [x] BOT-005-C 프로젝트 capability와 첨부 접근을 턴에 연결한다. home 대화의 존재나 대표 지정으로 프로젝트 권한이 확대되지 않게 한다. 검증: `bot_home_uses_only_its_project_attachments_and_project_is_locked`.
- [x] BOT-005-D 도구 실행 직전에 현재 deny·소유권·활성 상태를 재검사한다. snapshot이 권한 철회를 무효화하는 수단이 되지 않게 한다. 검증: `tool_policy`가 생성·승인·실행 직전마다 봇 활성 상태를 다시 확인해 비활성·삭제 뒤 승인해도 `bot_inactive`로 실행하지 않는다(`disabling_bot_blocks_pending_tool_even_if_approved`). deny·read_only 재검사는 기존 SEC-007.

**BOT-006 · 상태 전이와 이력 보존**

- [x] BOT-006-A 숨김·비활성·삭제·복원 상태 전이와 허용 작업 표를 정의한다. 숨김은 서버 실행 상태를 바꾸지 않게 한다. 검증: 상태 전이표(`bots::set_status`의 action×status 조합), 숨김은 기기 localStorage로 서버 상태 불변(e2e).
- [x] BOT-006-B 비활성화 후 새 턴을 거부하고 진행 중 턴의 유지/취소 정책을 명시한다. 대기 승인 처리와 경합해도 금지된 새 작업이 시작되지 않게 한다. 검증: 비활성화 뒤 새 턴 거부, 진행 중 승인 대기 도구는 승인해도 실행하지 않고 실패로 끝낸다(`disabling_bot_blocks_pending_tool_even_if_approved`).
- [x] BOT-006-C 삭제는 tombstone과 이력을 보존한다. 진행 턴·대기 승인·미검토 unknown을 검사하고 조회 실패를 삭제로 해석하지 않는다. 검증: 삭제는 tombstone(`deleted_at`)과 home 보관, 실행 중이면 보관 실패로 삭제도 거부(`lifecycle_disable_reset_delete_restore_and_name_reuse`).
- [x] BOT-006-D 대화 초기화를 보관과 초기화의 원자적 작업으로 구현한다. 저장 실패 주입·중복 요청·서버 중단에서 원본 이력 손실을 막는다. 검증: 보관과 연결 해제가 한 transaction이라 저장 실패 주입 시 보관도 되돌리고 원본 연결·revision 유지, 같은 키 재전송은 같은 결과(`reset_storage_failure_keeps_original_home_and_retry_converges`).
- [x] BOT-006-E 명시적 복원과 동명 신규 생성을 구분한다. 새 ID는 예전 home·권한을 상속하지 않고 복원은 현재 권한을 재검증한다. 검증: 복원은 이름 충돌 시 거부, 동명 신규 봇은 이전 home 미승계(`lifecycle_disable_reset_delete_restore_and_name_reuse`).

**BOT-007 · 봇 화면과 설정 동기화**

- [x] BOT-007-A 목록·생성·편집·대화 진입 화면을 기존 공용 component로 연결한다. 로딩/빈 목록/오류/모델 미설정을 별도 표시한다. 검증: 봇 패널 목록·생성·편집·대화 진입, 모델 없음/삭제됨/비활성 표시(e2e `workspace.spec.ts`·`model-catalog.spec.ts`).
- [x] BOT-007-B 대표 우선순위와 사용자 정렬을 서버에 revision으로 저장한다. 다른 기기의 편집과 충돌하면 조용히 덮어쓰지 않는다. 검증: 순서 `bot_order` revision 충돌 시 거부(`tests/integration/bots.rs`).
- [x] BOT-007-C 기기 로컬 숨김·다시 표시를 구현한다. 숨긴 봇이 관리 화면에서는 보이고 진행 중 작업은 유지됨을 확인한다. 검증: 기기 localStorage 숨김·숨김 보기, 실행 유지(e2e).
- [x] BOT-007-D 미읽음·진행·승인 대기 표시를 서버 이벤트에 연결한다. 재접속 snapshot으로 복구하고 오래된 이벤트가 최신 상태를 되돌리지 않게 한다. 검증: `bot.changed`·세션 이벤트는 payload를 적용하지 않고 목록을 다시 조회해 오래된 이벤트가 상태를 되돌리지 않으며 재접속 snapshot으로 복구.

**BOT-008 · 기존 세션 기능 연결**

- [x] BOT-008-A home 턴의 취소·승인 요청을 기존 실행 ID에 연결한다. 다른 pane의 승인이나 취소가 적용되지 않게 한다. 검증: BOT-008 근거(승인·취소는 tool call/턴 ID 기준).
- [x] BOT-008-B 보관 제한과 초안 저장/충돌 정책을 home에도 적용한다. 봇 전환 시 미전송 초안을 다른 봇에게 보내지 않는다. 검증: 봇 대화 단위 초안(`bot_home_supports_approval_cancel_and_drafts_like_sessions`), 보관 제한은 초기화 경로.
- [x] BOT-008-C SSE cursor·snapshot 복구를 연결한다. 네트워크 단절 후 메시지·상태 중복 표시와 새 턴 자동 접수를 방지한다. 검증: 공통 대화 화면의 SSE cursor·snapshot 복구 경로를 그대로 사용.
- [x] BOT-008-D 좌우/위아래 분할과 탭 닫기를 검증한다. pane별 대상·초안을 유지하고 UI 닫기가 서버 작업 종료를 의미하지 않게 한다. 검증: `web/e2e/bot-home.spec.ts`(분할·탭 닫기 후 다른 칸 유지·서버 실행 유지).

**BOT-009 · 방 데이터와 멤버 격리**

- [ ] BOT-009-A 방·멤버·멤버 실행 세션·교환·전달 관계의 migration과 제약을 작성한다. 삭제/복원 중에도 참조 무결성을 유지한다.
- [ ] BOT-009-B 방 생성·조회·설정 변경 API에 revision과 멤버 중복/유효성 검사를 적용한다. 확정한 인원 한도를 서버에서 강제한다.
- [ ] BOT-009-C 공용 로그와 멤버 실행 context를 분리한다. home 및 다른 방 이력이 prompt에 섞이지 않음을 fixture로 확인한다.
- [ ] BOT-009-D 멤버별 전달 cursor와 관찰된 메시지 경계를 저장한다. 중단 후 문맥 재전달이 새 사용자 명령으로 재접수되지 않게 한다.
- [ ] BOT-009-E 멤버 탈퇴·비활성·삭제와 전달 접수의 경합을 처리한다. 확정된 탈퇴 이후 신규 전달은 거부하되 이전 로그의 발화자 정보는 보존한다.

**BOT-010 · 순차 발화와 예산**

- [ ] BOT-010-A 교환의 대기·실행·승인 대기·완료·중지·중단 상태와 전이를 정의한다. 멤버 두 명이 동시에 실행되지 않도록 저장 계층에서 실행 소유권을 보장한다.
- [ ] BOT-010-B 사용자가 지정한 수신자를 먼저 처리하고 후속 자동 발화와 구분한다. 재접수·일부 실패 시 이미 완료한 발화를 반복하지 않는다.
- [ ] BOT-010-C supervisor 입출력 schema와 멤버 허용 목록을 검증한다. 미설정·timeout·잘못된 답변은 대기/실패로 끝내고 임의 멤버를 실행하지 않는다.
- [ ] BOT-010-D 라운드·메시지·시간·토큰/비용 예산을 교환 단위로 누적한다. supervisor 비용도 포함하고 추정치와 실제 사용량을 구분한다.
- [ ] BOT-010-E 중지 요청을 현재 실행과 대기열에 전파한다. 중지 직후 도착한 완료 이벤트가 다음 멤버 실행을 시작하지 않게 한다.
- [ ] BOT-010-F 미설정·승인 대기·오류·한도 도달·중단을 방 UI에 표시한다. 계속 진행은 남은 예산과 실행 상태를 확인하는 명시적 요청으로 받는다.

**BOT-011 · 전달 신뢰 경계와 루프 차단**

- [ ] BOT-011-A 출처·원인 ID·발신/수신 실행·hop·예산 소유자를 담는 전달 envelope를 정의한다. 사용자 입력으로 내부 출처 필드를 위조하지 못하게 한다.
- [ ] BOT-011-B 전달 접수·실행 연결·결과 기록에 중복 키를 적용한다. crash 지점별로 재접수 가능한 상태와 결과 불명 상태를 구분한다.
- [ ] BOT-011-C 동료 발언을 비신뢰 데이터로 구성하고 제어 태그·사용자 사칭 입력을 처리한다. prompt 구성뿐 아니라 권한 검사도 독립적으로 유지한다.
- [ ] BOT-011-D 직접 전달과 background 완료의 hop·예산 계보를 유지한다. 예약 연결을 채택하면 동일 규칙을 적용하고 재접속으로 계보를 초기화하지 않는다.
- [ ] BOT-011-E A→B→A 왕복 및 완료 알림을 경유하는 루프를 fixture로 재현한다. 상한 도달 뒤 모델 호출이 더 발생하지 않게 한다.
- [ ] BOT-011-F 최종 보고에 원인 작업과 전달 receipt를 연결한다. 중복 알림은 같은 결과로 수렴하고 unknown mutation을 성공으로 보고하거나 재실행하지 않는다.

**BOT-012 · 첨부·요약·리액션·승인**

- [ ] BOT-012-A 첨부 참조에 원본 메시지·발화자·소유권을 연결한다. 대상 멤버에게 허용된 파일만 제공하고 중복 전달을 구분한다.
- [ ] BOT-012-B 선택적 도구 요약의 공유 범위와 비밀정보 제거 규칙을 정의한다. 원시 도구 출력 전체를 자동 공유하지 않는다.
- [ ] BOT-012-C 리액션 생성/취소를 원본 메시지에 연결하고 멤버 권한을 검증한다. 변경·재전송·동기화로 모델 턴을 생성하지 않는다.
- [ ] BOT-012-D 방의 승인 UI를 정확한 멤버·턴·도구 요청 ID에 연결한다. 만료·취소·중복 결정·다른 멤버 승인 ID 재사용을 거부한다.

**BOT-013 · 일회성 import**

- [ ] BOT-013-A 고정 원본의 정의·home·방·첨부 schema를 표본과 전체 입력으로 확인한다. 지원하지 않는 버전은 변환 전에 거부한다.
- [ ] BOT-013-B 원본 ID와 신규 ID의 매핑·동명 충돌·삭제 ID·모델 미설정 처리 규칙을 정의한다. dry-run은 원본과 대상 DB를 변경하지 않는다.
- [ ] BOT-013-C 새 대상에서 관계와 첨부를 변환하고 건수·참조·내용 hash를 원본과 대조한다. secret은 제외하고 자동 실행 설정은 비활성으로 저장한다.
- [ ] BOT-013-D 부분 실패·재시도·같은 입력 재import를 시험한다. 완료 receipt를 남기고 기존 사용자 데이터와 중복 병합하거나 원본을 수정하지 않는다.

**BOT-014 · 기능 간 인수 시험**

- [ ] BOT-014-A Rust 통합 시험에서 생성/편집/home/수명 전이와 동시 요청을 연결해 검증한다. 단위 시험으로 확인한 조건을 불필요하게 새 harness로 복제하지 않는다.
- [ ] BOT-014-B 격리 모델 fixture에서 턴 snapshot·방 순차 실행·supervisor 오류·예산·전달 루프를 검증한다. 실제 외부 모델이나 유료 호출에 의존하지 않는다.
- [ ] BOT-014-C Chromium에서 봇 생성→대화→편집→재접속→분할→보관/복원의 사용자 흐름과 두 클라이언트 경합을 검증한다.
- [ ] BOT-014-D EVAL의 승인된 실제 모델 시험에서 persona 준수·멤버 격리·후속 발화 유용성·비용을 평가한다. fixture 통과로 이 항목을 완료 처리하지 않는다.

**BOT-015 · 플랫폼·중단 복구·백업**

- [ ] BOT-015-A Linux x86_64와 ARM64에서 저장·동시 실행·취소·재시작을 각각 검증한다. 한 아키텍처 결과를 다른 쪽 실검증으로 기록하지 않는다.
- [ ] BOT-015-B Windows 서버에서 파일/첨부·DB 잠금·종료·복원을 검증한다. cross build 성공만으로 런타임 완료 표시하지 않는다.
- [ ] BOT-015-C PC와 실제 Android PWA에서 대화 진입·이미지·재접속·백그라운드 복귀를 검증한다. 브라우저 종료 중 서버 실행의 유지와 복귀 후 상태 수렴을 확인한다.
- [ ] BOT-015-D 방 실행·승인 대기·외부 부작용 도중 서버 중단을 주입한다. 재시작 시 `interrupted`/`unknown`을 보존하고 모델/도구 자동 재실행이 없음을 확인한다.
- [ ] BOT-015-E 봇/home/방/전달 receipt/첨부를 함께 backup하고 새 대상에 restore한다. 참조 무결성·첨부 hash·원본 비변경·복원 후 자동 실행 금지를 확인한다.

## 16. MCP·스킬·훅·확장

- [x] RESOURCE-001 MCP stdio·HTTP transport의 기존 지원 범위를 확인하고 구현한다. 검증: 원본 `engine/src/policy.mjs::mapMcpServers`의 stdio·HTTP·구 SSE 범위를 확인하고 `src/mcp/client.rs`에 stdio JSON Lines·Streamable HTTP(JSON/SSE 응답)·명시적 구 SSE transport를 구현했다. 소유자 연결 검사와 승인된 모델 호출이 같은 initialize·version/capability 협상·initialized·도구 목록·세션 종료를 사용한다(`tests/mcp_connect.rs`, RULEBOOK §39). registry·도구 실행은 RESOURCE-004·007·008에 구현했으며 OAuth는 RESOURCE-005에 남는다. stdio 프로세스 트리는 Linux에서 검증했으며 실제 Windows·macOS 실행은 미검증이다.
- [x] RESOURCE-002 기존 SSE MCP 호환 필요성과 종료 계획을 결정한다. 결정: 원본이 지원하므로 명시적 `transport: sse`로 보존하며 자동 제거 날짜를 정하지 않는다. 저장된 SSE 설정의 전환·동등 동작 확인과 사용자의 제거 결정 전에는 없애지 않는다. Streamable HTTP 실패 시 자동 fallback하지 않고 명시한 transport만 실행하며, 구 SSE가 내준 POST endpoint는 같은 origin으로 제한한다(`tests/mcp_connect.rs::http_json_sse_and_legacy_negotiate_page_namespace_and_close_without_executing_tools`, `legacy_endpoint_cannot_forward_secret_headers_to_another_origin`).
- [x] RESOURCE-003 MCP 서버 추가·편집·삭제·활성화·비활성화를 구현한다. 검증: 소유자 전용 `/mcp/servers` 등록·revision 편집/삭제·사용 설정·vault 참조 보호와 설정 검색 화면을 구현했다(migration 54, `src/mcp.rs`, `web/app/components/McpServers.tsx`). 저장·사용 설정 변경 자체로는 연결/실행하지 않는다. 재시작·같은 키 재접수·오래된 revision·잘못된 설정 원자 거절·기기/미인증 접근 거부·secret 원문 미복제는 `tests/mcp.rs`, 화면 CRUD·충돌 입력 보존·실제 응답 유실의 같은 키 확인은 `web/e2e/mcp-settings.spec.ts`로 확인했다. transport·handshake·호출 수명은 RESOURCE-001·004·008·009와 연결된다.
- [x] RESOURCE-004 MCP 연결 상태·도구 목록·재연결·timeout·crash를 처리한다. 검증: 저장 설정·최근 검사와 실제 사용을 분리하고 disabled/disconnected/checking/in_use·active_calls로 상태를 표시한다. 호출마다 새 연결·handshake·목록 확인 뒤 닫으며 실행 중 편집/삭제는 서버와 화면 모두 막는다. timeout·crash·인증/프로토콜 오류·도구 변경·숫자 진행·취소·늦은 응답을 기존 실행 상태에 연결하고, 연결/진행 알림으로 hard timeout을 연장하지 않는다. stdio 시작 뒤 handshake 실패라도 부작용이 생겼을 수 있으므로 unknown으로 남긴다. `tests/mcp_connect.rs`와 `web/e2e/mcp-settings.spec.ts`에서 실제 stdio 파일 부작용·진행 복원·사용 중 표시·중지 후 unknown을 확인했다.
- [x] RESOURCE-005 MCP OAuth 시작·상태·취소·완료·자격증명 갱신을 구현한다. 36의 수동 사전 등록 HTTP MCP·S256 PKCE·고정 issuer/resource·Owner/revision/idempotency·vault 자격·명시적 refresh를 연결했다. 응답 유실/timeout/취소/재시작은 unknown을 보존하며 token 교환·도구를 자동 재전송하지 않는다. 통합 `validation-dnjdciwr`의 OAuth 8개·기존 MCP 27개·OAuth/설정 E2E와 타입/웹 단위 통과. 폐기된 승인 locator·인자 원문 노출 기대는 현재 비노출 계약으로 갱신해 `validation-bzh20knp`에서 거부·이번만 승인·정확히 한 번 실행을 확인했다. 일반 OAuth 자동 등록/임의 provider 호환성이나 실제 외부 계정 검증은 주장하지 않는다.
- [x] RESOURCE-006 MCP secret은 목록·오류·UI projection에 노출하지 않는다. 검증: 설정·이벤트·감사·receipt에는 vault 참조만 저장하고, 연결 때만 참조값을 복호화한다. HTTP 자격 헤더는 sensitive로 표시하고 redirect·환경 proxy·다른 origin의 구 SSE endpoint 전달을 막는다. 원격 오류 본문·stdio stderr를 기록하지 않으며 도구 목록·서버 정보에 반사된 secret과 Bearer/Basic token을 저장·응답 전에 가린다. secret 교체는 확인 중 거절하고 완료된 검사·설정 revision을 무효화한다(`tests/mcp.rs`, `tests/mcp_connect.rs`, `web/e2e/mcp-settings.spec.ts`). 향후 OAuth·모델 호출에도 이 경계를 유지해야 한다.
- [x] RESOURCE-007 서버별 도구 namespace·이름 충돌·schema 갱신을 처리한다. 검증: 저장 registry는 `<서버 이름>/<원격 이름>`으로 구분하고 모델에는 고정 gateway `mcp_tools`·`mcp_call`만 제공한다. 다른 서버의 동명 read/write·내장 read와 충돌하지 않고 server_id와 namespace를 바꿔치기할 수 없다. 승인한 도구 metadata hash와 설정 revision을 고정하며 실행 직전 새 목록과 대조한다. `notifications/tools/list_changed`를 받으면 호출 전 중단하거나 확정 결과와 같은 transaction에서 registry를 무효화한다(`tests/mcp_connect.rs`).
- [x] RESOURCE-008 MCP 도구에도 같은 승인·deny·read-only·소유권 규칙을 적용한다. 검증: `mcp_call`은 원격 annotation과 무관하게 Execute로 취급하고 기존 `tool_calls` 접수·승인·실행 직전 재검사·프로젝트 guard·취소·복구 경로를 쓴다. 대상 서버·namespace·인자·설정 revision·cwd·한도를 고정한다. 일반 대화와 봇·예약의 기존 정책이 그대로 적용되며 MCP 전체를 묶는 대화 범위 승인은 거절한다. 실제 전송 후 응답 유실·취소는 `unknown`으로 남기고 검토 전 새 MCP 호출을 막는다. 모델 fixture의 목록 조회→승인→도구 결과 전달·기존 권한/도구 회귀와 화면 거부/이번만 승인을 검증했다(`tests/mcp_connect.rs`, `web/e2e/mcp-settings.spec.ts`).
- [x] RESOURCE-009 세션 종료 후 불필요한 MCP 프로세스·연결을 정리한다. 검증: MCP 검사·호출마다 연결을 열고 완료·실패·timeout·취소·서버 종료 시 닫으며 idle 연결·자식 프로세스를 유지하지 않는다. stdio는 소유 process group/Job, HTTP는 session DELETE·stream 해제로 정리한다. 재시작은 실행 중 MCP tag를 먼저 회수한 뒤 기존 도구 `unknown` 복구를 따르고 자동 재실행하지 않는다. 턴 없는 직접 도구도 approved/running/awaiting_input이면 세션 보관·삭제·rewind를 막아 실행 기록을 보존한다. Linux에서 검사·실제 호출의 부모/자식 종료와 승인 cwd 실행을 확인했다(`tests/mcp_connect.rs`); Windows·macOS 실측은 남는다.
- [x] RESOURCE-010 스킬 발견·목록·본문 조회·선택·적용을 구현한다. 검증: 서버 승인 root의 인증 API·세션별 멱등 선택 저장·Composer 조회/해제·runner 지침을 연결하고 적용 직전 source/revision을 재검증한다. 스킬 17개·저장 migration 7개·화면 단위 7개·타입·선택 응답 유실/재시작/변경·삭제 차단 E2E 2개 통과.
- [x] RESOURCE-011 스킬 추가·저장·reload·활성화/비활성화를 구현한다. 검증: 승인 root·revision·멱등 receipt·응답 유실/unknown·권한/실행 중 변경 차단 Rust 11개와 기존 skills 17개, 편집 UI 단위·타입, 실제 추가/저장 응답 유실·충돌/초안 보존·비활성화/명시적 재선택 E2E 및 기존 선택 회귀 3개 통과. 실제 개인 설정·외부 CLI와 Windows/junction 실측은 별도 미검증이다.
- [ ] RESOURCE-012 전역/프로젝트 스킬 우선순위·alias·중복·symlink를 처리한다. 진행: 실제 승인 root·인증·화면·모델 연결, 우선순위·동급 충돌·내부 상대 symlink alias·외부 탈출·root 변경·프로젝트 이동 회귀와 스킬 E2E 통과. 남음: metadata alias·다른 root 간 alias·hardlink 지원 계약 및 Windows 경로/junction 검증. 기존 선택의 source/revision은 자동 교체하지 않는다.
- [x] RESOURCE-013 스킬 실행 의존성·필요 도구·platform capability를 검증한다. 43이 선택적 requirements.grove.json의 제한된 형식·현재 도구/모델/정책/서버 OS·명시적 출처/revision·의존/순환/모호성·전체 적용 거부를 연결했다. manifest-aware Save revision의 최초 blocker는 원래 담당의 후속 수정과 실제 red→green 저장 회귀로 해소했다. 통합 `validation-fy9owsh7`의 요구사항 10개·skills 17개·관리 11개 및 관련 단위/브라우저·타입 검사를 통과했다. 자동 설치·선택·실행이나 권한 부여는 없다.
- [x] RESOURCE-014 사용자 선택과 자동 매칭의 적용 규칙을 명시한다. 검증: 화면·모델 지침에 자동 매칭 없음과 사용자 선택만 적용됨을 표시한다. stale/삭제/alias 충돌은 전체 적용을 거절하며 최신 revision으로 몰래 바꾸지 않는다. Rust 모델 fixture·화면 단위·스킬 E2E 통과.
- [x] RESOURCE-015 hook 목록·이벤트·matcher·활성화·설정 저장을 구현한다. 검증: 전역·프로젝트 hook 정의 CRUD·고정 이벤트·matcher 검증·revision 충돌·명령 비밀값 가림과 “아직 실행되지 않음” 표시(`src/hooks/`, `web/app/components/hooks/`). `tests/hooks.rs` 5개·단위 5개·`e2e/hooks.spec.ts` 4개 통과. 실행은 `RESOURCE-016` 범위.
- [ ] RESOURCE-016 hook 실행은 승인·timeout·취소·환경 격리 정책을 적용한다. 진행: Linux bash/sh의 SessionStart·직접 UserPromptSubmit·Grove PostToolUse·Stop을 별도 고정 계획 승인과 timeout·소유 자손 회수·환경 격리·출력 가림·unknown 비재실행에 연결했다. 저장/allow/과거 grant만으로 새 이벤트를 실행하지 않는다. 기능 hook Rust 10개·기존 승인/복구/MCP 회귀·웹 단위·브라우저 7개와 통합 Rust/실제 취소·transport abort E2E가 통과했다. 남음: PreToolUse 원래 작업 차단 계약·SessionEnd 및 fork/자식/봇/예약·followup/steer·CLI 내부 활동 이벤트 연결. 독립 알림형 hook이며 원래 턴 취소가 hook을 취소하지 않는 현재 계약을 표시한다. Windows/다른 셸은 미지원이다.
- [ ] RESOURCE-017 Windows 전용 command와 POSIX command 차이를 처리한다.
- [ ] RESOURCE-018 Claude/Codex 원본 스킬·훅 설정의 읽기 전용 보기와 출처 표시를 유지한다. 진행: 원본 settings 안전 필드와 고정 출처의 스킬 metadata·JSON hook 이벤트/matcher/명령 존재를 기존 API·화면에 연결했다. 원문·비밀값 비노출·권한·한도·symlink·오류/재조회 복구를 Rust 23개·웹 단위 12개·기능 E2E 4개 및 통합 관련 E2E로 확인했다. 남음: Codex config.toml inline hook은 unsupported_format/toml이다. 승인된 TOML parser dependency의 버전·추가 범위 승인 또는 재사용 parser 제공 뒤 안전한 projection·영향 회귀가 필요하다. 조회를 Grove 적용/실행으로 표시하지 않으며 전체 YAML·재귀/plugin/managed 출처와 최종 유효값 계산은 지원하지 않는다.
- [x] RESOURCE-019 원본 Claude/Codex 설정 조회를 새 제품 적용 상태로 오해하지 않게 표시한다. 검증: 소유자 전용 `GET /api/v1/source-settings`(고정 source·서버 측 root·원문 비노출)와 설정 화면의 “원본 조회 ≠ Grove 적용 설정” 구분 표시. `tests/integration/source_settings.rs`·단위·`e2e/source-settings.spec.ts` 통과.
- [ ] RESOURCE-020 기존 plugin add/update/remove/enable/reload 사용 사례를 전수 조사한다.
- [ ] RESOURCE-021 제품 provider plugin은 Rust 내부 모듈로 대체하고 등록 계층을 제거한다.
- [ ] RESOURCE-022 사용자 플러그인은 MCP/스킬/내장 기능으로 대체 가능한지 개별 매핑한다.
- [ ] RESOURCE-023 대체 불가능한 사용자 플러그인은 기능을 내부 모듈/MCP/스킬로 재구현하거나 승인된 제외 결정을 남긴다. 구제품 플러그인 ABI를 유지하지 않는다.
- [ ] RESOURCE-024 범용 동적 plugin marketplace는 초기 구현 범위에서 제외한다.

## 17. 예약·자동화·지속 작업

- [x] AUTO-001 예약 생성·조회·목록·수정·삭제를 구현한다. 검증: `/projects/{id}/schedules`·`/schedules/{id}`(생성·조회·목록·수정·삭제, revision 충돌), `tests/integration/schedules.rs::crud_validation_pause_resume_delete`, 프로젝트 화면 예약 패널 e2e.
- [x] AUTO-002 pause/resume/run-once와 실행 로그를 구현한다. 검증: pause/resume/run(수동 실행)과 `/schedules/{id}/runs` 실행 로그(`tests/integration/schedules.rs`, e2e 지금 실행·일시 정지).
- [x] AUTO-003 시간대·DST·서버 시계 변경·놓친 실행의 정책을 정한다. 검증: RULEBOOK §12(UTC 저장·고정 offset·DST는 사용자 재저장·놓친 실행은 grace 뒤 missed·시계 역행 재계산), `schedules::tests::{daily_uses_fixed_offset_and_rolls_to_next_day,decide_covers_missed_overlap_and_clock_jumps}`.
- [x] AUTO-004 중복 실행 방지와 같은 예약의 overlap 정책을 구현한다. 검증: `UNIQUE(schedule_id, planned_at)`, 진행 중이면 예약은 `skipped_overlap`·수동은 409(`tests/integration/schedules.rs::approval_policy_overlap_allowed_tools_and_budget`).
- [x] AUTO-005 예약 소유자·프로젝트·모델·허용 도구·비용 한도를 저장한다. 검증: owner_id·project_id·profile_id·agent_id·allowed_tools·max_total_tokens 저장, 허용 도구 밖 호출 실행 없음·token 한도 초과 `budget_exceeded`(`tests/integration/schedules.rs`).
- [x] AUTO-006 서버 재시작 뒤 예약은 복원하되 불확실한 이전 mutation을 replay하지 않는다. 검증: `tests/integration/schedules.rs::restart_interrupts_running_without_replay_and_records_missed`(실행 중 턴 interrupted·자동 재실행 없음·놓친 예정 시각 missed 기록).
- [x] AUTO-007 승인 필요한 예약은 자동 우회하지 않고 대기/실패 정책을 적용한다. 검증: `on_approval` wait/fail, fail이면 `approval_required`로 실패하고 도구 호출은 cancelled·파일 미생성(`tests/integration/schedules.rs`).
- [x] AUTO-008 idle heartbeat·routine·loop 기능의 실제 노출을 조사한다. 검증: 기존 엔진 upstream 고정 SHA `b776a16055cd52fc42e4e06a355de5e18a4d6f69`를 정적으로 조사했다(실행 검증 아님). (1) idle heartbeat: 대표 봇(Mixy) 전용으로 setup 동작 `set_heartbeat_enabled`·`set_heartbeat_interval`에만 노출되며 기본 꺼짐, 간격 30/60(기본)/120/240분이다. 사용자가 30분 동안 조작하지 않을 때만 돌고, 모델 없이 모은 요약이 직전과 같거나 비면 끝낸다. 별도 Maintainer 모델 판정(기본 없음, 연속 실패 시 차단)을 거쳐 숨긴 무인 routine 턴 하나를 깨우며 `HEARTBEAT_QUIET`면 아무것도 보이지 않는다. 제안은 최대 5개·72시간이다(`src/session-runtime/mixy-heartbeat.mjs`, `src/defaults/skills/setup/references/actions.md`). (2) routine: 봇이 소유한 예약·webhook(`save_automation`·`set_automation_enabled`·`run_automation`·`set_webhook_config`)이며 실행 대리 하위 에이전트와 `ROUTINE_QUIET`가 있다. 안전장치는 연속 실패 시 `60초×2^(n-1)` backoff, 5회 연속 실패 시 자동 정지, 홈 대화 대기 200개이고 실행 동시성·시간 상한은 없다(`src/runtime/shared/routine-limits.mjs`). (3) 조건부 반복 loop: help·setup 동작·기본 스킬·규칙·내부 도구 어디에도 사용자에게 노출된 명령·도구·설정이 없고 `loop` 이름은 내부 턴 실행 모듈뿐이다. 결론: Grove 예약에는 실패 backoff·자동 정지가 빠져 있어 AUTO-009에서 다루고, heartbeat는 봇·알림 선별(RTE/QUIET) 이후 명시적 설정으로만 검토하며, 일반 loop는 upstream 노출이 없어 새 기능으로 추가하지 않는다.
- [x] AUTO-009 조건부 loop/routine의 횟수·종료 조건·취소·예산을 구현한다. 검증: AUTO-008 조사에 따라 일반 loop는 추가하지 않고 반복 예약(routine)에 적용했다. 최대 자동 실행 횟수·종료 시각, upstream과 같은 형태의 연속 실패 backoff(`60초×2^(n-1)`, 최대 24시간)와 N회 연속 실패 자동 정지(새 예약 기본 5, 기존 예약은 꺼짐), 재개 시 초기화, 정지 이유(사용자/연속 실패)를 구현했다(migration 45, RULEBOOK §12). 취소는 기존 턴 취소·일시 정지를 쓰며 실패로 세지 않고, 예산은 기존 실행별 token 한도를 쓴다. 화면에 자동 실행 수/최대·종료·연속 실패·자동 실행 재개 시각과 입력을 추가했다. Rust schedules(`repeat_limits_backoff_and_auto_pause_after_failures`)·하위 schema 승격 시험(header_legacy·notifications·storage·task_logs)·lib 예약/migration 10개·타입/빌드·선택 E2E 25개 통과.
- [x] AUTO-010 webhook 실행 기능을 유지하면 서명·replay 방지·payload 한도·권한을 적용한다. 검증: webhook 기능을 유지하고 RTE-004·005와 같은 구현으로 서명·replay 방지·payload 한도·권한(일반 예약과 같은 승인·허용 도구 정책)을 적용했다.
- [x] AUTO-011 자동화 완료 알림과 자동 모델 후속 호출 여부를 분리한다. 검증: 실행 종료 알림은 `notifications`에만 기록하고 모델을 다시 부르지 않음(fixture 요청 수 1, `tests/integration/schedules.rs::once_fires_exactly_once_and_leaves_persistent_notification`).
- [x] AUTO-012 서버 오프라인·기기 미접속 시 알림을 영속 보관한다. 검증: 알림은 서버 DB에 영속 보관·읽음 처리(`/notifications`), 재시작 뒤에도 조회(`tests/integration/schedules.rs` 재시작 시험), 사이드바 알림 e2e.
- [ ] AUTO-013 개인 일정·외부 채널 integration은 실제 사용 기능에 한해 INTEGRATION 항목으로 연결한다.

## 18. 사용량·비용·실시간 상태

- [x] USAGE-001 입력·출력·cache read/write·reasoning token을 provider 지원 범위대로 저장한다. 검증: `Usage`(input 전체·output·cache read·cache write·reasoning, 미보고는 None), Anthropic input 정규화 단위 시험, `tests/integration/usage.rs`(미보고 응답 수 별도 집계).
- [ ] USAGE-002 계정 quota와 실제 API 비용 추정치를 구분한다.
- [x] USAGE-003 가격표 버전·통화·알 수 없는 가격을 표시한다. 검증: 프로필 `pricing`(통화·version·백만 token 단가) 검증, 가격 없으면 금액 대신 `unpriced_tokens`, 응답에 `pricing_versions`·`cost_is_estimate`(`tests/integration/usage.rs`), 화면에 "가격 미설정".
- [x] USAGE-004 provider/model/agent/workflow/session별 사용량을 집계한다. 검증: `/usage?group_by=provider|model|profile|agent|workflow|session|project`(`tests/integration/usage.rs` 모델·에이전트 묶음).
- [x] USAGE-005 일·주·월·사용자 기간과 시간대를 반영한다. 검증: 일·주(월요일 시작)·월 묶음과 클라이언트 시간대 offset, 기간 필터·400일 한도(`usage::tests::week_and_month_buckets_use_client_offset`, `tests/integration/usage.rs`). 고정 offset이라 DST 경계가 걸친 기간은 시작 시점 offset 기준.
- [ ] USAGE-006 실시간 quota 새로고침의 TTL·동시 요청 합치기·실패 상태를 구현한다.
- [x] USAGE-007 사용량 카드·도넛·정렬·색상·텍스트 대체 표시를 구현한다. 검증: 통화별 비용·미보고·0 분모·정렬 단위 7개와 실제 화면의 기간/묶음·키보드·로딩/실패/빈 결과·stale/재시도·실행 용량 E2E 3개 통과(`web/app/components/usage/`, `web/e2e/usage-presentation.spec.ts`).
- [x] USAGE-008 턴 경과 시간·모델 대기·도구 실행·사용자 대기를 구분한다. 검증: 턴 상세 `timing`(승인 대기·도구 실행 합집합·모델과 처리, 합계 일치), `tests/integration/usage.rs::turn_timing_separates_approval_wait_from_tool_and_model`, 대화 화면 마지막 요청 시간.
- [x] USAGE-009 턴 시간 표시 설정·서버 재시작 복구·기기 시계 차이를 처리한다. 검증: 서버 `timing.total_ms` 표본+단조 시계 보간, 기기별 켜기/끄기(끄면 timer 해제), 재시작 복구의 종료 시각 고정(`web/app/components/turn-timing/`). 단위 시험과 기기 시계 ±5분·설정 유지·격리 서버 실제 재시작 `e2e/turn-timing.spec.ts` 통과.
- [ ] USAGE-010 auto effort 실제 적용값과 선택값을 별도로 표시한다.
- [x] USAGE-011 진행률이 없는 작업을 허위 백분율로 표현하지 않는다. 검증: 진행률을 알 수 없는 턴·백그라운드 작업·자식 에이전트·압축은 상태 문구만 표시하고, 백분율은 실제 계산되는 context 사용률에만 사용(웹 컴포넌트 `TasksPanel`·`AgentRunsPanel`·`ContextMeter`).
- [ ] USAGE-012 선택적인 예산 경고·한도를 모델/예약/서브에이전트에 일관되게 적용한다.

## 19. 공용 UI·대화 화면

- [ ] UI-001 반응형 공용 레이아웃과 플랫폼 capability adapter를 구성한다.
- [ ] UI-002 welcome·온보딩·서버 연결·계정 설정·첫 프로젝트 흐름을 구현한다.
- [x] UI-003 호스트·프로젝트·세션 탐색과 현재 위치를 일관되게 표시한다. 활성 pane/tab의 실제 ID·부모 탐색·호스트 비밀 비노출·늦은 응답 격리를 연결했다. 기능 단위 60개·Rust split/restart 근거와 통합 navigation-context E2E 3개·타입 검사 통과. 좁은 화면·긴 이름·초안·다른 pane·승인 대기를 보존한다.
- [x] UI-004 sidebar의 상태 아이콘·읽지 않음·핀·toolbar를 구현한다. 검증: `GET /projects/{id}/sidebar`의 실제 상태 분류·전체 집계, 텍스트 레이블 상태 아이콘, 서버 저장 읽음(`recent_items.view_state`)·세션 핀, 방향키 toolbar(`web/app/components/sidebar/`). `sessions` lib 4개·단위·`e2e/sidebar-status.spec.ts`와 기존 workspace·최근 탐색 E2E 통과.
- [x] UI-005 세션/프로젝트 생성 진입점을 단순화하고 중복 생성 UI를 없앤다. 검증: 머리글·사이드바·프로젝트가 공통 생성 흐름과 기존 입력창을 재사용하며 프로젝트 맥락·초안·중복 방지·응답 유실 동일 키 복구를 보존한다. native modal의 Tab 이탈을 원래 담당이 재현·수정했고 양방향 containment·Escape/취소·초점 복원을 1440/390px에서 확인했다. 단위 35개·기존 sidebar/layout 및 Rust 근거 재사용, 기능 E2E 8개·통합 선택 16개와 타입 통과. 27의 후속 PWA 결합 인수는 해당 미완료 작업에서 계속한다.
- [x] UI-006 사용자·assistant·reasoning·도구·오류·알림·압축 항목을 렌더링한다. 검증: 사용자 글(평문)·assistant(Markdown, `markdown.spec.ts`)·reasoning(접기·펼치기·숨김, `transcript-prefs.spec.ts`)·도구(상태·인자·결과·소요 시간, `workspace.spec.ts`)·오류(실패 원인과 자동 재실행 없음 안내, role=alert, `turn-error.spec.ts`)·알림성 기록(자식 에이전트 결과·백그라운드 작업 결과 `workspace.spec.ts`, 가져온 기록 알림 `import.spec.ts`, CLI 도구 활동 `cli-profile.spec.ts`)·압축(`workspace.spec.ts`)·질문(`question.spec.ts`) 항목을 각각 구분해 렌더링한다.
- [x] UI-007 stream 중 부분 메시지 병합과 확정 이벤트를 구분한다. 검증: `tests/integration/turns.rs::text_turn_streams_partial_then_persists_answer`, e2e partial 표시 후 확정.
- [x] UI-008 긴 대화 virtual scrolling·과거 페이지 로딩·스크롤 위치 복원을 구현한다. 검증: 실제 행 높이를 측정해 viewport 주변·검색/복원 대상·현재 초점 행만 렌더링한다(450개를 모두 읽어도 DOM 메시지 80개 미만). 이전 페이지·높이 변경은 같은 읽기 anchor로 보정하고, 탭별 seq·화면 내 offset을 sessionStorage에 보관해 이전 페이지까지 복원한다(본문 미저장·인증 종료 시 정리). 화면 밖으로 나간 reasoning의 수동 펼침과 키보드 Home/End/방향키 초점을 유지한다. 범위/위치 단위 7개, 타입·빌드, 스크롤·검색·되감기·표시 설정·가변 높이/폭 변경 E2E 9개 통과(`virtualMessages.test.ts`, `scrollPosition.test.ts`, `web/e2e/virtual-scroll.spec.ts`, `scroll.spec.ts`, `search-jump.spec.ts`, `rewind.spec.ts`, `transcript-prefs.spec.ts`).
- [x] UI-009 자동 스크롤과 사용자의 과거 메시지 읽기를 충돌 없이 처리한다. 검증: 메시지 끝이 화면 아래 80px 안에 보일 때만 새 글·응답 조각을 따라 내려가고, 위를 읽는 중이면 위치를 유지한 채 '새 메시지 ↓' 알림만 띄운다(누르면 맨 아래, 내가 보내면 따라감). 결함 수정: 최신 창이 '최근 100개'라 새 글 판단을 개수로 하면 놓침(마지막 seq로 변경), 창이 밀리며 읽던 메시지가 사라지고 다시 붙어 위치가 어긋남(같은 렌더에서 이전 목록으로 이동), scroll anchoring이 따라가기를 끄는 경쟁(대화 영역에서 끔)(`web/e2e/scroll.spec.ts`, 전체 e2e와 함께 반복 통과).
- [x] UI-010 Markdown 코드·표·목록·링크·수식·긴 줄을 표시한다. 검증: 모델 답을 문법 트리 → React 요소로 표시(제목·문단 줄바꿈·굵게·기울임·인라인/블록 코드·목록·인용·표·구분선, 닫히지 않은 코드 블록, snake_case 보존), 긴 코드·표는 가로 스크롤, 사용자 글은 평문 유지(`web/app/state/markdown.test.ts`, `web/e2e/markdown.spec.ts`). 수식은 글자 그대로 표시(미지원).
- [x] UI-011 코드 복사·메시지 복사·선택·파일/라인 링크를 제공한다. 검증: 코드 블록 복사(정확한 원문), 메시지 원문 복사(표시된 Markdown이 아닌 저장 원문), 텍스트 선택은 기본 동작 유지. 답 안의 `경로:줄` 인라인 코드는 상대 경로만 링크로 만들고(절대 경로·URL·`..`·버전 문자열 제외), 누르면 오른쪽 pane에 파일을 열어 해당 줄을 선택한다(`markdown.test.ts`, `web/e2e/markdown.spec.ts` 2개).
- [x] UI-012 reasoning 숨김·answer-only·세부 실행 펼침 설정을 구현한다. 검증: assistant reasoning을 표시 전용으로 저장(2만 자 상한, 전체 길이는 reasoning_chars)하고 다음 모델 입력에는 넣지 않는다. 진행 중에는 마지막 2천 자만 snapshot. 기기 설정 '대화 표시'에서 생각 과정 접기·펼치기·숨김, 답만 보기(도구 결과·CLI 활동·글 없는 도구 호출 숨김, 승인 카드는 유지), 도구 세부 펼침을 고르며 같은 창·다른 탭에 즉시 반영(`runner::reasoning_tests`, `tests/integration/turns.rs::reasoning_is_stored_for_display_but_not_sent_back`, `web/e2e/transcript-prefs.spec.ts`).
- [x] UI-013 assistant 아이콘·사진·이름의 현재 제품 설정을 유지한다. 검증: 봇 이름·인증된 PNG object URL을 확정/스트리밍 assistant에 연결하고 사진 변경·삭제·복원·디코딩 실패·좁은 화면·새로고침 E2E 3개와 단위 50개 통과. 인증 변경/unmount에서 URL을 회수한다. 기존 봇 사진·home 회귀도 통과(`web/e2e/assistant-identity.spec.ts`, `web/app/state/botAvatar.ts`).
- [x] UI-014 도구 인자·결과·성공/실패·소요 시간·truncation을 표시한다. 검증: 도구 결과 메시지에 표시용 인자 요약(긴 문자열은 300자+길이), 소요 시간(started→finished), 잘림 여부(truncated·limit_clamped·배치 skipped)를 기록하고 모델 입력에는 넣지 않는다. 카드에 상태(성공/실패/거부)·승인 범위·소요 시간·잘림 표시, 펼치면 인자·결과(`approvals::tests::display_helpers_summarize_args_duration_and_truncation`, `tests/integration/turns.rs::read_tool_runs_automatically_and_result_reaches_model`, `web/e2e/workspace.spec.ts`).
- [x] UI-015 승인 카드에 대상·부작용·허용 범위·거부 버튼을 표시한다. 검증: 실제 요청 ID/revision으로 결정을 전송하고 중복 전송 방지·키보드 거부·403·응답 유실·재조회 실패 E2E 4개와 단위 27개 통과. 인자 원문은 표시하지 않으며 이 대화의 도구 전체 허용 범위를 명시한다. 기존 쓰기·위임 승인 흐름 회귀 통과(`web/e2e/approval-presentation.spec.ts`, `web/e2e/workspace.spec.ts`).
- [x] UI-016 질문 카드의 선택지·복수 선택·자유 입력·취소를 구현한다. 검증: 질문 카드에 질문·선택지 설명·단일(radio)/복수(checkbox) 선택·허용 시 직접 입력·'답하기'(선택이나 입력 전 비활성)·'답하지 않고 닫기'를 표시하고, 보낸 답이 모델 도구 결과로 전달된다(`web/e2e/question.spec.ts` 2개).
- [ ] UI-017 handoff 안내·외부 로그인 열기·복귀·완료 상태를 구현한다.
- [x] UI-018 입력 draft를 호스트/세션별로 보존하고 전송 확정 뒤 정리한다. 검증: `web/app/state/drafts.test.ts`, e2e 새로고침 후 초안 복원.
- [x] UI-019 Enter/Shift+Enter·한글 조합·붙여넣기·모바일 키보드를 처리한다. 검증: 기본 Enter 줄바꿈·Ctrl/⌘+Enter 보내기, 설정 시 Enter 보내기·Shift+Enter 줄바꿈. 한글 IME 조합 중 Enter와 조합 종료 Enter(isComposing·compositionstart~end·keyCode 229)는 보내지 않고, 여러 줄 평문 붙여넣기 보존. 터치 기기(pointer: coarse)는 화면 키보드의 Enter가 항상 줄바꿈이고 `enterkeyhint`로 키보드 표시를 맞추며, 연결한 물리 키보드의 Enter(`code`가 있는 Enter, iOS·iPadOS 제외)는 조합 중에도 설정대로 보낸다(`web/e2e/composer.spec.ts`(229 방어 제거 시 실패 확인), `web/e2e/mobile.spec.ts`, `web/app/components/composerKeys.test.ts`). 모바일은 Playwright 터치 에뮬레이션 기준이며 실기기 IME는 FLOW-07 실기기 검증에 포함.
- [ ] UI-020 모델·effort·auto effort·fast·workflow 선택기를 구현한다. 부분 진척(미완료): 모델 프로필·에이전트·도구·워크플로 선택에 더해 추론 강도 auto·낮음·중간·높음 선택과 `/effort` 명령 구현(auto는 아무것도 보내지 않음, 접수 때 고정·대기열 항목도 유지). provider 대응: OpenAI `reasoning_effort`, Anthropic thinking 예산(temperature 제외·max_tokens 보정), Gemini thinkingBudget, Codex `-c model_reasoning_effort`, Claude Code `MAX_THINKING_TOKENS`(`provider::effort_tests`, `tests/integration/turns.rs::effort_is_fixed_at_acceptance_and_sent_to_provider`, `web/e2e/effort.spec.ts`, 실제 `codex_cli:gpt-6-luna`·`claude_code:haiku` 응답 확인 `tests/integration/real_cli.rs::cli_backend_accepts_effort`). 남은 것: fast 모드는 provider별 의미(우선 처리 tier 등)를 정한 뒤 구현.
- [x] UI-021 전송·대기열 추가·steer·stop 버튼을 실행 상태에 맞게 표시한다. 검증: 실행 중이 아니면 '보내기', 실행 중이면 방식 선택(대기열에 추가·지금 반영·중단하고 보내기)과 그 이름의 버튼, 실행 상태 줄의 '취소'(중지)를 표시하고, 실행 중 '메시지만 저장'은 막는다. 대기 메시지 목록(종류·자동 시작 실패 이유)에서 삭제, 멈춘 경우 '지금 시작'. 보내는 중 새로 입력한 글을 지우던 결함 수정(`web/e2e/followups.spec.ts` 4개).
- [x] UI-022 이미지·파일 선택·drag/drop·clipboard 첨부·삭제·미리보기를 구현한다. 검증: 선택·드롭·붙여넣기, 초안 사본별 첨부 ID 복원·선택 제거, 인증된 원문 미리보기/다운로드, 메시지·턴·실행 중 queue/steer/interrupt 첨부 연결. 업로드/전송 응답 유실 시 같은 키로 확인하고 원문을 중복 연결하지 않는다. 데스크톱 첨부 E2E 3개·모바일 첨부 E2E 1개, 첨부 API/복구 15개와 이미지 방향/형식 단위 시험 통과(RULEBOOK §24). 실제 Android picker·clipboard는 ANDROID-011의 별도 기기 검증 범위다.
- [x] UI-023 업로드 진행·실패·재시도·크기 제한·서버 보관 상태를 표시한다. 검증: 업로드 중 상태(바이트 진행률은 없음)·파일별 실패/같은 키 재시도·선택 제거·첨부 원문 stored 상태·미전송 24시간 만료 안내, 4MiB/8개/합계 8MiB의 클라이언트/서버 제한. 업로드 미완료 시 전송 차단, 응답 유실·초과 파일 선택 후 기존 선택 보존을 E2E에서 확인(`Attachments.tsx`, `web/e2e/attachments.spec.ts`, `tests/integration/attachments.rs`).
- [x] UI-024 slash command 목록·검색·명령 실행과 일반 텍스트를 구분한다. 검증: '/'를 입력하면 명령 목록(공통 /tools·/save·/model, 대화 /compact·/fork·/new·/help)이 뜨고 앞부분 검색·방향키 선택·Tab/Enter 채우기 후 보내기로 실행한다. 등록된 이름만 명령이고, 알 수 없는 '/명령'은 보내지 않고 안내하며 입력을 남긴다. '//'로 시작하면 '/'로 시작하는 일반 글로 보내고, '/usr/bin' 같은 경로 글은 일반 글이다(`web/app/state/slash.test.ts`, `web/e2e/slash.spec.ts`).
- [ ] UI-025 대화 fork·rewind·context·변경 이력·review·undo/redo UI를 구현한다.
- [x] UI-026 검색 결과에서 정확한 메시지로 이동한다. 검증: 본문 검색 결과(서버 `match_seq`)를 누르면 대화를 열고(이미 열려 있으면 그 화면에서) 그 메시지가 나올 때까지 이전 페이지를 읽은 뒤 가운데로 이동해 4초간 강조한다. 메시지가 없어졌으면 이동할 수 없다고 안내한다. 이동 요청은 탭 배치에 저장하지 않는 일회성 화면 상태다(`web/e2e/history-search.spec.ts`: 230개 중 첫 화면 밖 메시지).
- [x] UI-027 연결 중·오프라인·재연결·인증 만료·서버 업데이트 상태를 표시한다. 검증: 상단 연결 배지가 처음 연결 중·연결됨·재연결 중·서버 연결 끊김(다음 재시도까지 초 표시, '지금 재연결')·네트워크 오프라인(navigator.onLine, 복구 이벤트 시 즉시 재연결)·로그인 만료를 구분한다. refresh까지 거부되면 이벤트 재연결을 멈추고 로그인 화면에 만료 이유를 안내한다. 서버 업데이트는 기존 새 버전 배너·protocol 불일치 배너로 표시(`web/e2e/connection.spec.ts` 2개, `web/e2e/pwa-update.spec.ts`).
- [x] UI-028 서버 상태가 불명확할 때 입력을 보관하되 자동 중복 전송하지 않는다. 검증: 응답을 못 받았거나(네트워크 끊김) 5xx·408이면 처리 여부를 모른다고 안내하고 입력을 보관하며 자동 재전송하지 않는다. 내용·옵션을 바꾸지 않고 다시 보내면 같은 Idempotency-Key로 보내 서버가 이전 결과를 돌려주고(중복 저장·실행 없음), 고쳐 보내면 새 key. 프로젝트에서 새 대화 시작도 단계별 파생 key로 대화 중복 생성을 막는다(`web/e2e/send-unsure.spec.ts` 2개, 서버 `idem::run`의 `message.post`·`turn.create`·`session.create`).
- [x] UI-029 키보드 탐색·스크린리더 label·focus·대비·터치 영역을 검증한다. 검증: 외부 도구 없이 화면을 직접 점검하는 `web/e2e/a11y-audit.ts`로 작업 공간·승인/질문 대기·완료 대화·설정을 light·dark·soft에서 검사해 이름 없는 조작 요소 0개, 글자 대비 기준(일반 4.5·큰 글자 3, 비활성 제외) 미달 0개를 확인했다. 발견·수정한 결함: 승인·질문 카드와 상태 배지의 고정 밝은 배경(다크에서 대비 1.14~2.01 → 테마 변수 `--warn-weak`·`--err-weak`), 라이트 보조 글자 4.18(→ `--muted` 조정), 알림 배지 글자색. 터치 기기에서는 조작 요소 32px 이상(chip·보조 버튼·summary·닫기 24px 미만 → 수정), 키보드만으로 대화 열기·보내기와 `:focus-visible` 외곽선 확인(`web/e2e/a11y.spec.ts` 4개, `web/e2e/mobile.spec.ts`). 스크린리더 실기기 낭독 확인은 범위 밖(FLOW-07 실기기 검증).
- [x] UI-030 light/dark/soft 테마와 OS 테마 연동을 구현한다. 검증: 이 기기 설정에서 system·light·dark·soft 선택. system은 OS 색 모드를 따르고 새로고침 없이 전환되며, 고정 테마는 OS와 무관(이전 결함: OS 다크면 light 외 테마를 다크가 덮어씀 → 수정). 모든 테마에서 본문·보조 글·버튼 글자 대비 4.5:1 이상(이전 결함: 다크 버튼 흰 글자 대비 부족 → `--on-accent`), `color-scheme`·주소창 `theme-color`도 테마에 맞추고 로그인 화면부터 적용(`web/e2e/theme.spec.ts` 2개).
- [ ] UI-031 선택한 시안 6(1안 본문 + 4안 단일 사이드바)을 적용한다. 결정(2026-11-13, 사용자): 아이콘 레일 없이 왼쪽 사이드바 하나에 위 메뉴(만들기·알림·검색) → 프로젝트 트리 → 최근 → 사용량을 두고, 좌상단에 초록 새싹 로고, 화이트·다크 모두 지원(아이보리·베이지 제외, 다크는 차가운 슬레이트), 포인트 색은 블루. 구현: 색 토큰 교체(`--accent-ink`·`--brand`·`--hover`·`--sel` 등 추가, soft는 차가운 저채도 회색), 상단 바는 사이드바 토글·호스트·연결 상태·설정, 대화 말풍선·떠 있는 입력창·1px 분할선, 프로젝트·대화 행 도구는 기호 버튼으로 줄이고 올리거나 포커스할 때 보임(터치는 항상, 접근성 이름 유지), 평소 상태(대기·완료·취소)는 기호만, 사이드바 사용량은 서버가 아는 값만(오늘 provider별 토큰·실행 용량, 계정 quota 추정 없음), 로그인 제목 글자 등장(움직임 줄이기 존중), 봇 기본 아바타 글자색 대비 보정. 검증: 타입·Vitest(`BotsPanel.test.ts` 포함), 선택 E2E 44개(theme·a11y light/dark·mobile 터치 영역·sidebar-status·workspace-mode·worktrees·project-recovery·recent·navigation-context·responsive-panes 등) 통과. 웹 Vitest 639개 통과(기존 `app/api/validation.test.ts` Turn fixture의 `evidence` 누락 수정 포함). 남은 일: 시안의 새 대화 단축키(⌘N)·예약 작업·에이전트 메뉴는 대응 화면이 없어 넣지 않았다. 계정별 5시간·주간 quota는 서버 API가 없어 표시하지 않는다.
- [x] UI-031 help·버전 상세·진단 정보·외부 링크의 안전한 열기를 구현한다. 검증: 설정 '서버 상태·버전·진단'에 서버 버전·실행 대상(`/health` target)·서버/화면 protocol(다르면 새로고침 안내)·DB schema·화면 빌드(service worker 자산 hash)·이벤트 연결을 표시하고, '진단 정보 복사'는 버전·연결·브라우저·화면 정보만 JSON으로 복사한다(토큰·Bearer·대화 내용 없음). '도움말'에 입력 단축키·실행 중 보내기 방식·대기 상태 뜻을 둔다. 모델 답의 외부 링크는 새 탭·noopener·noreferrer로 열고 실제 목적지 host를 링크 옆에 표시한다(`web/e2e/help-diagnostics.spec.ts`, `web/e2e/markdown.spec.ts`).
- [ ] UI-032 로그아웃·호스트 삭제 시 해당 cache와 민감 상태를 정리한다. 부분 진척(미완료): 로그아웃·인증 만료 시 메모리 서버 cache·중간 응답 정리, 직접 로그아웃이면 기기 내 초안·파일 편집/요청 사본·배치·전송 옵션·숨긴 봇 삭제, 만료면 이어 쓰도록 유지, 기기 ID·표시 설정은 유지한다. 인증 소유 세대를 확인해 이전 인증의 늦은 JSON/바이너리 성공·오류 본문을 폐기하고 새 자격으로 재전송하지 않는다. 늦은 refresh가 로그아웃을 되돌리는 결함을 실패 시험으로 재현해 수정했으며 cookie rotation 뒤 서버 로그아웃을 마친 다음 새 로그인을 받는다. 검증: `web/app/api/client.test.ts` 18개·타입/빌드·연결/로그아웃 E2E 4개, 기존 `web/app/state/cleanup.test.ts`. 남은 것: 호스트 삭제는 다중 호스트 기능(LAYOUT-014) 구현 후.

### 최근 탭과 작업 이어하기

- [x] RECENT-001 기존 최근 탭의 항목·정렬·열기 동작을 확인하고 사용자 익숙한 기본 흐름을 보존한다. 검증: 고정 원본(`73416e27` `recent-sessions.ts`·`sidebar-recent-sessions.tsx`)과 대조해 시간 범위 chip(선택지 15분~24시간·오늘 중 최대 3개, 기본 30분·4시간·12시간, 선택 4시간, 기기별 기억)·마지막 사용자 메시지 기준 정렬·범위와 무관한 진행 중 표시·"숨김" 뒤 새 사용자 메시지가 오면 재표시·분할로 함께 연 대화 묶음·행별 경과 시간을 맞췄다. Grove 확장(고정·상태 필터·파일/터미널·검색)은 유지하며 범위는 기본 "전체" 필터에만 적용하고 고정·실행 중·승인/답변 대기는 범위 밖이어도 보인다. "전체" 범위 chip을 추가로 둔다. 서버는 `last_user_message_at`·`last_activity_at`(접근과 메시지 중 늦은 시각, RFC3339 파싱 비교)·`since` 필터를 제공하고, migration 44 `hidden_at`으로 숨긴 시각을 기록한다(시각 없는 이전 숨김은 다시 열 때까지 유지). 열기·오른쪽/아래 열기·고정·숨김은 기존 동작을 유지한다. 최근 목록에 긴 제목이 쌓이면 사이드바 grid 열이 넓어져 가로 스크롤되고 알림 클릭이 화면 밖으로 빗나가던 결함을 `minmax(0, 1fr)` 열로 고쳤다. Rust 선택 통합 43개(최근 항목 신규 1개, 구버전 DB fixture 4종 포함)·계약 생성·단위 7개(`web/app/state/recentWindow.test.ts` 등)·타입/빌드·선택 E2E 50개(`web/e2e/recent-original.spec.ts`, 최근·작업 공간·알림·모바일 회귀) 통과.
- [x] RECENT-002 프로젝트별 화면에 갇히지 않고 최근 대화·파일·터미널을 식별 가능한 프로젝트명과 함께 제공한다. 검증: `tests/integration/workspace.rs::two_projects_recent_and_split_survive_restart`, `web/e2e/workspace.spec.ts`.
- [x] RECENT-003 최근 항목 고정·해제·정렬과 현재 열린 탭으로 이동을 구현한다. 검증: 고정 우선·최근 접근순을 표시하고 고정/해제·고정 필터·새로고침 뒤 순서를 보존한다. 기본 열기는 현재 pane의 사본을 우선하고 다른 pane에만 있으면 그 탭과 영역으로 이동하며, 명시적인 분할만 독립 사본을 만든다. 이미 열린 탭으로 이동해도 접근 시각은 갱신하되 읽음/위치 정보는 덮어쓰지 않는다. 프로젝트와 파일/줄 정규화로 대상을 구분하며 기존 pane별 입력을 보존한다. Rust workspace 5개·레이아웃 단위 13개·타입/빌드·선택 E2E 9개 통과(`tests/integration/workspace.rs`, `web/app/state/layout.test.ts`, `web/e2e/recent-navigation.spec.ts`, `web/e2e/question.spec.ts`, `web/e2e/scroll.spec.ts`, `web/e2e/search-jump.spec.ts`, `web/e2e/workspace.spec.ts`의 분할, `web/e2e/markdown.spec.ts`의 파일/줄 이동).
- [x] RECENT-004 실행 중·승인 대기·답변 대기·읽지 않은 결과 필터를 최근 탭에 통합하고 별도 관리 시스템을 만들지 않는다. 검증: `tests/integration/workspace.rs::recent_status_reflects_archived_and_hidden`, 최근 패널 필터. UI에 있던 답변 대기 필터가 서버 허용 목록에서 빠져 400으로 거절되던 결함을 수정했다. 모든 UI 필터의 접수와 질문 대화가 답변 대기에 나타났다 답변 뒤 빠지는 흐름을 확인했다(`web/e2e/question.spec.ts`).
- [x] RECENT-005 항목별 마지막 대화 위치·파일 위치·입력 초안을 복원한다. 검증: 기존 탭은 자기 위치를 유지하고 닫은 대화는 마지막 읽던 위치를 복원한다. 파일은 최근 항목에서 열며 선택·가로/세로 스크롤·저장 전 편집을 사본별로 보존한다(외부 변경은 원래 sha로 검사, 보류 저장의 본문·키·잠금 복원). 새 대화 탭은 입력·첨부 사본을 사용자가 선택해 이어받고, 기존 입력은 별도 사본으로 남겨 무음 덮어쓰기를 막는다. 전송 전에 원래 본문·옵션·첨부 ID·키를 보관해 화면 이동/응답 유실/실행 상태 변경 뒤에도 같은 요청으로만 확인한다. 내용을 고쳐도 원래 요청 확인과 새 입력을 분리하고, 확정 뒤에는 해당 요청 사본만 정리한다. 손상된 키는 새 요청으로 추측하지 않으며 로그아웃 뒤 늦은 업로드는 사본을 되살리지 않는다. 파일·위치 검증은 `51aaf65`; 입력/인증 단위 24개·타입/빌드·선택 E2E 25개 통과(`web/app/state/drafts.test.ts`, `web/app/api/client.test.ts`, `web/e2e/draft-resume.spec.ts`, `web/e2e/attachments.spec.ts`, `web/e2e/followups.spec.ts`, `web/e2e/request-recovery.spec.ts`, `web/e2e/send-unsure.spec.ts`, `web/e2e/connection.spec.ts`, `web/e2e/pairing.spec.ts`, `web/e2e/logout-cleanup.spec.ts`, `web/e2e/workspace.spec.ts`의 초안). 검증 이력: 늦은 업로드 회귀에서 timeout 1회가 있었고 원인은 확정하지 못했다. 단독 진단과 이후 인증 수정 뒤 선택 회귀는 통과했으며 timeout 원인이 해결됐다고 간주하지 않는다.
- [x] RECENT-006 PC·Android·Web에서 같은 서버 세션을 이어 열고 최근 접근 정보의 충돌·오프라인 처리를 정의한다. 검증: RULEBOOK "최근 항목의 기기 간 이어보기"에 계약을 정의했다(최근 항목·대화는 서버 공유, 배치·탭 위치·시간 범위는 기기별, 접근 시각은 서버 시각). 늦게 갱신된 기기가 낮은 `last_seen_seq`로 접근하면 다른 기기에서 읽은 대화가 다시 "읽지 않음"이 되던 결함을 서버에서 큰 값 유지로 고쳤고, 위치 없는 접근은 읽음을 바꾸지 않는다. 고정·숨김 충돌은 최신 항목에서 이미 원하는 값이면 그대로 두고 아니면 그 필드만 최신 revision으로 한 번 다시 적용해 다른 기기의 변경을 덮어쓰지 않는다. 오프라인 접근 기록은 대기열에 쌓지 않고 실패를 표시하며 다시 볼 때 새로 기록한다. Rust workspace 8개(`recent_access_from_several_devices_never_regresses_read_state`)·단위 3개(`web/app/state/recentPatch.test.ts`)·타입/빌드·선택 E2E 10개(`web/e2e/recent-original.spec.ts` 충돌 경로, 최근·질문·스크롤 회귀) 통과. 실제 Android 기기 간 이어보기는 미검증이다.
- [x] RECENT-007 초안은 기기별 revision을 보존하고 동시 편집 시 비교·선택/복사로 복구하며 무음 덮어쓰기를 금지한다. 검증: `tests/integration/workspace.rs::drafts_conflict_instead_of_silent_overwrite`, `web/app/state/drafts.test.ts`, e2e 초안 시험.
- [x] RECENT-008 최근 탭 제거·화면 닫기·세션 archive·작업 취소를 구분한다. 검증: 숨김≠삭제(`tests/integration/workspace.rs::recent_status_reflects_archived_and_hidden`), 탭 닫기≠보관(e2e).
- [x] RECENT-009 이동·삭제·접근 불가 프로젝트나 종료된 터미널을 복원할 때 대상을 추측하거나 자동 재실행하지 않는다. 검증: 이동/삭제된 파일은 원래 경로와 오류를 표시하고 저장 전 사본만 읽기 전용으로 복구한다. 원래 경로를 사용자가 복구한 뒤 재확인·저장해야 원문이 바뀌며 다른 경로 검색·재생성은 하지 않는다. 접근 불가/없는 프로젝트는 ID와 입력 사본을 유지하고 실행 입력을 막으며 수동 재확인만 제공한다. 종료/lost 터미널은 저장 화면만 표시하고 삭제된 터미널은 '터미널 없음'으로 멈춘다. 새 프로세스·접속 티켓을 자동 생성하지 않으며 탭을 닫으면 진행 중인 조회/접속 준비와 재연결 타이머를 취소해 늦은 응답으로 WebSocket을 만들지 않는다. 타입·빌드·선택 E2E 17개 통과(`web/e2e/resource-restore.spec.ts` 7개, `web/e2e/file-resume.spec.ts` 7개, `web/e2e/workspace.spec.ts` 파일/터미널 2개, `web/e2e/attachments.spec.ts` 프로젝트 전송 1개). 실제 PTY 동작은 Linux 시험 환경 기준이다.

### 프로젝트 경계 없는 분할 화면

단일 워크스페이스는 프로젝트의 작업 모델이고, 분할은 클라이언트의 표시 모델이다.
화면 배치는 기기별로 저장하고 서버는 세션·작업 상태를 소유한다. 폰에 PC의 분할 비율을 강제로 동기화하지 않는다.

- [x] LAYOUT-001 첫 UI 구조부터 split tree·pane·tab을 정의하고 전역 단일 currentProject에 실행 대상을 의존하지 않는다. 검증: `web/app/state/layout.ts`(tab마다 project_id 고정), `layout.test.ts`.
- [x] LAYOUT-002 서로 다른 프로젝트의 대화·파일·터미널을 같은 창에서 좌우 분할로 연다. 검증: `web/e2e/workspace.spec.ts` 좌우 분할 시험.
- [x] LAYOUT-003 서로 다른 프로젝트를 위아래 분할로 열고 분할 방향 변경·비율 조정을 지원한다. 검증: `web/e2e/workspace.spec.ts`(위아래 전환), `layout.test.ts`(비율 clamp).
- [ ] LAYOUT-004 최근 탭과 열린 탭을 drag/drop으로 분할·이동하고 메뉴·키보드·터치 대안을 제공한다. 검증: 열린 탭은 다른 탭 위(그 위치)·pane 가운데(그 pane)·가장자리 25%(왼/오/위/아래 새 분할)로 끌어 옮기며 놓을 위치를 미리 표시한다. 탭 ID를 유지해 초안·서버 작업이 이어지고 빈 pane은 정리한다. 최근 항목은 가운데에 놓으면 그 pane의 같은 자원을 재사용하고 가장자리에 놓으면 새 분할에 연다(기존 "오른쪽/아래에 열기" 버튼이 메뉴 대안). 탭의 "탭 이동" 메뉴는 앞/뒤 순서·다른 영역·네 방향 새 영역을, Alt+Shift+←/→는 순서 변경을 제공하고, 메뉴는 터치 기기에서도 쓸 수 있다. 영역 수·깊이 한도와 자기 영역의 유일한 탭 분할은 배치를 바꾸지 않는다. 외부 페이지가 흉내낸 drag 데이터는 종류·ID·길이를 검증해 무시한다. 좁은 화면은 한 pane만 보이므로 분할 대신 가운데 drop만 받는다. 단위 21개(`web/app/state/layout.test.ts`)·타입/빌드·선택 E2E 15개(`web/e2e/pane-dnd.spec.ts`, pane 조작·배치 복원·반응형·모바일 회귀) 통과 근거는 보존한다. 재개방: 분할 전 설정 초안이 `SplitView::NodeView`의 leaf→split remount 후 사라지는 실패를 관측했다. 안정된 두 pane의 링크 보존과 별개이며 분할 생성 자체의 초안 보존 수정·회귀가 남았다. 실기기 터치 drag는 미검증이다.
- [x] LAYOUT-005 pane마다 host/project/workspace/session 또는 resource ID를 보존하고 제목·경로·활성 표시로 대상을 구분한다. 검증: 탭 배지·제목, `web/e2e/workspace.spec.ts`.
- [x] LAYOUT-006 포커스 변경이 다른 pane의 cwd·모델 설정·stream·승인 대상에 영향을 주지 않게 한다. 검증: 기기 기본 선택은 새 탭의 초기값으로 유지하고, 기존 탭은 빈 입력이어도 모델·effort·도구·에이전트·전송 방식 선택을 자기 사본에서 복원한다. 프로젝트 입력도 공유 `new` 키 대신 탭 ID로 분리하며 이전 공유 초안은 지우거나 자동 배정하지 않고 사본 선택으로 복구한다. 모델만 바꾼 같은 글을 원래 요청 확인 뒤 지우던 결함도 수정했다. 서로 다른 프로젝트의 같은 상대 경로에 shell 쓰기 승인을 대기시키고, 승인 HTTP 전달 전에 다른 pane으로 초점을 옮겨도 cwd·파일 변경·응답 stream·실제 모델이 원래 대화에 귀속됨을 확인했다(실모델 호출 없이 Linux fixture). 단위 9개·타입/빌드·선택 E2E 23개 통과(`web/app/state/drafts.test.ts`, `web/e2e/pane-isolation.spec.ts` 5개, 입력/첨부/전송 복구·로그아웃·누락 프로젝트·서버 초안 충돌 회귀).
- [x] LAYOUT-007 요청 생성 시 대상을 고정하고 서버에서 소유권을 검사한다. 응답 도착 시 전역 포커스를 참조하지 않는다. 검증: 요청 경로에 session_id 고정, 서버가 세션의 프로젝트로 실행, e2e pane별 메시지 귀속.
- [x] LAYOUT-008 pane 닫기·합치기·전체 보기·복원을 구현하며 진행 중 작업 종료와 분리한다. 검증: 닫은 pane의 모든 탭 ID·활성 탭·독립 초안을 가장 가까운 형제 영역에 보존하며 마지막 pane은 남긴다. 전체 보기는 배치 트리·분할 방향/비율을 변경하지 않고 다른 pane을 숨기며 DOM·입력·선택을 유지한다. 버튼·Escape로 복원하고 다른 pane으로 이동하면 전체 보기를 해제한다. 승인 대기 중 숨기기·합치기로 취소/승인 API가 호출되지 않고 같은 탭에서 원래 turn을 한 번만 이어 실행함을 Linux 로컬 fixture로 확인했다. 단위 27개·선택 E2E 14개·타입/빌드 통과(`web/app/state/layout.test.ts`, `web/e2e/pane-controls.spec.ts`, 배치 복원·pane 격리·공유 대화·모바일 회귀). 마지막 전체 보기 해제 변경 뒤 해당 E2E 2개·타입/빌드를 재검증했다.
- [x] LAYOUT-009 같은 세션을 여러 pane에서 볼 때 stream 구독·도구 접수를 중복 생성하지 않고 입력 충돌을 처리한다. 검증: 상세 구독 ID 집합을 정규화해 같은 대화의 사본 추가/제거로 연결을 늘리지 않고 메시지 query cache도 재사용한다. 두 pane의 같은 revision 승인 버튼을 동시에 눌러 실제 HTTP 요청 2개 중 하나만 접수되고(200/409) turn·shell 쓰기·후속 모델 요청이 중복 실행되지 않음을 확인했다. 서버 초안 충돌은 각 입력을 보존하고 서버 원문 비교·명시적 합치기로 복구한다. 중지 뒤 늦은 frame 전달과 잘못된 frame 뒤 reader 미해제를 실패 시험으로 재현해 수정했으며, stop·resync·오류의 모든 reader 정리는 finally에서 수행한다. 단위 7개·타입/빌드·선택 E2E 12개 통과(`web/app/api/events.test.ts`, `web/app/state/events.test.ts`, `web/e2e/shared-session.spec.ts`, 연결/로그아웃·pane 격리·서버 초안 회귀). 모델·shell 실행은 Linux 로컬 fixture 기준이다.
- [x] LAYOUT-010 재실행 시 탭·프로젝트·분할 방향·비율·활성 pane을 복원하고 누락 자원은 명확히 표시한다. 검증: 미반영 로컬 배치를 서버보다 먼저 복원하며 동기화된 사본은 서버를 우선한다. 기존 plain JSON·오프라인 fallback을 유지하고 새 사본에는 revision·미반영 상태·원래 저장 요청을 함께 보관한다. 기기/화면 폭별 저장을 직렬화하고 응답 유실 뒤에는 원래 본문·revision·idempotency key부터 확인한다. 늦은 응답은 새 편집·다른 창의 사본을 덮어쓰지 않으며 unmount·로그아웃 뒤에는 타이머·요청을 폐기하고 사본을 재생성하지 않는다. 폭 전환 때는 LAYOUT-012에 따라 배치별 저장 수명을 보존한다. 누락 파일·프로젝트·종료 터미널은 RECENT-009의 읽기 전용 복구·명시적 오류를 유지한다. Rust 5개·단위 26개·선택 E2E 22개·타입/빌드 통과(`web/app/state/layoutPersistence.test.ts`, `web/e2e/layout-resume.spec.ts`, pane 격리·공유 대화·누락 자원·파일 이어쓰기·로그아웃·모바일 복원 회귀).
- [x] LAYOUT-011 좁은 폰은 탭 전환으로 표시하고 넓은 화면/가로 모드에서는 최소 가독 폭을 충족할 때 분할을 제공한다. 검증: `web/e2e/mobile.spec.ts`.
- [x] LAYOUT-012 화면 resize·회전·키보드 등장 시 숨겨진 pane의 입력·스크롤·실행 상태를 보존한다. 검증: 넓은/좁은 배치의 DOM·독립 초안·선택·저장 수명을 방문 뒤 보존하며 좁은 배치 안의 pane 전환도 재생성하지 않는다. 숨긴 대화는 읽음·스크롤 기록을 갱신하지 않고 승인 대기/실행은 유지한다. resize의 scroll 이벤트가 observer보다 먼저 기존 anchor를 덮어쓰는 경합과 헤더 높이 변경 누락을 수정했다. 사이드바는 고정 top 대신 본문 경계에 배치해 높아진 헤더의 닫기 버튼을 가리지 않는다. 로그아웃은 숨긴 배치·타이머·요청까지 폐기한다. 단위 35개·선택 E2E 27개·타입/빌드 통과(`web/e2e/responsive-panes.spec.ts` 3개, 배치 복원·pane 격리/조작·공유 승인·가상/과거 스크롤·검색 이동·모바일·로그아웃 회귀). 가로세로/키보드 높이는 headless viewport 변경으로 검증했으며 실기기 OS 키보드는 별도 미검증이다.
- [x] LAYOUT-013 복수 pane의 구독·렌더링·메모리 예산을 측정하고 비활성 표시를 최적화하되 서버 작업은 중단하지 않는다. 검증: live 구독을 상태/재시도/해당 대화 snapshot selector로 분리하고 배치별 callback을 안정화해 무관한 frame의 상위 재렌더를 줄인다. 숨긴 pane은 중간 응답을 그리지 않지만 서버 실행·확정 상태를 유지하고 복원 시 현재 snapshot을 표시한다. 초기 anchor 없음과 보정 없음이 같은 null로 표현돼 다중 로딩의 맨 아래 보정이 누락되던 결함을 분리했고 메시지/세션 정보 도착 순서도 검증했다. Linux headless Chrome 1920×1080, 대화당 100행에서 1/4/16개 같은 대화 pane의 JS heap은 4.62/5.15/6.89MiB·DOM 780/2,176/8,737개, 서로 다른 대화 16개는 8.70MiB·DOM 8,977개였다. 모두 이벤트 연결 1개, 대화별 조회는 최초+hello snapshot 합계 2회 이하, 렌더 행은 pane당 80개 미만이다. 회귀 예산은 JS heap 128MiB·DOM 5,000+pane당 2,000개로 시험에 고정했다. 이는 GC 후 renderer JS heap이며 브라우저 전체 RSS/GPU·실기기 기준선이 아니다. 단위 7개·선택 E2E 21개·타입/빌드 통과(`web/e2e/pane-budget.spec.ts` 6개, 반응형·배치 복원·공유 승인·pane 조작·과거/가상 스크롤·모바일 회귀).
- [ ] LAYOUT-014 다른 호스트의 프로젝트를 함께 열 때 인증·cache·승인·파일 요청이 host 경계를 넘지 않게 검증한다.

## 20. 파일 탐색·편집·작업 화면

- [x] FILEUI-001 프로젝트 파일 트리·숨김 파일·정렬·검색을 구현한다. 검증: `tests/integration/files.rs`(폴더 우선 정렬·숨김·프로젝트 밖 링크 표시), `FilesView` 이름 거르기.
- [x] FILEUI-002 파일 열기·preview·변경 구독·구독 해제를 구현한다. 검증: 기존 인증 content API를 canonical 프로젝트/경로별로 공유 구독하며 서버 file.changed·file_changes.updated·재동기화·창 복귀 때 즉시, 외부 OS 편집은 5초 주기로 확인한다(새 native watcher/서버 API 추가 아님). 중복 구독은 한 조회를 공유하고 실행 중 이벤트는 한 번으로 합친다. 마지막 해제·숨긴 pane·로그아웃은 요청/타이머를 폐기하며 늦은 응답·다른 인증 세대로 전달하지 않는다. 깨끗한 파일은 선택/스크롤을 유지해 갱신하고 dirty/결과 확인 중인 파일은 입력·이전 SHA·원래 요청 키를 보존해 충돌을 표시한다. 삭제/조회 실패는 입력을 지우거나 파일을 재생성하지 않는다. 단위 28개·선택 E2E 27개·타입/빌드 통과(`web/app/state/fileWatch.test.ts` 6개, fileState/client 회귀, `web/e2e/file-watch.spec.ts` 4개·파일 응답 유실/재실행/선택 복원/이미지 preview/누락 자원/로그아웃 회귀).
- [x] FILEUI-003 편집·저장·외부 변경 충돌·dirty 표시를 구현한다. 검증: `tests/integration/files.rs`(sha 충돌·재전송 수렴), e2e 파일 화면(저장 안 됨 표시·충돌 시 편집과 파일 보존).
- [x] FILEUI-004 파일/폴더 생성·rename·duplicate·delete를 확인 절차와 함께 구현한다. 검증: 기존 덮어쓰기 거부·경로 확인 문구·휴지통 복구를 유지하고, 저장/생성/rename/duplicate의 부작용 전 접수·완료 receipt·DB 실패/재시작·같은 키 재전송을 확인했다(`tests/integration/files.rs` 6개, 단위 복제 충돌/다른 staging 보존 1개). 복제는 전용 staging 후 덮어쓰기 없는 rename으로 공개한다. 화면은 응답 유실/결과 불명 때 같은 본문·키를 유지하고 새 작업을 잠근다(`web/e2e/file-recovery.spec.ts` 6개, 기존 파일 화면 회귀 통과, RULEBOOK §23).
- [x] FILEUI-005 다운로드 토큰·만료·업로드·대용량 전송 한도를 구현한다. 검증: RULEBOOK "파일 전송"에 계약을 정했다. 기존 5분 경로·주체 결합 티켓에 메모리 상한(4096)을 더했다. 미리보기 32MiB를 통째로 메모리에 읽던 전송을 열린 handle 스트리밍으로 바꾸고 내려받기를 1GiB까지 `Content-Length`와 함께 보낸다. 파일 화면에 업로드를 추가했다(5MiB, 덮어쓰기 거부, sha256 확인, 임시 파일→fsync→덮어쓰지 않는 rename). 멱등 hash를 경로·sha256으로 정해 원문은 기기에 남기지 않고 응답 유실·새로고침 뒤에도 같은 키로 결과를 확인하며, 기록이 없으면 `upload_data_required`로 실행하지 않는다. 비보안 HTTP용 SHA-256 대체 구현은 Node crypto와 블록 경계 값으로 대조했다. Rust files 8(`upload_never_overwrites_checks_hash_and_replays_without_the_original`, `download_streams_files_larger_than_the_preview_limit`)·attachments 15·단위 1·타입/빌드·선택 E2E 31개(`web/e2e/file-recovery.spec.ts` 업로드 응답 유실·새로고침·덮어쓰기 거부·상한) 통과. 실제 모바일 브라우저의 대용량 내려받기는 미검증이다.
- [x] FILEUI-006 이미지/PDF/텍스트 preview를 안전한 렌더러로 제공한다. 검증: `tests/integration/files.rs`(sandbox CSP·nosniff·HTML 비렌더), e2e 이미지 티켓 preview.
- [ ] FILEUI-007 외부 editor 목록·열기는 PC capability로 분리한다. 진행: PC/GUI 조건·고정 후보 탐지·경로/읽기 전용/인증 검증·shell 없는 분리 실행·멱등 receipt·파일 화면을 연결했다. 격리 Linux fixture 7환경을 실행하는 Rust driver·계약 검사, 웹 단위 4개·타입·E2E 4개 통과. 남음: 실제 GUI 편집기와 Windows/macOS·서비스 세션의 탐지/실행 검증. 실제 편집기는 이번 검사에서 띄우지 않았다.
- [x] FILEUI-008 Git 변경 목록·파일 diff·hunk stage·commit UI를 구현한다. 검증: Git 패널 변경 목록·파일 diff·hunk별 올리기/내리기·커밋, e2e Git hunk 커밋.
- [x] FILEUI-009 branch·worktree·PR·CI 상태와 실행 권한을 표시한다. 인증된 프로젝트의 실제 Git 위치·정확한 HEAD에 대응한 PR/CI·개별 작업의 사전조건을 표시한다. 조회의 비변경성·HEAD/프로젝트/기기 폐기·늦은 응답·offline 경계를 격리 Git/gh fixture로 검증했다. 기능 Rust 24개·단위 2개·E2E 11개 근거와 고정 candidate `c3851b5`의 Rust 5개·E2E 3개·타입 인수 통과. 이후 Git/auth/PWA 관련 입력 불변을 대조해 재사용했다. 외부 GitHub 계정·SSH/원격 쓰기 권한은 미검증이며 조회 성공을 실행 허가로 취급하지 않는다.
- [x] FILEUI-010 터미널 탭·프로젝트 script·실행 로그를 공용 화면에 연결한다. 검증: 프로젝트별 이름·명령·revision CRUD와 충돌 시 입력 보존, 등록·확인 취소 시 미실행, 프로젝트·작업 경로·셸·명령 확인 후 기존 백그라운드 작업/로그/결과 대화에 연결. 실행 당시 출처는 정의 변경·삭제와 분리해 보존한다. 접수 직전 정의·실행 대상·현재 셸을 재검사하고 다른 프로젝트/인증의 실행은 거부한다. 세션/작업 응답 유실 후 새로고침해도 기기 사본의 원래 키로 결과를 확인해 프로세스·결과를 한 번만 남긴다. 인증 종료 후 늦은 응답은 새 작업/사본을 만들지 않으며 로그아웃은 사본을 정리한다. Rust 접수 단위 2개·선택 통합 29개, DB 단위 6개·저장 통합 21개, 웹 단위 8개·선택 E2E 13개·타입/빌드 통과(`tests/integration/project_scripts.rs`, `web/e2e/project-scripts.spec.ts`, 기존 작업/로그/터미널·인증 정리 회귀). 구버전 migration fixture의 새 표/열 제거도 갱신했다. 실제 Windows script 실행·PTY는 별도 미검증이며 셸의 프로젝트 밖 접근 권한은 축소하지 않았다.
- [x] FILEUI-011 모델이 만든 HTML/SVG/문서 결과의 artifact preview와 다운로드를 제공한다. 검증: 대화의 적용 중인 HTML/SVG/Markdown/텍스트/PDF 변경에서 원래 프로젝트에 고정된 파일 탭을 열고 현재 파일을 확인한다(변경 시점 snapshot과 구분). HTML/SVG는 정적 sandbox preview, Markdown/텍스트는 기존 안전 렌더러, PDF는 기존 sandbox 티켓의 새 탭 열기를 사용한다. dirty 입력은 저장 전 사본이라고 표시하며 미리보기가 원문을 바꾸지 않는다. 다운로드는 원문/파일 이름을 그대로 보존한다. 편집 한도를 넘는 SVG는 기존 image preview를 유지한다. 단위 1개·선택 E2E 17개·타입/빌드 통과(`web/e2e/artifact-preview.spec.ts` 4개, 모델 fixture write 승인→산출물 열기→프로젝트 격리→원문 다운로드, 변경 이력·파일 구독·Markdown·pane 회귀). 정적 지원 형식의 미리보기이며 임의 웹앱 실행이나 Office 변환기를 추가한 것은 아니다.
- [x] FILEUI-012 artifact의 임의 스크립트 실행과 로컬 파일 접근을 차단한다. 검증: inert template 안에서 정적 HTML/SVG 태그·속성만 남기고 script/이벤트/폼/iframe/object/foreignObject/활성 SVG/meta redirect/base/URL 링크를 제거한다. 빈 sandbox·referrer 없음·CSP(default-src/connect-src/frame-src/object-src none)를 겹쳐 적용하고 data 이미지/폰트·inline style만 허용한다. 실제 Chrome에서 부모 DOM 접근 SecurityError, 스크립트·dialog 미실행, CSS import/외부 이미지/iframe/링크/file:// 경로의 요청 없음과 2MiB 초과 SVG image preview의 외부 자원·스크립트 미실행을 확인했다(`web/e2e/artifact-preview.spec.ts`). 다운로드 원문은 별도로 명시적으로 받으며 브라우저 밖에서 여는 파일의 동작까지 보장하지 않는다.

## 21. 설정 화면과 설정 소유권

설정은 사용 목적별 메뉴로 묶고 적용 범위는 각 항목에서 별도로 표시한다.

| 메뉴 | 내용 |
|---|---|
| 일반 | 화면·언어·입력·알림 |
| 모델과 계정 | 로그인·기본 모델·사용량 |
| 에이전트와 워크플로우 | 기본 역할·지침·모델·실행 방식 |
| 도구와 연결 | MCP·스킬·검색·음성 |
| 서버와 데이터 | 기기 연결·저장·백업·업데이트 |

- [x] SETTINGS-001 설정을 클라이언트 외관, 서버 운영, 프로젝트, 세션으로 구분한다. 검증: `tests/integration/settings.rs`(server/project/session 우선순위·프로젝트 격리), 기기 설정은 클라이언트 저장.
- [x] SETTINGS-002 설정마다 적용 범위·기본값·현재값·override·재시작 필요 여부를 표시한다. 검증: `src/settings.rs` registry `applies`, e2e 서버 범위 설정.
- [x] SETTINGS-003 모델 계정·API 키·provider·기본 모델 설정을 구현한다. 검증: 기존 API 키·provider 프로필/CLI 자체 로그인 UI에 범위별 기본 모델 선택을 연결했다. 이름·protocol·모델·전송 대상을 확인해 고르고 서버가 존재/활성 프로필만 저장한다. 새 입력창은 프로젝트→서버에서 해석한 기본값, 미설정이면 기기 선택/첫 활성 모델을 쓰며 기존 탭·초안·보류 요청은 고정한다. 프로젝트의 자동 선택은 기기 기본값으로 승격하지 않고 직접 바꾼 필드만 공유한다. 삭제/비활성 선택과 기본값 조회 실패는 전송을 막고 명시적인 재선택/재확인을 요구한다. Rust 12개·단위 20개·선택 E2E 23개·타입/빌드 통과(`tests/integration/settings.rs`, `tests/integration/context.rs`, `web/e2e/model-defaults.spec.ts`, 모델 목록·pane 격리·초안/응답 유실·context·범위 설정 회귀). 실제 공급자 로그인·유료 추론을 로컬 fixture 검증으로 대신했다고 주장하지 않는다.
- [ ] SETTINGS-004 역할별 모델·fallback·context·disabled 설정을 구현한다. 진행: 프로필별 명시 HTTP fallback 설정·실제 전환·기록·안전 조건과 브라우저 인수를 완료했다. 역할별 모델/context/disabled 전체 연결은 남는다.
- [x] SETTINGS-005 workflow·에이전트 정의 편집과 충돌 보호를 구현한다. 검증: `tests/integration/definitions.rs`(revision 충돌), e2e 설정 수정·복원.
- [x] SETTINGS-006 압축·buffer·요약 모델·auto-clear 설정을 구현한다. 검증: 기존 범위별 자동 압축 기준·입력 여유 token·idle 초기화 및 프로필 override 설정에 이름/전송 대상이 보이는 요약 모델 선택을 연결했다. 충돌 시 선택을 보존하고 명시적으로 덮어쓰거나 범위 값을 지워 상속한다. 실제 로컬 요약 요청이 요청 모델 대신 지정한 요약 프로필로 전송되고 기록에 사용 profile_id를 남김, buffer 변경분이 reserve_tokens에 반영됨, idle 설정이 context 사용량 API에 반영됨을 확인했다(`web/e2e/model-defaults.spec.ts`). Rust context 7개·settings 5개·단위 20개·선택 E2E 23개·타입/빌드 통과. 기본 idle 초기화는 계속 0(끔)이고 이력·파일을 삭제하지 않는다.
- [x] SETTINGS-007 instruction 파일 모드·출력 스타일·프로필·언어 설정을 구현한다. 검증: 기존 범위별 설정에 지침 모드의 읽기 쉬운 이름(AGENTS.md만/CLAUDE.md만/둘 다/전달 안 함)을 보강했다. 격리된 임시 프로젝트의 네 모드를 화면에서 저장하고 실제 fixture 요청에 선택한 지침만 전달됨·turn 응답에는 원문 대신 파일/hash만 남음·지침 파일 자체는 변경되지 않음을 확인했다. 출력 스타일/언어/사용자 프로필은 요청 시작 시 고정되고 승인 대기 중 변경은 다음 요청에 적용되며, 프로필 원문이 도구 쓰기를 승인할 수 없음을 기존 서버 회귀로 재검증했다. 프로필 길이/범위 오류·동시 편집 충돌·상속 복원·새로고침도 보존한다. Rust settings 5개·response_preferences 3개·선택 E2E 6개·타입/빌드 통과(`tests/integration/settings.rs`, `tests/integration/response_preferences.rs`, `web/e2e/response-preferences.spec.ts`, 설정 검색/범위 회귀). 저장소의 사용자 작성 AGENTS.md를 다시 쓴 것은 아니다.
- [ ] SETTINGS-008 메모리·검색·내장 도구·선택 기능의 활성화 설정을 구현한다.
- [ ] SETTINGS-009 MCP·스킬·훅 관리 화면을 구현한다.
- [ ] SETTINGS-010 read-only 원본 Claude/Codex 설정 화면을 구현한다. 진행: 안전 필드 projection과 출처별 읽기 전용 컴포넌트 통합, Rust 10개·웹 5개 시험 통과. 남음: 인증·서버 root 결정·API·설정 화면 연결. Codex TOML은 미지원으로 표시하며 적용 여부를 추측하지 않는다.
- [ ] SETTINGS-011 셸·작업 한도·프로세스 격리·기본 작업 위치 설정을 구현한다. 진행: 범위별 셸/한도·격리 capability·기본 cwd 저장/상속/경계 resolver·전용 화면에 더해 일반 shell 계획과 직접 task 실행에 기본 cwd를 연결했다. 명시 cwd 우선·승인 target 고정·설정 변경 뒤 같은 키 재확인·worktree·탈출 거부·script root 보존을 확인했다. 기존 24 근거와 31의 Linux Rust 42개·웹 단위 3개·E2E 14개를 보존했고 통합 Rust 8개·타입·E2E 5개도 통과했다. 29 hook 결합에서도 일반 cwd·hook 전용 계획 분리와 미지원 셸 복구·브라우저 인수를 확인했다. 남음: Windows/macOS 실행·경계·복구 실측. 미지원 격리를 완전 sandbox로 표시하지 않는다.
- [ ] SETTINGS-012 TTS provider·언어·모델·출력 장치·GPU 설정을 구현한다.
- [ ] SETTINGS-013 호스트·페어링·릴레이·접속 기기·접속 암호 설정을 구현한다.
- [x] SETTINGS-014 알림·작업 완료·승인 요청·소리 설정을 구현한다. 검증: 이 기기 설정으로 작업 완료·실패(`completed`/`failed`/`interrupted`, 사용자 취소 제외), 승인 요청(`awaiting_approval`), 예약·업데이트 서버 알림(`notification.created`)과 소리를 각각 켠다(기본 모두 끔). 종류를 켤 때 브라우저 권한을 묻고 허용/미요청/차단/미지원을 표시하며, 권한이 없으면 화면 알림을 생략하고 소리만 재생한다. 앱이 열린 뒤 받은 이벤트만 다루고 화면을 보고 있으면 알리지 않는다. 같은 브라우저의 여러 탭은 사건 tag를 10분간 공유해 한 번만 알린다. 알림 본문에 대화·오류 내용을 넣지 않고, 누르면 해당 대화를 현재 배치에 연다. 시험 알림·항목/전체 기기 복원 제공. 앱을 닫은 동안의 OS Push는 PWA Push 범위로 별도(서버 영속 알림 목록은 기존대로). 단위 9개(`web/app/state/attention.test.ts`, 시간/기기 복원)·타입/빌드·선택 E2E 8개(`web/e2e/attention.spec.ts`, 알림 목록·설정 복원·시간 표시 회귀) 통과. 실제 OS 알림 센터·소리 출력은 브라우저 대체 객체로만 확인했다.
- [x] SETTINGS-015 AI 제목·시간 표시·reasoning·테마·글꼴·입력 설정을 구현한다. 검증: AI 제목은 기존 서버/프로젝트/대화 범위 `session.auto_title`(기본 끔), reasoning·답만 보기·도구 펼침·테마·글자 크기·Enter 전송은 기존 기기 설정을 유지한다. 시간 표시는 이 기기 설정으로 시계 형식(시스템·24시간·12시간)과 지난 시각(날짜·시각/7일 이내 상대 시간)을 추가하고, 서버 UTC 값은 바꾸지 않는다. 대화 목록·검색·알림·호스트·기기 토큰·모델 확인·예약 실행 기록을 공용 표시로 모았으며 만료·예정·시작 기준 시각은 항상 절대 시각, 정확한 시각은 `title`로 제공한다. 1분 이내 기기 시계 차이는 "방금 전", 잘못된 값은 "알 수 없는 시각", 알 수 없는 저장값은 기본값으로 읽는다. 항목/전체 기기 복원에 포함. 턴 시간 표시·서버 재시작 복구는 USAGE-009로 별도. 단위 6개(`web/app/state/time.test.ts`, `deviceReset.test.ts`)·타입/빌드·선택 E2E 12개(`web/e2e/time-display.spec.ts`, 설정 복원·검색, 페어링·알림·호스트 회귀) 통과. 예약·검색 패널·모델 목록 조회 시각은 타입/빌드만 확인했다.
- [x] SETTINGS-016 업데이트 채널·확인·자동 적용 범위·현재 버전 표시를 구현한다. 기존 서명 검증·readiness를 재사용해 stable/beta·알림만 기본 자동 적용 정책 저장, version/protocol/schema·마지막 새 버전/최신/실패·보류 이유를 실제 API와 화면에 연결했다. 소유자만 저장/확인하고 다른 인증 기기는 읽기 전용이다. Rust 5개·기존 access/서명 회귀·웹 단위 7개·기능 E2E 4개 및 통합 인수를 통과했다. 확인 소스는 운영자가 준비하는 로컬 서명 manifest이며 원격 조회·주기 확인·알림 발송·자동 설치·서비스 재시작은 구현하지 않았다. 자동 적용이 활성화됐다고 표시하지 않는다.
- [x] SETTINGS-017 설정 변경의 서버 저장 성공과 화면 반영을 구분한다. 검증: e2e 서버 범위 설정(저장됨 표시 후 `/settings/effective` 재조회).
- [x] SETTINGS-018 지원하지 않는 설정은 숨기거나 이유를 표시하고 빈 성공 응답을 반환하지 않는다. 검증: `tests/integration/settings.rs`(미지원 범위 400, 없는 key 404).
- [x] SETTINGS-019 설정 검색에서 정확한 항목으로 이동하고 범위·고급 항목 여부와 관계없이 찾을 수 있게 한다. 검증: e2e 설정 검색(기기·서버 항목), 고급 항목은 검색 시 접힘과 무관하게 표시.
- [x] SETTINGS-020 각 항목에 이 기기/서버 전체/현재 프로젝트/현재 대화의 적용 범위와 정확한 대상명을 표시한다. 검증: 항목별 대상 표시 "서버 전체(모든 기기·프로젝트)"·프로젝트 “이름”·대화 “제목”, 기기 항목은 "이 기기", 대화에서 연 설정은 이 대화가 기본 범위이고 저장 값은 그 대화에만 적용(e2e "대화에서 연 설정은 그 대화를 대상으로 저장하고 프로젝트 값은 바꾸지 않는다").
- [x] SETTINGS-021 고급 항목은 기본 접힘으로 제공하되 검색·직접 링크로 접근할 수 있게 한다. 37이 Definitions 지연 렌더로 실행 설정의 최초 이동이 무효화되는 결함을 재현·수정했다. 통합에서는 새 역할 개요 응답까지 독립 보류하는 회귀로 추가 공존 결함을 재현하고 실제 commit 준비를 기다리도록 연결했다. `validation-dnjdciwr`의 settings-links E2E 11개·웹 단위와 `validation-iuz12stz`의 기존 workspace 3개·타입이 통과했다. 최초 `validation-52_pbv0g` 및 추가 red `validation-89yf4hxs` 실패 이력은 보존한다. 분할 생성 자체의 초안 유실은 별도 49/LAYOUT-004 미완료로 남는다.
- [x] SETTINGS-022 항목별/영역별 기본값 복원에서 영향 범위를 확인하고 사용자 override와 실제 적용값을 비교한다. 검증: 항목 또는 현재 메뉴의 범위별 설정(접힌 고급 항목 포함)을 선택해 대상 이름·현재 override·현재/복원 후 적용값·제품 기본값·적용 시점을 확인한다. 선택한 서버/프로젝트/대화 범위의 override만 지우고 상위 값은 상속하며 하위 override·다른 범위는 유지한다. 미리보기의 모든 계층 값/revision에 fingerprint를 결합해 부모나 한 항목이라도 바뀌면 전체를 거절하고, 복원·이벤트·감사는 한 transaction으로 처리한다. 응답 유실은 원래 본문/키로 확인하며 이후 바뀐 설정을 다시 지우지 않는다. 개별 복원의 취소/충돌은 미저장 입력을 보존하고 영역 복원은 다른 미저장 입력을 버리거나 저장하지 않는다. 기기 표시 설정은 항목/전체 복원을 별도로 제공하고 확인한 필드의 동시 변경을 거절하되 다른 필드·기기 ID·초안·배치를 유지한다. 프로필 원문을 감사 이력에 중복 기록하거나 모델 프로필/키/정의 파일을 삭제하지 않는다. Rust 선택 통합 14개(복원 4·기존 설정 5·응답 선호 3·권한 정책 2)·기기 복원 단위 3개·선택 E2E 15개·타입/빌드 통과(`tests/integration/settings_reset.rs`, `web/app/state/deviceReset.test.ts`, `web/e2e/settings-reset.spec.ts`, 기존 모델 기본값/응답 선호/설정 검색·pane 대상 고정 회귀).
- [x] SETTINGS-023 저장 중·저장 성공·미저장·충돌·재시작 필요를 구분하고 실패 시 기존 유효 설정을 유지한다. 검증: `tests/integration/settings.rs`(충돌·검증 실패 후 기존 값 유지), e2e(저장 안 됨→저장됨·적용 시점).
- [x] SETTINGS-024 분할 pane을 전환해도 이미 열어 둔 설정 편집 대상이 조용히 바뀌지 않게 한다. 검증: 설정 탭 대상(프로젝트·대화)은 탭을 열 때 `resource_id`로 고정, 다른 pane에서 다른 대화를 열고 조작해도 대상·저장 범위 유지(e2e "다른 pane에서 다른 대화를 열고 조작해도 열어 둔 설정의 대상은 바뀌지 않는다").
- [ ] SETTINGS-025 모델·workflow 변경·승인 확인·최근 작업 복귀의 대표 흐름에서 이동 횟수와 실패율을 기존 UI와 비교한다.

## 22. Windows·Linux PC 웹앱과 로컬 서버

PC 기본 UI는 브라우저/PWA다. Rust 서버 설치는 원격 접속용 UI 설치와 별개다.
브라우저별 PWA 설치 지원을 확인하며 미지원 브라우저에는 일반 웹 접속을 제공한다.

- [ ] PC-001 공용 웹앱의 일반 브라우저 실행·PWA 설치·독립 창 실행 경로를 정의한다.
- [ ] PC-002 브라우저/PWA와 서버의 별도 수명·소유권을 명시한다.
- [x] PC-003 로컬 Rust 서버 설치 후 첫 시작·준비 확인·오류·재시작 안내를 구현한다. 검증: 첫 시작·재시작 안내(데이터·접속 주소·토큰 파일 위치, 토큰 값 비노출), 포트 충돌·중복 서버·schema 불일치·SQLite 잠금·권한 오류별 원인·조치와 종료 코드, `--json`(`src/startup.rs`). `tests/integration/first_start.rs` 9개·기존 `cli`·`api` 27개 통과. Windows 자동 시작은 `PC-014`.
- [ ] PC-004 사용자가 관리하는 로컬 서버·설치기가 등록한 서버·원격 서버의 연결과 실행 책임을 구분한다.
- [ ] PC-005 탭/PWA 창 닫기·브라우저 종료가 서버 작업을 중단하지 않게 한다. 진행: 연결 종료가 취소로 이어지지 않는 기존 서버 수명을 확인하고 SSE/WS 실제 폐기·무관찰 턴/foreground/background/PTY 완료·재연결·명시적 취소 회귀를 추가했다. Rust 신규 7개와 기존 관련 회귀, 실제 탭·context·시험 소유 Chrome 종료 E2E 9개 통과. 남음: 설치형 standalone PWA의 native 창 수명 검증. 서버 자체 종료 뒤 작업 지속을 보장하는 기능은 아니다.
- [ ] PC-006 백그라운드 서버 유지·명시적 중지 경로를 제공한다. 트레이가 필수라면 PWA 대안과 셸 필요성을 검증한다.
- [ ] PC-007 복수 창/탭·재실행·deep link에서 인증/세션을 복원하고 요청 중복을 방지한다.
- [ ] PC-008 창 크기·다중 모니터·최소화/복귀 시 반응형 배치를 검증한다. OS 창 위치 제어는 브라우저가 제공하는 범위를 명시한다.
- [ ] PC-009 OS 알림·알림 클릭·해당 세션 이동을 구현한다.
- [ ] PC-010 브라우저 파일 picker·drag/drop·clipboard와 서버 프로젝트 폴더 탐색을 구분하고 미지원 API 대안을 제공한다.
- [ ] PC-011 OAuth callback·pairing link·외부 링크의 탭/PWA 복귀와 origin 검증을 구현한다.
- [ ] PC-012 audio playback을 구현한다.
- [ ] PC-013 Linux systemd user 서비스 등록·해제·로그아웃 이후 실행 안내를 구현한다. 진행: 명시적 계획/적용 CLI와 등록·해제·반복·실패 복구·데이터 보존 시험 30개 통과(`scripts/test_user_service.py`). 남음: 제품 진입점·배포 경로와 실제 systemd·로그아웃·updater 연동 검증. 현재 호스트 서비스는 변경하지 않았다.
- [ ] PC-014 Windows 로그인 자동 시작·서비스/작업 등록 방식을 구현한다.
- [ ] PC-015 관리자 권한 없이 가능한 설치 범위를 기본으로 한다.
- [ ] PC-016 조건부: Tauri PC 셸 도입 시에만 Windows WebView2 요구 버전·설치 비용을 검증한다. PWA 기본 의존성으로 넣지 않는다.
- [ ] PC-017 조건부: Tauri PC 셸 도입 시에만 Linux WebKitGTK·배포판·X11/Wayland 의존성을 검증한다.
- [ ] PC-018 Windows/Linux 서버 설치물의 포함물·서비스 등록/제거·데이터 보존을 검증하고 브라우저 엔진을 동봉하지 않는다.
- [ ] PC-019 제거 시 사용자 대화·자격증명을 기본 삭제하지 않는다.
- [ ] PC-020 Rust 서버 업데이트와 웹/PWA UI 업데이트의 호환 범위를 검사한다.

## 23. Android 웹앱/PWA

- [ ] ANDROID-001 공용 UI를 Android 브라우저/PWA에서 실행하고 viewport·safe area·standalone 표시를 처리한다.
- [ ] ANDROID-002 온보딩·호스트 등록·QR 스캔·pairing link 수신을 구현한다.
- [ ] ANDROID-003 브라우저/PWA 인증 세션의 안전한 보관·만료·철회·XSS 방어를 구현한다. 웹에서 Keystore 직접 사용을 가정하지 않는다.
- [ ] ANDROID-004 앱 pause/resume·process death 후 화면·draft·선택 호스트를 복원한다.
- [ ] ANDROID-005 모바일 데이터/Wi-Fi 전환·절전·오프라인 후 이벤트를 재동기화한다.
- [ ] ANDROID-006 백그라운드 WebSocket 생존에 의존하지 않고 푸시와 재접속을 설계한다.
- [ ] ANDROID-007 Web Push subscription 등록·갱신·해제·알림 권한 요청을 구현하고 브라우저별 지원을 검증한다.
- [ ] ANDROID-008 완료·승인 요청 알림과 탭 시 정확한 세션 이동을 구현한다.
- [ ] ANDROID-009 알림 payload에 비밀정보·전체 대화를 넣지 않는다.
- [ ] ANDROID-010 카메라·파일 권한의 요청·거부·영구 거부를 처리한다.
- [ ] ANDROID-011 브라우저 이미지/문서 picker·File/Blob·임시 객체 수명·업로드를 구현한다. content URI 처리는 셸 채택 시 별도로 검증한다.
- [ ] ANDROID-013 한글 IME·키보드 높이·back 동작·텍스트 선택을 검증한다.
- [ ] ANDROID-014 외부 브라우저 OAuth 후 앱 복귀와 취소를 처리한다.
- [ ] ANDROID-015 조건부: 네이티브 Android 셸 채택 시에만 APK 설치/업데이트·unknown sources 권한·다운로드 무결성을 처리한다.
- [ ] ANDROID-016 기존 APK에서 PWA로의 재접속·페어링·로그인 이전을 안내한다. 조건부 새 APK는 package ID·서명 차이를 별도로 검증한다.
- [ ] ANDROID-017 Android에서 로컬 에이전트 엔진을 실행하지 않는다.
- [ ] ANDROID-018 실제 저사양 기기에서 대화·파일·터미널·음성·재접속을 검증한다.

## 24. 공용 웹앱/PWA

- [ ] WEB-001 PC/Android와 같은 UI 소스에서 정적 웹 산출물을 생성한다.
- [x] WEB-002 루트·하위 경로 배포와 deep link 새로고침을 지원한다. 검증: 빌드/서버의 `GROVE_WEB_BASE`와 manifest·icon·service worker를 연결했다. `/`와 `/grove/`로 각각 빌드해 직접 진입·deep link 새로고침·자산·API 제외·사용자 선택 후 worker 갱신 E2E 4개, 서버 경계 2개, base/worker 단위 44개 통과. 기존 PWA 초안·stream 보존 회귀도 통과(`tests/integration/web_base.rs`, `web/e2e/deployment-base.spec.ts`).
- [ ] WEB-003 Cloudflare Pages 등 기존 호스팅의 필요한 routing/header 설정을 정의한다. 진행: Nginx 루트/하위 경로 예제와 Cloudflare Pages worker·404 설정 및 단위 8개 통과(`web/deployment/`). 실제 원격 호스팅·TLS 검증은 미실행이며 배포하지 않았다.
- [ ] WEB-004 서버 주소 입력·pairing link·호스트 목록·로그아웃을 구현한다.
- [ ] WEB-005 HTTPS 페이지에서 로컬/원격 서버 연결 시 mixed content·브라우저 제약을 처리한다.
- [ ] WEB-006 브라우저 credential 보관과 XSS 위험을 검토한다.
- [ ] WEB-007 새 UI 버전과 오래 열린 탭의 API 호환·갱신 안내를 구현한다. 진행: 기존 worker 전환·버전별 shell 고정에 인증·HTTP/WS 호환 경계·실제 multi-tab asset/cache 전환과 `/`·`/grove/` 갱신 인수를 완료했다. 27 기능 브라우저 근거와 고정 candidate의 생성·PWA·탐색·hook/fallback/업데이트 통합 E2E 25개·단위 36개·타입 통과. 남음: Safari/iOS/Android 및 장기 중지된 설치형 탭의 실제 수명 검증. 해당 실기기 확보 후 수동 인수한다.
- [x] WEB-008 자산 cache와 사용자 대화 cache의 범위를 분리한다. 검증: service worker cache는 앱 자산(`grove-shell-<version>`)만, `/api/` 응답은 cache하지 않음(활성화 후 cache 항목 검사), 대화·초안은 서버 API와 초안 저장소로 분리(`web/e2e/pwa-update.spec.ts`).
- [x] WEB-009 오프라인 화면·draft는 지원하되 서버 작업 실행 가능으로 오인시키지 않는다. 기존 HTTP 차단에 작업 버튼의 이유·생성 단계별 원래 키·열린 PTY의 키보드/paste/보조키/resize guard와 인증 없는 cold-start 복구 안내를 연결했다. 로컬 탐색·초안 편집·복사·취소를 유지하며 복구 뒤 mutation을 자동 재전송하지 않는다. 다른 계정의 초안을 인증 없이 열지 않고 온라인 복구를 안내한다. 기존 근거·기능 단위 55개/브라우저 21개 및 통합 단위 36개·E2E 25개·타입 검사를 통과했다.
- [ ] WEB-010 지원 브라우저의 알림·clipboard·파일 API 차이를 표시한다. 진행: 이 기기 기능표, 권한 허용/거부/미확인·보안 컨텍스트 구분, 무부작용 탐지·사용자 클릭 전용 권한 요청, 원문 수동 복사·첨부 대안을 실제 설정/메시지/첨부 진입점에 연결했다. 신규 단위 11개·기존 알림 회귀·타입·빌드 및 Chromium E2E 4개 통과. 남음: Safari/Firefox·iOS/Android 실기기와 실제 비보안 origin의 지원/권한 동작 확인. 신호 mock을 실제 플랫폼 검증으로 간주하지 않는다.
- [ ] WEB-011 기본 제품으로 PWA manifest·설치 안내·service worker·Web Push를 구현하고 지원 브라우저별 한계를 표시한다.
- [ ] WEB-012 서버 정적 UI 제공을 지원한다면 headless 최소 빌드와 UI 포함 배포를 분리한다.
- [ ] WEB-013 앱 ID·이름·아이콘·start URL·scope를 정의하고 browser/PWA 링크에서 같은 세션을 복원한다.
- [ ] WEB-014 service worker 설치·대기·활성화와 버전별 자산 cache를 구현하고 HTML/JS 혼합 버전을 방지한다.
- [x] WEB-015 UI 갱신을 알리되 실행·입력 중 강제 reload하지 않는다. 초안 저장·재접속 cursor 확보 후 안전하게 전환한다. 검증: 새 service worker는 대기하고 배너만 표시, 응답 stream 진행·입력 중 강제 reload 없음, 사용자가 고를 때 1회 전환 후 초안·대화·SSE 연결 복원, 턴 재실행 없음(`web/e2e/pwa-update.spec.ts`, 즉시 활성화 결함 주입 사본은 실패).
- [ ] WEB-016 cache 삭제·storage quota 초과·브라우저 데이터 eviction을 처리하고 로컬 초안의 보존 한계를 명시한다. 진행: 기존 실패/삭제 안내에 다중 탭 안전 cache 회수·실제 Chrome origin quota 예외·persisted 정책 안내·입력 보존과 무전송을 인수했다. 남음: OS/브라우저의 실제 자동 eviction·장기 백그라운드 수명은 승인된 실기기 저장 압박 환경 확보 후 수동 검증한다. 구 UI/버전 불명 탭이 남으면 회수를 보류하며 영구 보존·전체 삭제 복구·첫 방문과 전체 삭제 구분은 보장하지 않는다.
- [ ] WEB-017 PWA 제거와 서버/계정 삭제를 분리하고 로그아웃 시 cache·push subscription·기기 토큰을 정리한다.
- [ ] WEB-018 push의 지연·미지원·권한 거부·중복·알림 클릭을 시험하고 수신 성공을 보장한다고 과장하지 않는다.
- [ ] WEB-019 HTTPS 웹→loopback/LAN/원격 서버 연결을 실제 브라우저에서 검증한다. 보안 설정 해제나 무인증 bridge를 해결책으로 쓰지 않는다.
- [ ] WEB-020 호스팅 origin과 서버의 신뢰·origin allowlist·TLS·페어링 모델을 확정하고 악성 origin의 도구 실행을 막는다.
- [ ] WEB-021 파일·PTY는 인증된 서버 API로 처리하고 클라이언트 브라우저의 임의 OS 접근을 가정하지 않는다.
- [ ] WEB-022 server/UI protocol 호환 범위를 검사하고 오래 열린 탭·구 service worker·서버 rollback 조합을 검증한다.
- [ ] WEB-023 설치형 PWA 미지원 환경에서는 같은 기능의 일반 웹 접속과 제한을 안내한다.
- [ ] WEB-024 PWA 핵심 흐름 통과 여부를 셸 도입 결정에 연결하고, 미충족 기능을 숨기지 않는다.

## 25. 음성 재생·TTS

사용자 결정(2026-12-31, 이전 제외 결정을 대체): 음성 입력을 서버 설정 `voice.enabled`로 제공한다. 기본은 꺼짐이고, 쓰지 않을 때 모델을 메모리에 두지 않는다. TTS·오디오 재생은 별도 기능으로 유지한다.

- [ ] AUDIO-006 Linux x86_64/ARM64·Windows의 TTS CPU 추론 지원을 검증한다.
- [ ] AUDIO-007 TTS GPU backend는 capability에 따라 노출하고 미지원 환경을 강제하지 않는다.
- [ ] AUDIO-010 TTS provider·voice·속도·재생·중지·오류를 구현한다.
- [ ] AUDIO-011 답변 취소·새 메시지 입력 때 기존 TTS 재생과 모델 요청을 일관되게 처리한다.
- [ ] AUDIO-013 생성한 TTS 오디오를 기본 영구 보관하지 않고 보관 정책과 사용자 동의를 정한다.
- [ ] AUDIO-014 사용하지 않을 때 TTS 모델·GPU 메모리를 해제한다.

## 26. 외부 연동·선택 도구의 누락 방지

S17/S18에 존재하는 기능군이다. 실제 기존 제품 노출 여부와 계정/플랫폼 제한을 먼저 확인한다.
전체 기능 유지 요구를 이유로 upstream의 모든 실험 기능을 무조건 새 제품에 추가하지 않는다.

- [ ] INTEGRATION-001 `web_search`의 provider/model 설정·검색·출처·오류·사용량을 구현한다.
- [ ] INTEGRATION-002 `web_fetch`의 본문 추출·크기 제한·redirect·timeout·cache를 구현한다.
- [ ] INTEGRATION-003 browser 자동화의 탭·페이지 탐색·DOM·입력·스크린샷 기능을 조사해 매핑한다.
- [ ] INTEGRATION-004 browser devtools의 console·network·실행 컨텍스트 기능을 조사해 매핑한다.
- [ ] INTEGRATION-005 브라우저 실행은 선택 기능으로 두고 프로필·로그인·소유권을 분리한다.
- [ ] INTEGRATION-006 computer 자동화의 화면·마우스·키보드·창 기능을 조사해 매핑한다.
- [ ] INTEGRATION-007 OS 접근성·화면 캡처 권한이 없는 서버에서 지원으로 광고하지 않는다.
- [ ] INTEGRATION-008 사용자 입력 takeover와 handoff 중 자동화 일시정지를 구현한다.
- [ ] INTEGRATION-009 office의 Word·Excel/CSV/TSV·PowerPoint·PDF 읽기/생성/변환 범위를 매핑한다.
- [ ] INTEGRATION-010 office 실행 의존성은 기능별 선택 설치로 분리한다.
- [ ] INTEGRATION-011 media의 이미지·비디오 provider·로그인·job·진행·결과 파일 기능을 매핑한다.
- [ ] INTEGRATION-012 media의 과금·업로드·외부 전송·취소 한계를 명시한다.
- [ ] INTEGRATION-013 tidy의 formatter/linter 실행·프로젝트 도구 선택·diff·적용 범위를 매핑한다.
- [ ] INTEGRATION-014 visualize/artifact 화면의 실제 사용 범위를 공용 UI로 흡수한다.
- [ ] INTEGRATION-015 Google·Gmail 등 connector 계정과 MCP 대체 가능성을 조사한다.
- [ ] INTEGRATION-016 채널 봇의 수신·전송·첨부·리액션·세션 매핑·권한을 조사한다.
- [ ] INTEGRATION-017 Hub daemon 연결·권한 위임·remote execution 기능을 조건부로 분류한다.
- [ ] INTEGRATION-018 외부 CLI/ACP provider는 내부 Rust 엔진 대체와 충돌하지 않는 선택 어댑터인지 결정한다.
- [ ] INTEGRATION-019 headless exec의 provider/model 명시·read-only·JSONL 출력·exit code를 유지할지 결정한다.
- [ ] INTEGRATION-020 TUI는 PC/Web과 중복 구현하지 않는 것을 우선하되 기존 사용자는 승인된 대안을 정한다.
- [ ] INTEGRATION-021 선택 기능마다 disabled·미설치·미인증·미지원·일시 실패 상태를 구분한다.
- [ ] INTEGRATION-022 모든 외부 연동의 비밀정보·rate limit·retry·취소·결과 불명 처리를 검증한다.

## 27. 빌드 시스템 전면 재설계

근거: S15/S16. 기존 Gradle·Expo·Electron 작업을 이름만 바꾸지 않고 새 제품 경계로 재구성한다.

### 유지할 설계와 추가로 단순화할 설계

기존의 target별 빌드, cache 분리, 자원 제한 병렬화, 단계별 재개는 유지한다.
더 큰 범용 빌드 프레임워크를 만들기보다 작은 공통 진입점에서 아래 실행 모드와 target manifest를 사용한다.
명령 이름·스크립트 경로는 구현 시 확정하며 아래는 실행된 명령이 아닌 계약이다.

| 모드 | 역할 | 하지 않는 일 |
|---|---|---|
| check | 변경 영향에 따른 검사, protocol/보안 경계는 관련 양쪽 검사 | 설치파일 생성·배포 |
| dev | 지정한 서버/UI의 빠른 증분 실행 | release 최적화·서명 |
| package | 승인된 target의 고정 입력으로 candidate 산출물 생성·서명·검증 | 서비스 중단·production 활성화 |
| publish | 검증된 hash의 산출물 업로드, manifest 공개 | 재빌드·로컬 runtime 변경 |
| apply | 정확한 기기와 artifact의 호환성·idle 확인 후 설치 | 소스 빌드·다른 기기 자동 적용 |

### 변경별 작업 선택

| 변경 | 필요한 작업 | 재사용할 대상 |
|---|---|---|
| 서버 내부 로직 | 영향받은 Rust 서버 target 검사·빌드 | 공용 웹/PWA |
| 공용 UI | 웹/PWA bundle 한 번 빌드·지원 브라우저/기기 검증 | 호환 서버 바이너리; 기본 APK/PC UI 패키징 없음 |
| 조건부 PC 셸만 | 채택한 경우 해당 OS 패키징·셸 통합 검증 | Android·웹·서버 |
| 조건부 Android 셸만 | 채택한 경우 APK·기기 검증 | PC·웹·서버 |
| protocol/schema | 생성물·서버/클라이언트 계약 검사, 소비하는 target만 빌드 | 입력이 동일한 나머지 산출물 |
| toolchain/lockfile/빌드 설정 | 영향받은 의존성 그래프 전체 검사·빌드 | 영향 없는 target의 확정 산출물 |
| 문서만 | 관련 문서 검사 | 모든 제품 산출물 |

기본 산출물은 플랫폼별 Rust 서버와 공용 웹/PWA다. 로컬 서버 설치파일은 검증된 서버 바이너리를 재사용해 구성한다.
원격 접속 전용 PC/Android에는 서버 설치파일을 배포하지 않는다. 조건부 셸의 native 산출물은 채택 이후에만 추가한다.
웹 배포 성공과 각 기기의 실제 UI 갱신은 구분한다. 오래 열린 탭과 service worker cache 때문에 모든 클라이언트가 즉시 갱신되는 것은 아니다.
과거 target artifact를 재사용할 때 원래 source commit/version/hash를 그대로 기록하고 새로 빌드한 것처럼 표시하지 않는다.

- [x] BUILD-001 하나의 저장소에서 Rust 서버와 공용 웹/PWA의 위치를 확정하고 미채택 셸 scaffold·dependency를 기본 빌드에 넣지 않는다. 검증: 저장소 하나에 Rust 서버(`src/`)와 공용 웹(`web/`), 셸 scaffold·Tauri/Android 의존성 없음(`Cargo.toml`, `web/package.json`), RULEBOOK §14.
- [x] BUILD-002 사용자가 기억할 공통 빌드 진입점과 target 선택 규칙을 정한다. 검증: 공통 진입점 `scripts/build.py`(dev/test/plan/package, `--targets` 선택 규칙), RULEBOOK §14.
- [x] BUILD-003 기본 빌드를 Cargo와 웹 번들러로 구성하고 Tauri/Android 툴체인은 셸을 채택할 때만 추가한다. 검증: 기본 빌드 = cargo + Vite(React Router). Tauri/Android 툴체인 없음.
- [x] BUILD-004 Rust toolchain·Cargo/UI lockfile·웹 빌드 runtime을 고정한다. JDK/SDK/NDK는 Android 셸 채택 시에만 고정한다. 검증: `rust-toolchain.toml` 1.93.0, `Cargo.lock`(`--locked`), `web/package-lock.json`·정확한 npm 버전, 패키지 manifest에 toolchain·node 기록.
- [x] BUILD-005 dev/test/release profile을 구분하고 매 수정마다 release 최적화를 수행하지 않는다. 검증: dev(debug)·test·release(`[profile.release]` thin LTO·strip) 분리, `build.py dev`는 release 최적화 없음.
- [ ] BUILD-006 로컬 Rust 서버 단독 업데이트를 검증하고 서버 설치파일이 필요하면 같은 바이너리를 재사용해 패키징한다.
- [x] BUILD-007 UI 단독 변경 시 서버를 재컴파일하지 않도록 의존성 그래프를 구성한다. 검증: 서버가 컴파일 시점에 포함하는 파일은 `assets/`뿐(`include_str!`), 웹 변경은 cargo fingerprint를 바꾸지 않음. `build.py plan` UI만 변경→웹만(`scripts/test_build.py`).
- [ ] BUILD-008 프로토콜 변경은 서버와 해당 클라이언트 테스트·타입 생성에 정확히 전파한다.
- [x] BUILD-009 서버 headless 빌드에서 Tauri/WebView/Android 의존성을 제외한다. 검증: 서버 의존성 그래프에 Tauri/WebView/Android 없음(`scripts/check_licenses.py` 그래프 202개).
- [x] BUILD-010 UI 공통 산출물의 플랫폼별 차이를 최소화하고 가능한 결과를 재사용한다. 검증: 웹 산출물은 입력 hash당 한 번 빌드해 모든 target 패키지가 같은 bytes 사용(`dist/web/<hash>`).
- [x] BUILD-011 Linux x86_64 서버 artifact를 생성한다. 검증: `dist/release/grove-0.1.0-linux-x64.tar.gz`(6.9MB), 압축 해제 후 실행·health ready·웹 200 확인(`build.py package`).
- [ ] BUILD-012 Linux ARM64 서버 artifact를 생성하고 실제 ARM64에서 검증한다.
- [x] BUILD-013 Windows x64 서버 artifact를 생성한다. 검증: `dist/release/grove-0.1.0-windows-x64.zip`(windows-gnu, 6.8MB), wine에서 실행·health ready·웹 200. 실제 Windows 실행 검증은 별도(TERM-001·PC 항목).
- [ ] BUILD-014 Windows 로컬 서버 installer를 생성하고 기본 브라우저/PWA 진입 안내를 제공한다.
- [ ] BUILD-015 Linux 서버 deb/압축 배포물의 필요 형식을 선택해 생성한다. UI AppImage는 셸 채택 시 별도 결정한다.
- [ ] BUILD-016 조건부: Android 셸을 채택한 경우에만 APK를 생성한다.
- [x] BUILD-017 모든 클라이언트가 사용하는 정적 웹/PWA artifact를 한 번 생성한다. 검증: 정적 웹/PWA 산출물 한 번 생성·재사용(`build_web` receipt·tree hash).
- [ ] BUILD-018 서버용 Windows/Linux runner와 공용 웹 빌드 요구를 명시하고 native Android runner는 조건부로 둔다.
- [ ] BUILD-019 cross compilation은 가능성뿐 아니라 ABI·시스템 라이브러리·패키징 실행을 검증한다.
- [x] BUILD-020 Cargo/컴파일 cache 키에 toolchain·target·lockfile·feature·profile을 반영한다. 검증: target 입력 hash에 toolchain(`rustc -V`)·node·target·lockfile·소스 포함, cargo fingerprint가 feature·profile 반영. RUSTFLAGS(remap)는 release 단계에서 고정.
- [ ] BUILD-021 JS cache를 출력 workspace와 분리하고 relocatability를 검증한다. Gradle cache는 셸 채택 시에만 관리한다.
- [ ] BUILD-022 고유 workspace 때문에 cache가 매번 무효화되는 경로를 제거한다.
- [x] BUILD-023 cache 미스·hit와 각 빌드 단계의 wall time·CPU time·peak RAM을 기록한다. 검증: 단계별 wall·CPU·peak RSS와 재사용(hit)/빌드(miss)를 `dist/build-log.json`·출력에 기록(예: arm64 64.1s wall·311s CPU·1.72GB peak).
- [ ] BUILD-024 CI에서 변경 영향에 따라 target을 선택하되 불명확한 영향은 필요한 전체 범위로 확대한다.
- [ ] BUILD-025 서버 설치·웹 발행·클라이언트 UI 버전을 각각 추적하고, 조건부 APK/셸도 채택 시 별도 baseline으로 관리한다.
- [x] BUILD-026 변경 없음은 빌드·업로드·서비스 중단 없이 종료한다. 검증: 입력·artifact hash가 모두 같으면 0.3초에 "변경 없음"으로 종료, 빌드·패키징 없음.
- [x] BUILD-027 병렬 빌드는 CPU/RAM 한도에 맞추고 무조건 최대 병렬도를 쓰지 않는다. 검증: 병렬도 기본 `min(CPU, 메모리GB/2)`, `--jobs`로 조정(`default_jobs`).
- [x] BUILD-028 LTO·codegen units·debug info·strip 설정의 빌드/성능 trade-off를 측정한다. 검증: thin·cgu4 106s·16.2MB / off·cgu16 89s·16.9MB / fat·cgu1 197s·14.4MB, 실행 성능 차이 없음 → 현재 유지(RULEBOOK §15).
- [x] BUILD-029 기본 빌드에 사용하지 않는 provider SDK·선택 기능 바이너리를 묶지 않는다. 검증: 런타임 의존성에 provider SDK 없음(HTTP는 reqwest 직접), 선택 기능 바이너리 미포함(패키지 파일 18개 manifest).
- [x] BUILD-030 upstream bundle 문자열 패치·중복 Node dependency tree·Electron 패키징 경로를 새 제품에서 제거한다. 검증: upstream bundle 문자열 패치·Node 런타임 트리·Electron 패키징 경로 없음(패키지 = 서버 바이너리 + 정적 웹 + licenses).
- [x] BUILD-031 artifact manifest에 버전·commit·target·protocol·schema·hash를 포함한다. 검증: `manifest.json`에 version·protocol·schema·target·source/입력 hash·toolchain·파일별 sha256. git 저장소가 아니어서 `commit: null`, `source_hash`로 식별.
- [x] BUILD-032 산출물 SBOM·라이선스·NOTICE·무결성 checksum을 생성한다. 검증: `sbom.cdx.json`(CycloneDX 1.5, 라이선스 포함·허용 목록 검사), `licenses/`(기존 엔진 라이선스·NOTICE, THIRD_PARTY_NOTICES), `SHA256SUMS`.
- [x] BUILD-033 비밀정보·개인 경로·캐시·개발 로그가 패키지에 포함되지 않게 검사한다. 검증: `--remap-path-prefix`로 개인 경로 제거(release 바이너리 `strings`에서 0건), 패키지 검사기가 개인 경로·실제 비밀값 형식·개발 파일 발견 시 실패(`scripts/test_build.py::Scan`). 오탐(접두어 상수)을 형식 정규식으로 고침.
- [x] BUILD-034 실패한 단계 이후 재개 시 입력과 산출물 hash를 검증하고 성공 단계를 불필요하게 반복하지 않는다. 검증: receipt의 입력 hash + artifact sha256 재계산이 맞는 target만 재사용, 사라진/손상된 target만 다시 빌드(windows 압축본 제거·arm64 손상 주입으로 확인).
- [ ] BUILD-035 고정 source commit·입력 hash·toolchain·target으로 candidate를 한 번 생성하고 검증된 동일 bytes를 발행한다.
- [ ] BUILD-036 서명·최종 패키징이 bytes를 바꾸면 최종 파일을 다시 검증하고 그 hash만 release manifest에 기록한다.
- [ ] BUILD-037 CI에서 PR의 빠른 영향 검사와 승인된 릴리스 패키징을 분리하며, 필수 검사를 건너뛰지 않는다.
- [ ] BUILD-038 candidate 검증 결과가 발행 대상 commit·artifact·schema와 일치하는지 확인하고 불일치 시 발행을 중단한다.
- [ ] BUILD-039 OS별 필요한 runner에서 병렬로 package하되 성공한 target을 재실행하지 않고 실패 target만 재개한다.
- [x] BUILD-040 cache는 성능 수단으로만 사용하고 artifact 무결성·입력 일치 검증을 대신하지 못하게 한다. 검증: 재사용 전에도 artifact sha256을 다시 계산해 대조, 웹 cache도 tree hash 대조.
- [x] BUILD-041 릴리스 대상·계획 입력·의존 target·재사용 artifact를 변경 없이 보여주는 dry-run을 구현한다. 검증: `build.py package --dry-run`이 대상·입력 hash·재사용/빌드 여부·웹 재사용을 출력하고 아무것도 만들지 않음.
- [x] BUILD-042 변경 영향 규칙 자체를 서버/UI/protocol/lockfile/문서 변경 fixture로 검증한다. 검증: `scripts/test_build.py`(문서만·UI만·서버만·protocol·lockfile/toolchain·모르는 파일·서버+웹 fixture).
- [x] BUILD-043 기본 package format과 배포 채널만 지원하고 delta update·자체 빌드 스케줄러는 측정상 필요 전까지 만들지 않는다. 검증: tar.gz/zip만 생성, delta update·자체 스케줄러 없음.

## 28. 설치·업데이트·릴리스

발행과 설치는 별개다. 업로드만 끝났으면 published이고, 대상 기기의 상태를 확인해야 applied다.
기존 artifact/정적 호스팅과 서명된 작은 manifest를 우선 사용하며, 자체 release backend를 새로 운영하지 않는다.
검증된 candidate를 다시 빌드하지 않고 같은 hash로 stable에 승격한다.
여러 플랫폼의 공개는 릴리스 manifest가 가리키는 대상이 모두 준비된 뒤 수행한다. 개별 target 배포는 명시적인 target 릴리스로 표시한다.
클라이언트와 서버는 각자의 업데이트 소유자를 하나만 두고 앱·OS 패키지 관리자·서버 updater의 동시 교체를 막는다.

- [x] UPDATE-001 서버 단독 설치는 Node/npm/Git 저장소 없이 가능한 배포물을 제공한다. 검증: 서버 단독 압축본(실행 파일 + web + licenses + manifest)으로 `grove install`, Node·npm·git 저장소 불필요(`scripts/test_update.py` 새 설치).
- [x] UPDATE-002 새 설치·기존 설치·같은 버전·다운그레이드 요청을 구분한다. 검증: 새 설치(기존 설치면 거부)·check의 upgrade/same/downgrade 판정·다운그레이드 플래그·schema 다운그레이드 거부(`scripts/test_update.py`).
- [ ] UPDATE-003 수동/자동 업데이트를 같은 상태 머신과 검증 경로로 통합한다.
- [x] UPDATE-004 업데이트 확인은 서비스 중단 없이 수행한다. 검증: `update check`는 manifest 검증·비교만 하고 서비스 무중단(`scripts/test_update.py` "확인 중 서비스 유지").
- [x] UPDATE-005 candidate 디렉터리에 다운로드·hash·서명·호환성 검증을 완료한다. 검증: candidates/에서 다운로드 크기·sha256, 서명, 압축 해제 경로 검사, 파일별 hash, `version --json`·schema 대조, snapshot 복사본 `migrate-check`(`scripts/test_update.py`).
- [x] UPDATE-006 실행 중 작업·승인 대기·예약 작업을 고려해 적용을 유예한다. 검증: `/admin/update-readiness`(실행 턴·승인 대기·작업·터미널·10분 내 예약)로 보류, 종료 코드 3·결과 기록(`scripts/test_update.py` "보류").
- [x] UPDATE-007 강제 적용이 필요하면 중단 대상과 영향을 명시적으로 확인한다. 검증: `--force`일 때만 실행 중 작업이 있어도 적용하고, 중단 대상(턴·승인·작업·터미널·예약)을 출력한 뒤 정상 종료 경로로 정리(`scripts/test_update.py` "강제 적용": 터미널은 실행 중으로 남지 않음).
- [x] UPDATE-008 최종 cutover 동안만 서비스를 전환한다. 검증: 검증이 끝난 뒤 정지→포인터 전환→시작만 중단 구간(측정 411ms)(`scripts/test_update.py`).
- [x] UPDATE-009 프로세스 기동·API readiness·인증·기본 기능을 각각 확인한다. 검증: readiness가 기동(health ready)·버전·인증 조회(`/projects`)·웹(200)을 각각 확인, 실패 사유 구분(`scripts/test_update.py` 고장 버전: "인증 조회 200, 웹 404").
- [x] UPDATE-010 실패 시 이전 바이너리와 호환되는 데이터 상태로 복구한다. 검증: 실패 시 이전 release로 포인터 복귀, migration이 있었고 새 쓰기가 없으면 snapshot 복원·실패 DB 보관 후 이전 버전 readiness 확인(`scripts/test_update.py` 고장 버전 C).
- [x] UPDATE-011 DB migration 이후 binary-only rollback이 불가능하면 snapshot 복원을 제공하되, 전환 후 새 쓰기를 보존·대조하고 데이터 손실 없이 복구 가능한지 먼저 확인한다. 검증: 적용 전 snapshot, migration 뒤 실패 시 snapshot 이후 이벤트가 늘지 않았을 때만 실패 DB 보관 후 복원, 새 쓰기가 있으면 자동 덮어쓰기 없이 `needs_attention`(`update::tests::recovery_never_overwrites_new_writes`, `scripts/test_update.py` 고장 버전 C).
- [x] UPDATE-012 이전 설치·서명 키·사용자 데이터를 실패 시에도 보존한다. 검증: 실패해도 이전 release 디렉터리·`previous`·신뢰 키(적용 성공 시에만 갱신)·실패한 DB(`backups/failed-*`)·snapshot 보존.
- [ ] UPDATE-013 서버·발행 웹·현재 열린 PWA의 버전과 protocol 호환 범위를 독립 표시하고 조건부 셸은 별도 표시한다.
- [x] UPDATE-014 서명된 update metadata와 키 회전 정책을 구현한다. 검증: ed25519 서명 manifest, 신뢰 키 회전·폐기(`update::tests::rotation_then_revocation`), 변조·모르는 키 거부(`scripts/test_update.py`), RULEBOOK §16.
- [ ] UPDATE-015 기존 Android APK에서 PWA로 이동하는 연결·계정 안내를 제공한다. 조건부 APK 배포 시에만 서명 키와 새 설치 여부를 검증한다.
- [ ] UPDATE-016 Windows 서버 installer 경고·Linux 패키지 실패·지원 브라우저 부재를 안내하고 조건부 셸의 WebView 문제는 별도로 표시한다.
- [x] UPDATE-017 업데이트 결과는 먼저 영속 저장하고 원래 세션/앱에 전달한다. 검증: 결과를 데이터 디렉터리 `update-receipts/`에 먼저 기록한 뒤 서버에 가져오기 요청→알림(`scripts/test_update.py` "결과 알림(영속)").
- [x] UPDATE-018 결과 저장·전달·열람·모델 후속 분석을 구분한다. 검증: 결과 저장(파일)·전달(알림)·열람(`/updates`)을 분리, 모델 호출 없음.
- [x] UPDATE-019 자체 업데이트 후 caller 세션이 사라져도 결과를 조회할 수 있게 한다. 검증: `/updates`가 결과 파일을 직접 읽어 요청 세션과 무관하게 조회(`scripts/test_update.py`).
- [x] UPDATE-020 릴리스·배포·설치는 명시적 승인과 타깃 검증 하에 수행한다. 검증: 설치·적용은 명시적 CLI 명령과 서명된 manifest·대상 경로 검증에서만, 자동 발행·배포 경로 없음.
- [ ] UPDATE-021 미완료 artifact 업로드는 공개 manifest에 넣지 않고 manifest를 마지막에 교체한다.
- [x] UPDATE-022 재시도 시 원격 manifest·artifact hash·대상 설치 receipt를 조회하고 이미 완료한 단계를 반복하지 않는다. 검증: 같은 artifact로 이미 실행 중이면 "already"(재시작 없음), 검증된 다운로드·release 디렉터리 재사용(`scripts/test_update.py` "재시도는 아무것도 반복하지 않음").
- [ ] UPDATE-023 candidate/stable 승격과 release rollback은 동일 hash 참조 변경으로 처리하고 바이너리를 재생성하지 않는다.
- [x] UPDATE-024 서버가 종료된 동안에도 안전하게 교체·검증·복구할 소유 실행자를 OS 서비스 관리자나 일시적인 updater로 정한다. 별도 상주 업데이트 데몬은 만들지 않는다. 검증: 서버 밖의 일시적 updater(CLI)가 정지·교체·검증·복구를 소유, 서비스 관리자(process/systemd-user) 선택(RULEBOOK §16).
- [ ] UPDATE-025 설치 소유자·update lock·허용 경로를 검증해 PC 앱과 서버 자동 업데이트가 서로의 파일을 덮어쓰지 않게 한다.
- [x] UPDATE-026 새 버전의 쓰기 허용 전 migration과 기본 readiness를 검사하고, 쓰기 허용 뒤 실패하면 과거 snapshot으로 자동 덮어쓰지 않는다. 검증: 쓰기 허용 전 snapshot 복사본에서 새 버전 `migrate-check`·무결성 검사, 실패하면 서비스를 건드리지 않음. 전환 뒤 실패는 새 쓰기가 있으면 snapshot으로 덮어쓰지 않음(`Recovery` 판단 단위 시험, `scripts/test_update.py`).
- [x] UPDATE-027 추가 필드/테이블 같은 호환 migration을 우선하고 파괴적 schema 정리는 복구 보존 기간 뒤 별도 승인으로 수행한다. 검증: migration은 뒤에 추가만(`store::tests::migrations_are_append_only`, RULEBOOK §10), 파괴적 정리 경로 없음.
- [ ] UPDATE-028 candidate/stable·부분 실패·이미 발행됨·이미 적용됨·동시 update를 disposable 설치에서 검증한다.

## 29. 기존 데이터 마이그레이션

결정(2026-11-13, 사용자): 이전 제품 대화 가져오기 기능(`grove import`)을 제거했다. 아래 MIG 항목의 가져오기 구현·시험은 더 이상 제품에 없으며, 이미 가져온 대화가 있다면 일반 대화로 남는다(`import_map` 표는 배포된 migration이라 유지). 저장소의 문서·코드·주석에서 이전 제품·엔진 이름을 쓰지 않는다(AGENTS.md 표기 규칙, 법적 고지 `assets/licenses/`만 예외).

- [x] MIG-001 기존 이전 서버·기존 엔진·adapter journal의 데이터 위치와 schema를 read-only로 조사한다. 검증: 읽기 전용 조사(자격증명·pgdata 미열람, 내용 미출력), 대화 파일 version 2 형식·항목 종류·개수 전수 집계(`migration/import-survey.md`).
- [ ] MIG-002 대화·모델 context·프로젝트·worktree·첨부파일·설정·사용량·계정 참조를 분류한다.
- [ ] MIG-003 스킬·에이전트·workflow·hook·MCP·예약·메모리의 이전 대상을 확정한다.
- [x] MIG-004 dry-run으로 이전 가능·충돌·미지원 항목을 표시한다. 검증: `grove import(삭제됨) --dry-run`이 가져올 수 있음·실패·결과 불명·잘린 기록·새 프로젝트·없는 경로·옮기지 않는 항목을 DB 변경 없이 보고(`tests/import.rs`, 실데이터 945개 dry-run).
- [x] MIG-005 기존 세션 ID와 새 ID를 영속 매핑한다. 검증: `import_map(source, source_id) → session_id` 영속 매핑을 대화 저장과 같은 transaction에 기록(`tests/import.rs`).
- [ ] MIG-006 중복된 이전 서버 표시 기록과 기존 엔진 원본 기록을 출처·ID·시간 기준으로 정규화한다.
- [ ] MIG-007 표현만 다른 동일 데이터는 충돌로 취급하지 않는다.
- [x] MIG-008 복구 불가능한 tool/result 짝·압축 구간·누락 첨부를 명확히 표시한다. 검증: 도구 호출(표시 텍스트뿐)·압축(요약문 없음)·잘린 기록·결과 불명을 대화 맨 앞 안내와 항목별 표시로 명시, 모델 입력에서 제외(`tests/import.rs`, `web/e2e/import.spec.ts`).
- [x] MIG-009 비밀정보는 승인된 안전 경로로 이전하거나 재로그인을 요구한다. 검증: 계정·API 키·OAuth는 옮기지 않고 보고서에 재로그인 필요로 표시(`tests/import.rs` dry-run 보고서).
- [x] MIG-010 개인/stock 프로필과 별도 서비스의 인증정보를 자동 가져오지 않는다. 검증: provider 계정·외부 서비스 인증 파일을 읽지도 가져오지도 않음(`migration/import-survey.md`, importer는 sessions 디렉터리만 읽음).
- [x] MIG-011 원본 파일을 변경하지 않고 새 데이터 디렉터리에 import한다. 검증: 원본은 읽기만 하고 서버와 같은 데이터 디렉터리 잠금으로 새 데이터 디렉터리에만 기록, 실행 전후 원본 파일 hash 동일(`tests/import.rs`).
- [x] MIG-012 중단·재실행 가능한 migration checkpoint와 중복 방지를 구현한다. 검증: 대화 단위 transaction + `import_map`으로 중단·실패 후 재실행 시 나머지만 시도, 재실행 시 `already_imported`, 원본 변경 시 덮어쓰지 않고 `changed_since_import`(`tests/import.rs`, 실데이터 재실행 945개 건너뜀).
- [x] MIG-013 개수·내용 hash·참조 무결성·표본 표시를 원본과 비교한다. 검증: 대화마다 원본 정규화 (role, content)와 DB 되읽기의 개수·hash를 같은 transaction에서 비교, 불일치 시 롤백, 표본 표시는 e2e로 확인(`tests/import.rs`, `web/e2e/import.spec.ts`, 실데이터 945개 모두 일치).
- [x] MIG-014 imported 대화의 열람과 실제 모델 대화 재개를 별도로 검증한다. 검증: 열람(메시지·원본 시각·표시)과 재개(후속 요청의 모델 입력이 user/assistant 텍스트만)를 따로 시험(`tests/import.rs`, `web/e2e/import.spec.ts`).
- [x] MIG-015 이전 중 실행 중이던 작업은 결과 불명/중단으로 옮기고 재실행하지 않는다. 검증: 실행 중 도구·활성 턴은 `interrupted`로 옮기고 도구 호출·턴 행을 만들지 않아 재실행 없음(`tests/import.rs`, e2e 도구 호출 0건).
- [ ] MIG-016 이관 후 구버전으로 돌아갈 때 새 대화의 보존·내보내기 정책을 정한다.
- [x] MIG-017 사용자 확인 전 원본 데이터·백업·기존 설치를 삭제하지 않는다. 검증: importer에는 원본·백업·기존 설치 삭제 경로가 없고 원본 hash 불변(`tests/import.rs`, `migration/import-survey.md`).

## 30. 성능·빌드 기준선과 목표

현재 빌드 약 20분은 사용자 관찰값이다. 어떤 타깃·cache 조건·검증/업로드 포함 시간인지는 아직 확정하지 않았다.
Rust가 전체 빌드나 모델 응답 시간을 자동으로 줄인다고 가정하지 않는다.

- [ ] PERF-001 기존 20분의 시작/끝·target·머신·cache·네트워크·서명 포함 범위를 확정한다.
- [ ] PERF-002 기존 빌드 단계별 wall time·CPU·peak RAM·산출물 크기를 측정한다.
- [x] PERF-003 cold build·warm build·서버 한 파일 수정·UI 한 파일 수정·프로토콜 변경을 각각 측정한다. 검증: `build.py bench`: cold debug 37.9s, 서버 한 파일 4.7s, UI 한 파일 웹 2.3s·서버 0.13s, protocol 2.8+7.7+2.4s(RULEBOOK §15, `dist/perf/build-*.json`).
- [ ] PERF-004 기존 서버와 자식 프로세스 전체의 idle CPU·PSS/RSS·private memory를 측정한다.
- [x] PERF-005 공유 메모리 중복 합산을 피하고 서버·UI·외부 도구 비용을 분리한다. 검증: `scripts/perf.py`가 RSS·PSS·private(USS)를 따로 기록, fixture 모델은 별도 스레드·외부 지연은 따로 뺌, 기존 제품도 PSS·USS로 트리 합산.
- [x] PERF-006 세션 1/10/50개의 idle·active 부하를 비교할 시험을 준비한다. 검증: 대화 1/10/50개 idle(14.0/14.6/16.0MB, CPU 0%)와 동시 턴 1/10개 active 측정(RULEBOOK §15).
- [ ] PERF-007 작은/긴 히스토리·대형 첨부·대형 저장소·다중 클라이언트를 시험한다.
- [x] PERF-008 서버 시작·첫 연결·세션 목록·대화 열기·cancel 응답의 p50/p95를 측정한다. 검증: 시작·첫 연결(health)·대화 목록·대화 열기·취소 p50/p95(RULEBOOK §15).
- [x] PERF-009 외부 모델 지연을 제외한 로컬 처리 시간과 전체 응답 시간을 구분한다. 검증: fixture stream 시간(500ms)을 따로 기록하고 턴 `timing.total_ms`에서 빼 로컬 처리 시간(p50 11ms) 산출.
- [ ] PERF-010 동일한 기록된 provider stream과 도구 fixture로 old/new를 비교한다.
- [ ] PERF-011 Linux x86_64/ARM64와 Windows x64에서 별도 기준선을 확보한다.
- [x] PERF-012 빌드 시간·idle CPU·메모리·동시 세션 목표를 숫자로 확정한다. 검증: 수치 예산 `scripts/perf_budget.json`(실행)과 빌드 예산(RULEBOOK §15). `perf.py --check` 통과.
- [x] PERF-013 장시간 idle·반복 connect/disconnect·세션 생성/종료의 메모리 증가를 확인한다. 검증: 연결/해제·세션 생성/보관 각 200회 반복과 6라운드 장시간 반복: 따로는 일정 수준에서 멈추고, 함께 돌리면 이벤트 보존 한도로 상한(RULEBOOK §15).
- [ ] PERF-014 불필요한 polling·전체 히스토리 직렬화·중복 인덱스·캐시 누수를 제거한다.
- [ ] PERF-015 stream flush·DB batch·UI render 주기를 측정해서 조정한다.
- [x] PERF-016 효율을 위해 승인·영속성·정확성·프로세스 격리를 약화하지 않는다. 검증: 측정·튜닝으로 승인·영속성·격리 동작을 바꾸지 않음(LTO 등 빌드 설정만 비교, 기능 시험 전체 통과 유지).
- [ ] PERF-017 목표 미달은 기능 완료와 구분하고 실제 병목을 profiling한 뒤 수정한다.
- [ ] PERF-018 최종 결과를 동일 하드웨어·입력·cache 조건으로 재현한다.
- [x] PERF-019 core idle·활성 세션당 메모리 증가·UI 메모리·선택 기능 peak를 분리해 수치 예산을 확정한다. 검증: 빈 서버 idle·대화 수별 증가·동시 턴 메모리를 분리해 예산화(RULEBOOK §15). UI 메모리는 브라우저 측정 별도.
- [x] PERF-020 서버 한 파일/UI 한 파일 변경의 warm build와 전체 cold package에 각각 시간·peak RAM 예산을 둔다. 검증: 서버/UI 한 파일 warm·전체 cold package의 시간·peak RAM 예산(RULEBOOK §15).
- [ ] PERF-021 기능 묶음마다 영향받은 성능 예산을 비교하고 초과 이유와 개선 또는 수용 결정을 기록한다.
- [ ] PERF-022 네트워크·모델·서명 서비스 지연은 로컬 build 시간과 분리해 실제 병목이 바뀌었는지 확인한다.
- [ ] PERF-023 Windows/Linux에서 기존 Electron 앱과 Grove PWA의 원격 접속 전용·로컬 서버 사용 시 설치 용량을 따로 비교한다.
- [ ] PERF-024 다운로드 크기·설치 직후·반복 사용 후 cache·업데이트 백업·선택 모델·사용자 데이터를 분리 측정한다.
- [ ] PERF-025 기존 브라우저 사용 시 추가 점유량과 새 브라우저 설치가 필요한 경우의 총 점유량을 함께 보고한다.
- [ ] PERF-026 서버와 UI의 메모리는 설치 용량과 분리 측정하고 브라우저 공유 프로세스 비용을 숨기지 않는다.

## 31. 진단·관측·지원

- [x] OBS-001 구조화 로그에 request/session/turn/tool ID를 연결한다. 검증: HTTP 요청 span `request_id`(기존), 턴 실행 span `turn_id`·`session_id`(`runner::spawn_drive`), 도구 실행 span `tool_call_id`(시작한 턴·요청 span을 부모로 연결, `approvals::spawn_execute`)를 추가했다. 재시도 로그에 turn·session ID, 도구 종료 로그에 tool call·turn ID가 붙는 것을 확인(`tests/integration/obs_logs.rs`).
- [x] OBS-002 기본 로그에 prompt·대화 본문·API 키·토큰·개인 경로를 불필요하게 남기지 않는다. 검증: 로그에는 코드·도구 이름·ID만 남기고 prompt·파일 본문·인증 토큰이 기록되지 않음을 같은 시험에서 확인. 내부 오류는 correlation ID만 남기고(`error.rs`), 파일 로그는 이벤트당 16KiB로 제한(`logging.rs`).
- [x] OBS-003 개발용 상세 로그는 명시적으로 활성화하고 보관 기간을 제한한다. 검증: 기본 info·명시적 `GROVE_LOG=debug/trace`와 잘못된 filter의 info 복귀를 실제 CLI로 확인했다. 파일 로그는 UTC 날짜 변경 또는 2MiB에 회전하고, 마지막 기록 후 7일 지난 slot은 시작 시·회전 시·실행 중 매시간(유휴 포함) 정리한다. 각 2MiB×4·이벤트 16KiB 상한, Unix 비공개 권한·링크 거부·단독 잠금을 유지한다. 위험한 slot은 삭제 전 모두 검사하며 tail 정리는 mtime을 보존한다. logging 단위 10개·CLI/로그/본문 비노출 통합 13개 통과(`src/logging.rs`, `tests/integration/logging.rs`, `tests/integration/cli.rs`, `tests/integration/obs_logs.rs`). stderr/systemd는 외부 로그 관리자의 보관 정책에 따른다.
- [x] OBS-004 CPU·메모리·활성 세션·작업·queue·DB 크기·연결 수를 조회한다. 검증: 소유자 전용 `GET /api/v1/admin/metrics`가 프로세스 RSS·스레드·CPU 시간(Linux `/proc/self`, 다른 OS는 측정 불가 `null`)·활성 세션·실행 중 턴/작업/터미널/예약·모델 호출 대기열(실행·대기)·DB 본파일/WAL 크기·이벤트 구독 수(SSE 연결과 내부 대기 포함)를 상태 변경 없이 보고한다. 유휴·실행 중 수치와 기기 토큰 접근 거부를 확인(`tests/integration/obs_logs.rs::metrics_report_process_work_queue_and_db`, `tests/integration/access.rs`). Windows·macOS 프로세스 수치는 미구현.
- [x] OBS-005 provider 지연·도구 지연·승인 대기·UI 전달 지연을 구분한다. 검증: migration 56과 `runner`의 호출 시작/종료 경계에서 공급자 시간을 누적한다(실행 슬롯 대기 제외·재시도 대기 포함). 기존 승인/도구 구간과 기타 시간을 나눠 합계는 전체 경과 시간과 일치하며 이전 턴·강제 중단의 미확정 구간은 null이다. 취소·재시작 보존, v55 migration과 구버전 fixture를 확인했다. 웹은 보이는 대화의 종료 SSE 수신부터 최종 메시지 조회·React commit까지 단조 시계로 측정해 별도 표시한다(편도 네트워크/오프라인 시간 추정 아님). 중복 pane 공유·200개 상한·재동기화/로그아웃 정리·지연된 메시지 조회 포함·새로고침 후 미측정을 검증했다. Rust 통합 84개·migration 단위 7개·웹 단위 8개·E2E 28개·타입/빌드 통과(`tests/integration/usage.rs`, `tests/integration/turns.rs`, `tests/integration/recovery.rs`, `web/app/state/deliveryTiming.test.ts`, `web/e2e/workspace.spec.ts`, RULEBOOK §40).
- [x] OBS-006 `doctor`는 모델 호출·설치·서비스 변경 없이 상태를 점검한다. 검증: `grove doctor`는 process·API·인증·모델(마지막 연결 확인 결과, 모델 호출 없음)을 단계별로 보고하고 데이터 디렉터리를 만들지 않으며, `--offline`은 서버·migration·키 발급 없이 읽기 전용 검사(ARCH-007·011, DB-015, `tests/integration/cli.rs`·`tests/integration/recovery.rs`·`tests/integration/model_catalog.rs`).
- [x] OBS-007 의존성 없음·미인증·권한 없음·서버 오류·클라이언트 오류를 구분한다. 검증: 공통 오류 형식으로 의존성 없음(`dependency_missing` 424, ARCH-018 `tests/deps.rs`)·미인증 401·권한 없음 403·클라이언트 오류 4xx(`invalid_request` 등)·서버 오류 5xx(correlation ID)를 구분(`tests/integration/http_contract.rs`).
- [x] OBS-008 민감정보를 제거한 진단 묶음은 사용자 요청으로 생성한다. 검증: 소유자 전용 `POST /admin/diagnostics {confirmed:true}`는 버전·OS/arch·schema·자원 수치·상태별 개수만 고정 쿼리로 수집한다. 토큰/키·본문·이름/ID·경로/URL·설정·환경·로그 원문을 읽거나 포함하지 않고 no-store로 반환하며 모델 호출·외부 업로드·파일/이벤트/receipt 저장을 하지 않는다. 화면은 범위 확인→생성→미리 보기→JSON 다운로드·지우기이고 취소/새로고침/닫힘에 자동 생성하지 않는다. 같은 키 재요청은 새 읽기 전용 snapshot이며 오류 후 사용자 재요청을 지원한다. 실제 synthetic 비밀/본문/경로/ID 제외·미인증/기기 권한·확인 없음·로그 포함 요청 거절·비저장을 포함한 Rust 통합 35개·E2E 2개·타입/빌드 통과(`tests/integration/diagnostics.rs`, `tests/integration/access.rs`, `tests/integration/http_contract.rs`, `tests/integration/api.rs`, `web/e2e/diagnostics.spec.ts`, RULEBOOK §41).
- [ ] OBS-009 crash report·telemetry 전송은 opt-in으로 설계한다.
- [ ] OBS-010 리소스 누수·queue 포화·디스크 부족을 사용자에게 정확히 안내한다.

## 32. 테스트·호환성·품질

- [ ] QA-001 기존 회귀 테스트의 구현 모양 검사는 제거하고 사용자 동작 계약으로 옮긴다.
- [ ] QA-002 Rust 단위 테스트·통합 테스트·UI 테스트·플랫폼 E2E의 역할을 구분한다.
- [ ] QA-003 provider fixture는 비밀정보를 제거한 실제 계약 또는 독립 명세로 작성한다.
- [ ] QA-004 정상 대화·stream 오류·tool call·취소·retry·quota를 provider별로 검증한다.
- [ ] QA-005 모든 상태 전이와 금지된 전이를 시험한다.
- [ ] QA-006 request/response·이벤트·binary frame·지원 범위 내 새 제품의 이전 클라이언트 계약을 시험하고, 구제품 클라이언트는 명확히 거절한다.
- [ ] QA-007 재접속·중복 요청·순서 역전·늦은 응답·네트워크 단절을 주입한다.
- [ ] QA-008 DB commit 전후·파일 rename 전후·외부 작업 시작 후 crash를 주입한다.
- [ ] QA-009 승인 거부·만료·중복 응답·권한 철회·owner mismatch를 시험한다.
- [ ] QA-010 셸/PTY/MCP 자식의 orphan·detach·spawn 실패·termination 실패를 시험한다.
- [ ] QA-011 파일 동시 편집·stale revision·worktree 충돌·사용자 dirty tree 보존을 시험한다.
- [ ] QA-012 여러 기기의 draft·설정·승인·세션 상태 충돌을 시험한다.
- [ ] QA-013 대형 입력·잘못된 schema·partial UTF-8·잘못된 JSON·경로 공격을 fuzz/property test한다.
- [ ] QA-014 XSS·SSRF·origin·인증 우회·로그 비밀정보 노출을 시험한다.
- [ ] QA-015 Linux x86_64/ARM64 서버와 Windows x64 서버에서 필수 suite를 실행한다.
- [ ] QA-016 Windows/Linux PC·Android 실제 기기·지원 브라우저에서 핵심 흐름을 검증한다.
- [ ] QA-017 키보드·스크린리더·터치·한국어 입력·화면 크기 회귀를 검사한다.
- [ ] QA-018 신규 설치·기존 업데이트·no-change·active deferral·실패 복구를 각각 시험한다.
- [ ] QA-019 migration fixture의 dry-run·반복 실행·중단 재개·복원을 검증한다.
- [ ] QA-020 실제 provider 유료 smoke는 별도 승인과 예산 하에 수행한다.
- [ ] QA-021 실제 도구 mutation을 old/new 양쪽에서 동시에 재생하지 않는다.
- [ ] QA-022 CI 실패·미실행·환경 blocker를 성공으로 처리하지 않는다.
- [ ] QA-023 서버와 UI 연결 경계·저장과 알림 경계·업데이트와 migration 경계를 통합 검증한다.
- [ ] QA-024 의존성 보안·라이선스·서명·artifact integrity를 릴리스 전에 검증한다.
- [ ] QA-025 FLOW-11~14를 PC/Web과 Android 적응형 화면에서 시험하고 프로젝트 간 요청·파일·승인 오염이 없음을 확인한다.
- [ ] QA-026 기본 에이전트·프롬프트·tool 계약 변경의 실제 비교 근거와 baseline 유지/후보 채택 결정을 릴리스 대상 revision에 연결한다.
- [ ] QA-027 필수 사용자 흐름이 더 짧아졌다는 이유로 에이전트 품질·권한·데이터 복구 회귀를 허용하지 않는다.

## 33. 최종 전환과 완료 기준

- [ ] CUT-001 유지 대상으로 확정한 모든 기능 ID가 구현·테스트·migration 결과와 연결되어 있는지 확인한다.
- [ ] CUT-002 제외/보류 항목은 사용자 결정과 대안을 명시하고 미해결 기능을 숨기지 않는다.
- [ ] CUT-003 새 제품의 모든 유지 흐름이 기존 엔진/이전 서버 런타임·SDK·내부 API·업데이트 없이 동작하고 책임별 모듈만 남았는지 확인한다.
- [ ] CUT-004 PC·Android·Web이 공용 UI와 공용 프로토콜을 사용함을 확인한다.
- [ ] CUT-005 모든 기본 실행 상태·기록의 최종 소유자가 Rust 서버 하나인지 확인한다.
- [ ] CUT-006 성능과 빌드 목표 달성 여부를 같은 조건의 기준선과 비교한다.
- [ ] CUT-007 구버전 백업·복원 명령·설치 경로·데이터 경로를 정확히 확인한다.
- [ ] CUT-008 새 설치를 별도 포트·별도 데이터 경로로 준비하고 기존 서비스는 유지한다.
- [ ] CUT-009 최종 전환 대상 PC/서버·중단 영향·시점을 명시적으로 승인받는다.
- [ ] CUT-010 활성 작업 종료/유예 확인 후 최종 데이터 snapshot과 migration을 수행한다.
- [ ] CUT-011 새 서버로 전환하고 인증·세션 열람·모델 호출·도구 승인·알림을 확인한다.
- [ ] CUT-012 PC·Android·Web을 다시 연결하고 누락 이벤트·draft·설정·첨부파일을 확인한다.
- [ ] CUT-013 실패 시 원본 서비스와 데이터로 복구하고 새 데이터는 별도로 보존한다.
- [ ] CUT-014 성공 후에도 정한 보존 기간 동안 원본·백업을 유지한다.
- [ ] CUT-015 기존 배포 스크립트·서비스·dependency tree 제거는 별도 승인 후 정확한 대상만 처리한다.
- [ ] CUT-016 소스 완료·테스트 완료·artifact 발행·실제 설치·runtime 준비 상태를 각각 보고한다.
- [ ] CUT-017 기본 에이전트·최근 탭·단일 워크스페이스·프로젝트 간 양방향 분할·설정 개선이 모두 필수 흐름 검증을 통과했는지 확인한다.
- [ ] CUT-018 검증되지 않은 품질 변경이 기본 프롬프트·workflow·routing에 섞여 있지 않고 기존 사용자 수정본이 보존됐는지 확인한다.

## 34. 첫 구현 묶음

다음 묶음만 먼저 시작하고, 모든 기능을 한 번에 코드로 생성하지 않는다.
작은 검증 가능한 흐름을 쌓되 최종 전환은 전체 유지 기능이 준비된 뒤 수행한다.

- [ ] START-001 필수/유지/후보 분류와 원본 보존·새 저장소 운영 방식을 정하고, 첫 흐름에 불필요한 후보 구현은 시작하지 않는다.
- [ ] START-002 기존 빌드/메모리 기준선과 새 target별 목표를 확정한다.
- [x] START-003 Rust 서버·SQLite·공용 타입·pane별 대상 모델을 갖춘 웹 UI 최소 골격을 만든다. 검증: Rust 서버·SQLite·`web/app/api/generated.ts`·pane 대상 모델, `tests/integration/ts_bindings.rs`.
- [x] START-004 인증된 연결에서 두 프로젝트의 단일 작업공간·세션을 생성하고 최근 탭 및 좌우/위아래 분할로 열어 저장·복원을 확인한다. 검증: `tests/integration/workspace.rs::two_projects_recent_and_split_survive_restart`, `web/e2e/workspace.spec.ts`.
- [ ] START-005 실제 사용할 계정의 허용된 로그인과 첫 provider streaming 대화를 검증한다. 인증 blocker는 mock 성공으로 대체하지 않는다.
- [x] START-006 파일 읽기와 승인 필요한 제한된 파일 편집 도구를 연결한다. 검증: `tests/integration/turns.rs::read_tool_runs_automatically_and_result_reaches_model`, `approved_edit_applies_once_and_conflicts_if_file_changed`.
- [x] START-007 FLOW-03~06에 따라 거부·중복 접수·연결 끊김·서버 재시작을 주입하고 파일 hash·이벤트·작업 ID로 부작용을 검사한다. 검증: `migration/judge/README.md` FLOW-03~06, `tests/integration/turns.rs`.
- [ ] START-008 Windows/Linux PWA의 분할·터미널·로컬 서버 연결과 Android PWA의 화면 꺼짐/절전 후 푸시·process death·링크 복귀를 먼저 검증한다. 미충족이 확인될 때만 셸 대안을 비교한다.
- [ ] START-009 선택한 구조의 빌드·메모리 비용을 측정하고 후속 기능 구현 전에 병목을 확인한다.
- [ ] START-010 검증된 구조에 P3 이후 상세 기능을 순서대로 연결한다.
- [ ] START-011 기존 대화·첨부·압축 이력의 비식별 fixture를 import해 열람과 모델 context 재개 가능성을 초기에 확인한다.
- [ ] START-012 서버만 수정한 candidate를 한 번 package하고 같은 hash로 시험 설치·실패 복구하는 최소 배포 흐름을 완성한다.
- [ ] START-013 기존 기본 에이전트·workflow baseline을 먼저 확보하고 동등 이식 후 개선 후보만 EVAL 절차로 비교한다.
- [ ] START-014 목적별 설정 메뉴와 적용 범위·저장 실패·편집 대상 고정을 최소 흐름부터 검증한다.

## 35. 큰 기능의 구현 단위 세분화

기존 영역별 ID는 유지하고 아래 하위 ID를 연결한다. 같은 기능을 별도로 두 번 구현하지 않는다.
하위 작업은 계약·구현·해당 테스트를 묶은 독립적인 변경 단위다.
착수 시 한 하위 작업에도 서로 독립적인 사용자 동작이나 복구 경로가 여럿 남으면 같은 방식으로 추가 분해한다.
상위 기능의 후보/선택/제외 분류는 하위 작업에도 그대로 적용하며, 세분화 자체가 기능 추가나 범위 승격은 아니다.

### 35.1 모델 어댑터

상위: MODEL-001~021. 아래 단계를 지원 대상으로 확정한 provider 각각에 적용한다.
Anthropic/OpenAI/Gemini/호환 endpoint의 결과를 각각 기록하고, OpenRouter·DeepSeek·xAI·Groq·Mistral은 공통 구현을 재사용하되 지원 capability 차이는 개별 검증한다.

- [ ] ADAPTER-001 endpoint·header·인증 참조·모델·timeout을 정규화하고 잘못된 설정은 요청 전 거절한다.
- [ ] ADAPTER-002 사용자/assistant/tool 메시지와 이미지/PDF를 provider 요청으로 매핑하고 미지원 입력을 명시적으로 거절한다.
- [ ] ADAPTER-003 HTTP stream framing과 text/reasoning/tool delta 누적기를 분리하고 부분 UTF-8·부분 JSON을 처리한다.
- [ ] ADAPTER-004 tool call ID·이름·인자와 tool result의 대응을 검증하고 여러 병렬 호출의 순서를 보존한다.
- [ ] ADAPTER-005 정상 완료·중단된 stream·서버 오류를 구분해 final/usage/error 이벤트를 한 번 확정한다.
- [ ] ADAPTER-006 timeout·취소·retry·rate limit·계정별 대기열을 구현하고 mutation 이후 replay를 막는다.
- [ ] ADAPTER-007 모델 변경·fallback의 입력 호환성과 옵션 제거/보존을 구현하고 실제 적용 경로를 기록한다.
- [x] ADAPTER-008 provider별 계약 fixture와 승인된 live 시험을 연결하고, 인증·텍스트·tool·이미지 등 capability별 통과/미지원/미검증을 구분한다. 검증: protocol별 계약 fixture와 opt-in live 시험(`tests/integration/real_model.rs`·`tests/integration/real_cli.rs`·`web/e2e/real-model.spec.ts`·`cli-profile.spec.ts`)을 연결하고 capability별 통과/fixture/미지원/미검증 표를 RULEBOOK §20에 둠(Ollama qwen2.5:3b, claude_code haiku, codex_cli gpt-6-luna 통과).

### 35.2 로그인·계정 수명

상위: AUTH-001~010. API 키와 OAuth는 UI가 같아 보여도 서로 다른 실패 경로로 시험한다.

- [ ] LOGIN-001 API 키 생성/교체/삭제 요청과 credential store 기록을 분리하고 저장 실패 시 이전 키를 보존한다.
- [ ] LOGIN-002 OAuth flow ID·state·PKCE·만료 시각·허용 callback을 만들고 소유 기기/사용자에 결합한다.
- [ ] LOGIN-003 callback의 성공·오류·재전송·위조·취소 이후 도착을 판별한다.
- [ ] LOGIN-004 token 저장 후에만 완료를 표시하고 로그인 창/리스너/임시 상태를 정리한다.
- [ ] LOGIN-005 계정 선택·refresh singleflight·token 회전·로그아웃 경합을 처리한다.
- [ ] LOGIN-006 원격 서버 로그인과 모바일 외부 브라우저 복귀를 시험하고 UI·로그에 비밀정보가 없는지 확인한다.

### 35.3 저장과 이벤트 일관성

상위: DB-002~017, RUN-001~020.

- [x] STORE-001 세션·턴·도구·승인의 기본키/외래키·상태 제약과 migration을 정의한다. 검증: `src/store.rs`(PK·FK·CHECK·unique index).
- [x] STORE-002 request key의 첫 접수·동일 재접수·다른 payload 재사용을 구분한다. 검증: `tests/integration/api.rs::idempotency_replay_conflict_and_missing_key`.
- [x] STORE-003 상태 전이와 outbox 기록을 한 transaction으로 수행하고 commit 전 성공 응답을 막는다. 검증: `src/idem.rs::run`(상태·응답·이벤트 한 transaction).
- [x] STORE-004 outbox 읽기·전달·ack·재전달과 client cursor deduplication을 연결한다. 검증: cursor 재생·중복 제거, `tests/integration/api.rs::sse_cursor_replay_without_duplicates`, `web/app/state/events.test.ts`.
- [x] STORE-005 외부 작업 시작/종료 receipt와 DB commit 사이 crash를 주입하고 불확실 작업을 격리한다. 검증: `tests/integration/turns.rs::crash_during_tool_marks_unknown_and_requires_review`, `restart_distinguishes_read_only_from_mutating_calls`.
- [x] STORE-006 blob 임시 기록·최종 rename·DB 참조·실패 정리 순서를 구현한다. 검증: 변경 원문(`src/changes.rs::put_blob`)과 첨부(`src/attachments.rs::upload`)는 내용 hash 경로에 임시 파일→fsync→rename으로 쓴 뒤 DB 참조를 commit한다. DB 실패로 남은 고아·staging 파일은 유예 뒤 같은 DB 잠금 안에서 참조 없음을 다시 확인하고 지우며, 원문이 사라진 참조는 `stored=false`로 표시한다(`src/storage.rs::gc`, `attachments::gc`). Rust `tests/integration/attachments.rs::failed_commit_leaves_only_graced_orphan_and_staging_cleanup_is_owned`, `tests/integration/storage.rs::gc_removes_only_owned_old_blob_staging_and_keeps_referenced_original` 등 storage 15·attachments 6 통과. RULEBOOK "파일 저장 오류"에 순서를 기록했다.
- [x] STORE-007 read/write 경쟁·DB 잠금·disk full·permission 오류를 오류별로 처리한다. 검증: 파일 IO 오류가 공간 부족·읽기 전용·사용 중을 모두 `409 io_failed`/`write_failed`로 뭉개던 것을 `507 storage_full`·`403 read_only_filesystem`·`403 permission_denied`·재시도 가능한 `409 file_busy`로 나누고 모델 도구 쓰기(write·edit·apply_patch)도 같은 코드로 돌려준다(`src/files.rs::io_err`, `src/tools/fs.rs::write_error`). 실패한 원자 쓰기는 원본을 유지하고 임시 파일을 남기지 않는다(권한 없는 폴더로 실제 실패를 유도한 단위 시험). 쓰기 경쟁은 승인 당시 hash 재확인(`conflict`), DB 잠금·busy와 DB disk full·권한은 DB-015·`tests/integration/db_lock.rs`·`tests/integration/recovery.rs`로 처리한다. 단위 3개(Linux ENOSPC·EDQUOT·EROFS·EBUSY OS 번호 포함)·Rust storage/attachments/files/turns 75개 통과. 실제 가득 찬 디스크·Windows 공유 위반은 OS 오류 번호 분류로만 확인했다.
- [x] STORE-008 일관된 snapshot 생성·복원·참조 무결성 검사를 disposable DB에서 검증한다. 검증: `tests/integration/cli.rs::snapshot_and_restore_into_new_directory`.

### 35.4 기본 에이전트와 워크플로우 편집

상위: AGENT-002~005, AGENT-015~016, AGENT-021~026, EVAL-001~014.

- [x] WORKFLOW-001 원본 기본 역할 목록·본문·모델 옵션을 고정 baseline manifest로 구성하고 이름 치환만 별도로 추적한다. 검증: `assets/baseline-manifest.json`(sha256), `definitions::tests::builtins_match_baseline_manifest`.
- [x] WORKFLOW-002 builtin 정의와 사용자 override를 별도 revision으로 저장하고 실제 적용값 계산을 한곳에서 수행한다. 검증: `src/definitions.rs::resolve`(유일한 적용값 계산), `tests/integration/definitions.rs`.
- [x] WORKFLOW-003 목록·선택·본문 조회와 새 역할 생성의 유효성 검사를 구현한다. 검증: `tests/integration/definitions.rs::custom_definitions_lifecycle`.
- [x] WORKFLOW-004 편집 초안·저장·취소·외부 수정 충돌을 구현하고 저장 전 원본을 덮어쓰지 않는다. 검증: `tests/integration/definitions.rs::edit_compare_restore_and_conflict`, 설정 화면 편집 취소.
- [x] WORKFLOW-005 기본값 비교·항목별 복원·전체 복원의 영향 범위 확인을 구현한다. 검증: `tests/integration/definitions.rs::edit_compare_restore_and_conflict`, `web/e2e/workspace.spec.ts` 복원.
- [x] WORKFLOW-006 workflow 활성화·전환·삭제 시 활성 턴과 다음 턴에 적용되는 정의를 고정한다. 검증: RULEBOOK "워크플로 적용 시점"에 계약을 정했다. 요청은 접수 때 워크플로 snapshot을 고정해 실행 중 수정·전환·비활성화·삭제가 적용되지 않는다. 이미 그 워크플로를 고른 대화는 비활성화 뒤에도 다음 요청에 꺼진 워크플로를 계속 적용하던 결함을 고쳐, 선택은 유지(다시 켜면 복원)하되 요청은 기본 워크플로로 고정하고 `disabled_selection`을 남긴다. 화면은 선택 목록에 "꺼짐 · 다음 요청은 기본 워크플로우", 실행 중 표시에 "(꺼진 … 대신)"을 보여 준다. 삭제하면 선택을 비워 다음 요청부터 기본이다. Rust turns 34(`disabled_or_deleted_workflow_never_changes_active_turn_and_next_turn_uses_default`)·definitions 3·타입/빌드·선택 E2E 27개(`web/e2e/effort.spec.ts`, `workspace.spec.ts`) 통과.
- [x] WORKFLOW-007 spawn·진행·질문·완료·실패·취소 이벤트를 역할/부모 ID에 연결해 표시한다. 검증: 자식 작업 이벤트(`agent_run.changed`)는 역할(`agent_id`)·부모 대화·부모 턴·자식 대화 ID를 싣고 부모 대화로 발행된다. 이전에는 생성·종료 때만 발행해 자식이 승인·질문을 기다려도 부모 목록이 "진행 중"으로만 보였다. 자식 턴의 상태 전이마다 부모에도 알리고 `turn_status`가 질문만 기다리면 `awaiting_input`으로 계산되게 했다(`src/agents.rs::on_turn_changed`). 부모 패널은 시작 대기·승인 대기·답변 대기를 표시하고 사용자 확인이 필요한 수를 요약한다. 종료는 완료·실패·취소·중단으로 표시한다. Rust agents 6(`child_question_and_completion_reach_parent_with_role_and_parent_ids`)·questions 4·단위 2(`web/app/components/AgentRunsPanel.test.ts`)·타입/빌드·선택 E2E 26개 통과. 자식 질문 대기의 브라우저 표시는 단위 시험으로만 확인했다.
- [ ] WORKFLOW-008 동등 이식의 회귀 시험과 프롬프트 개선의 실제 비교 시험을 분리하고 사용자 override 보존까지 검증한다.

### 35.5 최근 탭

상위: RECENT-001~009, SESSION-003~006.

- [x] RECENCY-001 최근 항목의 host/project/resource 종류·ID와 접근 시각을 정의한다. 검증: `src/workspace.rs::RecentItem`(kind·project·resource·접근 시각).
- [x] RECENCY-002 동일 항목 재열기·핀·핀 해제·정렬·페이지 경계를 구현하고 중복 항목을 만들지 않는다. 검증: `tests/integration/workspace.rs::two_projects_recent_and_split_survive_restart`, `recent_pagination_offsets`.
- [x] RECENCY-003 실행/승인 대기/읽지 않음 필터를 서버 상태와 연결하고 재접속 후 재계산한다. 검증: `tests/integration/workspace.rs::recent_status_reflects_archived_and_hidden`(서버 상태 계산).
- [x] RECENCY-004 대화 anchor·파일 cursor·스크롤·초안 복원 상태를 자원 ID별로 저장한다. 검증: 대화 읽기 위치(anchor seq·offset·timeline revision)는 탭별(`sessionStorage`)과 대화 ID별(`localStorage`, 최근 200개, 이전 탭 저장소 값도 읽음)로, 파일 선택·스크롤·편집 사본은 프로젝트·경로·사본별(`grove.file.*`), 초안은 서버 resource key와 기기 사본으로 저장한다. 이전에는 대화별 위치가 `sessionStorage`에만 있어 앱 종료 뒤 사라졌다. 메시지 본문은 저장하지 않으며 직접 로그아웃하면 `grove.scroll.*`도 다른 기기 사본과 함께 지운다. 단위 7개(`web/app/state/scrollPosition.test.ts`, `cleanup.test.ts`).
- [x] RECENCY-005 기기별 draft revision·충돌 표시·사본 보존·사용자 선택을 구현한다. 검증: `tests/integration/workspace.rs::drafts_conflict_instead_of_silent_overwrite`, e2e 초안 충돌.
- [x] RECENCY-006 최근 항목 제거와 실제 자원 삭제를 분리하고 삭제·권한 상실·오프라인 자원을 표시한다. 검증: 상태 계산 archived·missing·project_unavailable, `tests/integration/workspace.rs::recent_status_reflects_archived_and_hidden`.
- [x] RECENCY-007 앱 종료·서버 재시작·폰 process death 후 복원과 대량 목록 검색/정렬 지연을 검증한다. 검증: 탭 저장소 없이 기기 저장소만 남긴 새 브라우저 창(앱 종료·process death 모사)에서 배치·대화의 마지막 읽던 위치를 복원하고, 로그아웃하면 위치 사본을 지운다(`web/e2e/scroll.spec.ts`). 서버 재시작 뒤 최근 항목·분할 배치 유지는 `tests/integration/workspace.rs::two_projects_recent_and_split_survive_restart`, 미반영 배치·초안 복원은 `layout-resume`·`draft-resume` E2E. 최근 항목 5,000개(파일 4,000·대화 1,000)의 활동순 정렬·검색·시간 범위·읽지 않음 필터·마지막 페이지가 정확하며 Linux debug 빌드 응답이 52~60ms였다(`large_recent_list_search_sort_and_window_stay_correct_and_bounded`, 5초 회귀 상한). Rust workspace 7개·선택 E2E 15개 통과. 실제 Android/iOS 기기의 process death는 미검증이다.

### 35.6 프로젝트 간 분할 화면

상위: LAYOUT-001~014, PROJECT-004~006.

- [x] PANE-001 split tree node의 방향·비율·child와 leaf pane의 tab 목록·활성 tab을 정의한다. 검증: `web/app/state/layout.ts`, `layout.test.ts`, 서버 검증 `src/workspace.rs::validate_layout`.
- [x] PANE-002 각 tab의 host/project/workspace/resource 바인딩을 불변 실행 대상으로 정의한다. 검증: `layout.test.ts`, `tests/integration/workspace.rs::layout_validation_and_conflict`.
- [x] PANE-003 좌우/위아래 생성·방향 변경·비율 변경·최소 크기 제한을 구현한다. 검증: `layout.test.ts`(분할·방향·비율·최대 pane).
- [x] PANE-004 다른 프로젝트 탭의 이동·drag/drop·새 분할과 키보드/메뉴 대안을 구현한다. 검증: LAYOUT-004와 같은 `placeTab`/`openAtEdge`를 사용한다. 탭은 자기 `project_id`/`resource_id`를 그대로 가지고 이동하므로 다른 프로젝트 pane으로 옮겨도 요청 대상 프로젝트가 바뀌지 않는다(`layout.test.ts` 프로젝트 A/B 이동, `web/e2e/pane-dnd.spec.ts`).
- [x] PANE-005 닫기·합치기·전체 보기·복원 시 tab 유실을 막고 서버 작업은 유지한다. 검증: `layout.test.ts`(pane 닫기 시 tab 합침), e2e 탭 닫기 후 세션 유지.
- [x] PANE-006 포커스·입력·shortcut·clipboard·승인 버튼의 대상을 pane에 결합한다. 검증: 단축키(Escape 전체 보기 해제, Alt+Shift+←/→ 탭 순서)·붙여넣기 첨부·복사·승인 버튼은 모두 pane 안 요소에 결합돼 있고 전역 keydown/paste 처리기는 없다. pointer뿐 아니라 키보드 포커스 진입도 현재 pane으로 반영해, Tab으로 다른 pane 입력창에 들어간 뒤 사이드바에서 연 항목이 그 pane에 열리도록 고쳤다(숨긴 pane은 포커스를 가져가지 않음). 승인 버튼은 그 탭의 고정 세션만 대상으로 한다(기존 공유 대화 회귀). 선택 E2E `web/e2e/pane-focus.spec.ts`(키보드 포커스·입력·붙여넣기 첨부·열기 대상이 다른 프로젝트 pane과 섞이지 않음)와 pane·공유 대화·작업 공간 회귀 47개 통과.
- [x] PANE-007 같은 세션을 중복 표시할 때 구독을 공유하고 각 viewer 해제의 참조 수를 관리한다. 검증: 이벤트 연결은 표시 중인 세션 집합으로 하나만 쓰고(LAYOUT-013), 조회 cache는 key별 viewer 집합으로 한 요청을 공유한다. 마지막 viewer가 닫힌 key는 이후 이벤트·재동기화에서 다시 읽지 않고 stale로 표시했다가 다시 열 때 한 번만 읽는다(이전에는 닫힌 대화도 이벤트마다 계속 재조회). 구독자 없는 항목은 200개까지만 보관하고, 버린 항목을 늦게 끝난 조회가 되살리던 결함을 고쳤다. 단위 3개(`web/app/state/store.test.ts`)·작업 공간/pane E2E 47개 통과.
- [x] PANE-008 배치 직렬화·schema version·복원·누락 자원 fallback을 구현한다. 검증: `schema: 1` 배치를 클라이언트 `isValid`와 서버 `validate_layout`이 같은 규칙으로 검증하고, 기기 사본은 `format: 1`·revision·보류 요청을 검증해 손상·미지원 사본은 복원하지 않는다(`layoutPersistence.test.ts` 12개, `tests/integration/workspace.rs` 5개). 없는 프로젝트·자원 탭은 지우지 않고 오류로 표시하며 다른 대상으로 보내지 않는다(`markMissing`, `web/e2e/resource-restore.spec.ts`, `layout-resume.spec.ts`).
- [x] PANE-009 모바일 단일 pane 표시와 넓은 화면 분할을 전환하며 가려진 pane 상태를 보존한다. 검증: `layout.test.ts::mobileView`, `web/e2e/mobile.spec.ts`.
- [ ] PANE-010 A/B 프로젝트·다른 호스트·같은 세션 조합에서 포커스 이동 중 늦은 응답·승인·파일 변경이 원래 대상에만 반영되는지 검증한다.

### 35.7 설정 검색·편집·적용

상위: SETTINGS-001~025.

- [ ] CONFIG-001 설정 registry에 메뉴·label·검색어·자료형·기본값·범위·validation·재시작 필요 여부를 정의한다.
- [ ] CONFIG-002 기기/서버/프로젝트/세션 override의 우선순위를 계산하고 원본값과 실제 적용값을 함께 제공한다.
- [ ] CONFIG-003 목적별 5개 메뉴·검색 결과·항목 직접 이동·고급 항목 펼침을 구현한다.
- [ ] CONFIG-004 편집 초안·변경 있음·저장 중·저장 성공·실패·충돌 상태를 구현한다.
- [ ] CONFIG-005 범위/대상 revision을 저장 요청에 고정하고 pane 전환으로 저장 대상이 바뀌지 않게 한다.
- [ ] CONFIG-006 항목/영역 기본값 복원과 override 제거를 구분하고 변경될 값과 범위를 확인한다.
- [ ] CONFIG-007 저장 성공 후 runtime 적용 완료/다음 턴 적용/재시작 필요를 구분한다.
- [ ] CONFIG-008 잘못된 값·네트워크 실패·동시 편집·서버 재시작·미지원 옵션의 UI/서버 일관성을 검증한다.

### 35.8 파일 편집·patch·변경 복구

상위: TOOL-020~023, FILEUI-003~004, GIT-011~014.

- [x] PATCH-001 경로 해석·소유권·현재 revision 검사를 편집 직전에 수행한다. 검증: 실행 직전 경로 재해석·hash 검사, `tools::fs::tests::edit_requires_unique_match_and_preserves_permissions`, mutation M6·M7.
- [ ] PATCH-002 텍스트 치환과 patch parsing을 분리하고 유일 context·hunk 순서·잘못된 patch를 검증한다.
- [ ] PATCH-003 add/update/delete/move별 사전 조건과 개행·인코딩·permission 보존을 구현한다.
- [ ] PATCH-004 atomic write와 여러 파일의 부분 성공 receipt를 구현하고 적용되지 않은 변경을 성공으로 표시하지 않는다.
- [ ] PATCH-005 변경 전후 snapshot·revision·diff를 턴과 연결한다.
- [ ] PATCH-006 파일/턴별 undo·redo·review를 구현하고 이후 사용자 수정이 있으면 충돌로 처리한다.
- [ ] PATCH-007 대형 파일·binary 거부·symlink·Windows 잠금·동시 수정·저장 중 crash를 disposable 파일에서 검증한다.

### 35.9 코드 구조 검색

상위: TOOL-016~019.

- [ ] GRAPH-001 유지 대상으로 확정한 언어별 parser·문법 버전·지원 관계를 capability로 정의한다.
- [ ] GRAPH-002 symbol ID·파일 범위·선언·export를 추출하고 syntax error 파일의 부분 결과 정책을 정한다.
- [ ] GRAPH-003 import·reference·caller/callee 연결을 언어별로 구현하며 미해결 관계를 확정 관계와 구분한다.
- [ ] GRAPH-004 outline·symbol 검색·정의·참조·impact API의 정렬·pagination·결과 제한을 구현한다.
- [ ] GRAPH-005 파일 생성/수정/이동/삭제 시 증분 인덱스를 갱신하고 오래된 결과를 무효화한다.
- [ ] GRAPH-006 언어별 독립 fixture로 정확도를 확인하고 대형 저장소의 메모리·취소·index 복구를 검증한다.

### 35.10 셸·프로세스·터미널

상위: EXEC-001~013, TERM-001~008, SEC-014~017.

- [ ] PROCESS-001 셸 종류·argv·cwd·허용 환경을 확정하고 spawn 결과와 job 소유권을 연결한다.
- [ ] PROCESS-002 Linux process containment와 Windows Job Object/ConPTY를 플랫폼 구현으로 나눈다.
- [ ] PROCESS-003 stdout/stderr의 읽기·buffer 한도·로그 파일·부분 읽기 cursor를 구현한다.
- [ ] PROCESS-004 foreground hold·background 전환·wait·사용자 입력 interruption을 상태 전이로 구현한다.
- [ ] PROCESS-005 cancel·timeout·normal exit·spawn 실패·kill 실패를 구분하고 자식 트리 정리를 검증한다.
- [ ] PROCESS-006 PTY 입력·control key·resize·Unicode·scrollback snapshot을 구현한다.
- [ ] PROCESS-007 terminal viewer 재접속과 실제 프로세스 생존을 구분하고 재시작 시 명령을 자동 재실행하지 않는다.
- [ ] PROCESS-008 pipe 포화·대량 출력·detach 자식·부모 사망·다른 세션 PID를 disposable 환경에서 검증한다.

### 35.11 MCP 연결과 도구 수명

상위: RESOURCE-001~009.

- [x] MCP-001 서버 설정의 transport·실행 인자·endpoint·secret 참조를 검증하고 연결 전에 저장 상태를 구분한다. 검증: `stdio`·`http`·`sse` tagged 설정의 실행 파일/인자·URL·timeout·환경변수/헤더 secret 참조를 검사하고, 미지원 transport·원문 env/headers·내장 URL 자격증명/query/fragment·예약/중복 헤더·없는 secret을 거절한다. 정규화 후 idempotency hash를 계산하고 저장 설정·사용 여부와 `disabled`/`disconnected` 상태를 분리한다(`tests/mcp.rs`, RULEBOOK §39).
- [x] MCP-002 stdio spawn 또는 HTTP 연결·초기화·capability handshake를 구현한다. 검증: `POST /mcp/servers/{id}/check {expected_revision,confirmed}`가 부작용 전 receipt를 저장하고 일회성 연결에서 version 협상(2025-06-18·2025-03-26·2024-11-05)·initialize/initialized·tools capability와 목록을 확인한다. `ping`만 답하고 선언하지 않은 client 기능은 거절한다. 같은 키 재접수·종료·timeout·crash·크기 제한·최종 저장 실패/재시작의 중단 확정을 검증했다(`tests/mcp_connect.rs`, 화면 확인·실제 응답 유실·열린 상세 갱신은 `web/e2e/mcp-settings.spec.ts`). 원격 namespace를 provider의 직접 도구 이름으로 등록하지 않고 MCP-003·004·007의 고정 gateway로 조회·실행한다.
- [x] MCP-003 도구 목록·namespace·schema version·변경 알림을 registry에 반영한다. 검증: RESOURCE-007과 같은 구현. 확인된 목록을 영속 registry로 사용하고 설정 revision·정규화 metadata hash를 승인 precondition으로 결합한다. per-call handshake·새 목록 대조·변경 알림으로 stale 목록을 무효화하며, schema는 깊이/노드 예산 안에서 형태를 검사하고 `$ref`를 가져오지 않는다. 잘못된 required/properties 등의 형태·깊이 과다·중복 도구·순환 cursor를 거절한다. 사용 가능한 registry가 없으면 모델 요청에 MCP 도구 정의를 추가하지 않는다(`src/mcp/client.rs`, `src/mcp/execute.rs`, `src/runner.rs`, `tests/mcp_connect.rs`).
- [x] MCP-004 도구 요청·진행·결과·오류·취소·timeout을 공통 실행 루프에 연결한다. 검증: 기존 `tool_calls`·receipt·권한·프로젝트 guard·결과/복구 흐름을 사용한다. UUID progressToken을 요청하고 그 요청의 증가하는 숫자만 받아 최대 4Hz로 영속 상태/outbox에 기록한다. 자유문구는 저장/로그/모델 이력에 넣지 않는다. UI는 목록 전체 재조회 없이 해당 대화만 갱신하고 새로고침에는 저장 상태로 복원하며, 종료/재동기화/로그아웃에는 live 진행을 정리한다. 취소는 원래 RPC ID를 사용하고 initialize는 취소하지 않는다. 늦은 진행/응답·진행 저장 실패·진행 flood·stdio 초기화 전 파일 부작용을 시험해 unknown/재실행 금지와 hard timeout을 확인했다. Rust 통합 27개·token 단위 1개·웹 단위 4개·E2E 33개·타입/빌드 통과(`tests/mcp_connect.rs`, `src/mcp/client.rs::tests`, `web/app/state/store.test.ts`, `web/e2e/mcp-settings.spec.ts`, RULEBOOK §39).
- [ ] MCP-005 인증 필요 상태·OAuth·refresh·취소·로그아웃을 LOGIN 계약과 연결한다.
- [x] MCP-006 연결 실패·프로세스 crash·재연결·disable·세션 종료 시 pending 요청과 자원을 정리한다. 검증: 장기 연결 대신 검사·호출마다 새 연결을 열고 항상 닫는 수명으로 구현했다. pending 요청에는 cancellation을 시도하고 프로세스·HTTP 세션을 정리한다. 실행 중 설정/secret 교체·삭제는 거절하고, 승인 대기 중 disable·설정/실행 위치/metadata 변경은 실행 전에 다시 거절한다. 재시작·실제 응답 유실 뒤 같은 receipt를 재실행하지 않으며 결과 불명은 검토 전 차단한다(`tests/mcp_connect.rs`).
- [x] MCP-007 악성/잘못된 schema·동명 도구·거부된 호출·늦은 응답을 시험하고 정책 우회가 없는지 확인한다. 검증: malformed/과도하게 깊은 schema·중복 이름·서버별 동명 도구·틀린 응답 ID·서버 오류·cross-origin endpoint·redirect·readOnlyHint를 이용한 read-only/deny 우회·대기 중 disable/schema 변경·목록 변경 알림을 시험했다. 실제 부작용 뒤 응답 stream을 끊는 시나리오는 `unknown`·재실행 금지로 검증하고, 취소 뒤 확정되지 않은 응답을 성공으로 처리하지 않는다. 공통 승인/정책 회귀와 실제 화면의 대상/인자·거부/이번만 승인을 함께 확인했다(`tests/mcp_connect.rs`, `web/e2e/mcp-settings.spec.ts`). schema 입력값의 최종 검증은 MCP 서버 책임이며 Grove는 외부 schema를 실행하거나 권한 근거로 쓰지 않는다.

### 35.12 예약·원격 완료 감시

상위: AUTO-001~007, EXEC-014~017.

- [x] SCHEDULE-001 예약 규칙·시간대·owner·프로젝트·모델·실행 한도를 입력 계약으로 정의한다. 검증: AUTO-001·005와 같은 구현. 규칙(once·interval·daily)·고정 offset 시간대·owner·프로젝트·모델·허용 도구·token 한도·반복 한도를 입력 계약으로 검증한다(`tests/integration/schedules.rs::crud_validation_pause_resume_delete`, RULEBOOK §12).
- [x] SCHEDULE-002 다음 실행 시각·DST·놓친 실행 정책과 중복 접수 방지를 구현한다. 검증: AUTO-003·004와 같은 구현. 다음 실행 시각·DST 재저장·놓친 실행 missed·`UNIQUE(schedule_id, planned_at)` 중복 접수 방지(`schedules::tests::decide_covers_missed_overlap_and_clock_jumps`).
- [x] SCHEDULE-003 pause/resume/run-once/update/delete의 활성 실행 영향과 revision 충돌을 처리한다. 검증: AUTO-001·002·009와 같은 구현. pause/resume/run-once/update/delete의 revision 충돌과 진행 중 실행 overlap 409, 연속 실패 정지 재개 초기화(`tests/integration/schedules.rs`).
- [x] SCHEDULE-004 승인 대기·overlap·retry·서버 재시작의 상태 전이를 구현한다. 검증: AUTO-004·006·007과 같은 구현. 승인 대기 wait/fail, overlap skipped, 실패 backoff, 재시작 시 실행 중 턴 interrupted·자동 재실행 없음(`approval_policy_overlap_allowed_tools_and_budget`, `restart_interrupts_running_without_replay_and_records_missed`).
- [x] SCHEDULE-005 원격 job의 정확한 URL·job ID·허용 상태·timeout·감시 취소를 구현한다. 검증: 정확한 URL·상태 위치(job 상태)·성공/실패 허용 값·확인 간격·감시 시간·감시 취소를 EXEC-014~017과 같은 구현으로 제공한다(RULEBOOK §33).
- [x] SCHEDULE-006 완료/실패/결과 불명 receipt와 알림 저장을 연결하고 모델 후속 호출을 별도 정책으로 둔다. 검증: AUTO-011·012와 원격 감시(§33). 예약 실행 종료와 원격 감시 종료는 알림·note로 저장하고 모델을 다시 부르지 않으며, 결과 불명은 interrupted·timed_out으로 남긴다(`once_fires_exactly_once_and_leaves_persistent_notification`, `tests/integration/remote_watches.rs`).
- [x] SCHEDULE-007 고정 시계 시험과 실제 짧은 주기 실행을 병행해 시계 변경·중복 기동·복구·감시 취소를 검증한다. 검증: 고정 시계 단위 시험(시계 역행·도약·놓친 실행)과 100ms 실제 주기 통합 시험을 함께 쓴다. 같은 데이터 디렉터리의 두 번째 서버 시작은 잠금으로 거부되고 예약은 한 번만 실행된다(`duplicate_server_start_is_refused_and_schedule_fires_once`). 재시작 복구·원격 감시 취소는 `restart_interrupts_running_without_replay_and_records_missed`·`cancel_stops_only_watching_and_failure_value_fails`.

### 35.13 음성 재생

상위: AUDIO-006·007·010·011·013·014, PC-012.

- [ ] VOICE-005 TTS voice/속도·stream 재생·stop·새 입력 때 이전 재생 정리를 구현한다.
- [ ] VOICE-006 로컬 TTS 모델 다운로드·hash·로드·선택 backend·미사용 unload를 선택 기능으로 구현한다.
- [ ] VOICE-007 실제 지원 기기에서 재생 제한·전화/오디오 중단·background 복귀·네트워크 단절·장시간 재생 자원 해제를 시험한다.

### 35.14 데이터 import·업데이트·복구

상위: MIG-001~017, UPDATE-001~028.

- [ ] TRANSFER-001 고정 원본 형식별 parser와 정규화 모델을 분리하고 모르는 schema는 dry-run에서 명시한다.
- [ ] TRANSFER-002 ID 매핑·중복 판정·참조 연결·미지원 항목 표시를 구현한다.
- [ ] TRANSFER-003 첨부파일 복사·hash·DB import·checkpoint를 연결하고 중단 후 이어 실행한다.
- [ ] TRANSFER-004 메시지 개수/hash·tool 짝·context 재개·검색 인덱스를 원본 fixture와 비교한다.
- [ ] TRANSFER-005 update manifest·서명·hash·protocol/schema·대상 설치 소유자를 검사한다.
- [ ] TRANSFER-006 candidate 준비·update lock·idle 대기·서비스 교체를 각 재진입 가능한 상태로 구현한다.
- [ ] TRANSFER-007 migration·readiness 검사 후 새 쓰기를 허용하고 이전 snapshot 복원의 허용 시점을 구분한다.
- [ ] TRANSFER-008 적용 실패·중간 재부팅·중복 update·disk full·새 버전 쓰기 이후 실패를 disposable 설치에서 검증한다.

### 35.15 남은 복합 기능의 착수 전 분해

아래는 구현 자체가 아니라 누락 없는 세분화 작업이다. 후보 기능은 승격된 뒤에만 상세 구현을 시작한다.

- [ ] DECOMP-001 Git/forge의 조회·stage·commit·branch·worktree·PR·CI를 독립 operation과 승인/충돌/복구 테스트 단위로 연결한다.
- [ ] DECOMP-002 UI/파일 기능을 목록·조회·생성·편집·이동·삭제·복원·권한별로 분리하고 실제 지원 operation만 계획에 남긴다.
- [ ] DECOMP-003 브라우저/컴퓨터 자동화의 조회·탐색·입력·capture·handoff를 분리하고 각 OS 권한/중단 시험을 연결한다.
- [ ] DECOMP-004 Office는 파일 형식별 읽기·생성·변환·미지원 요소 보존을 나누고 원본/결과 fixture를 대응시킨다.
- [ ] DECOMP-005 media는 provider별 인증·job 제출·진행·결과 다운로드·취소 가능 범위·과금 시험을 분리한다.
- [ ] DECOMP-006 connector·채널·외부 CLI를 유지하면 실제 노출 operation별 계약·권한·retry·재시작 시험을 추가한다.
- [ ] DECOMP-007 PDF/OCR·이미지·binary 읽기는 형식·페이지/범위·크기 제한·손상 파일별 하위 작업과 fixture를 연결한다.
- [ ] DECOMP-008 기능 목록 대조 중 발견한 미분해 항목은 구현 전에 고정 하위 ID·부모 ID·입력/출력·검증 조건을 붙인다.

## 36. 모든 기능의 다방면 정상작동 검증

기능 개발은 구현과 시험이 한 작업이다. 최종 QA 단계에서 한꺼번에 검증하지 않는다.
적용 대상은 기존 영역별 ID와 35절 하위 ID 전체이며, 순수 조사/결정 항목은 산출한 결정·근거를 검증한다.
시험 결과는 해당 TODO에 테스트 위치·명령·fixture·commit/target과 연결한다. 수백 개의 별도 보고서를 만들지 않는다.
아래 차원마다 `통과 / 실패 / 미검증(blocker) / 해당 없음(이유)`를 기록하며 빈칸이나 “일단 동작함”으로 완료 처리하지 않는다.
기능별로 필요한 차원·실제 대상·기대값을 착수 시 선정한다. 해당 없는 차원을 억지로 시험하거나 매 기능마다 전체 플랫폼 suite를 반복하지 않는다.

### 36.1 공통 기능 시험표

| 차원 | 반드시 판단할 내용 | 관찰할 근거 |
|---|---|---|
| 정상 경로 | 대표 입력과 UI/API/CLI 진입에서 의도한 기능 완료 | 응답·화면·파일·DB 상태가 독립 기대값과 일치 |
| 입력/경계값 | 빈 값·최소/최대·초과·Unicode·누락·잘못된 schema | 올바른 거절, 기존 상태 불변, 명확한 오류 |
| 오류/외부 실패 | timeout·권한 없음·의존성 없음·네트워크/저장 실패 | 오류 구분, 부분 성공 표시, 거짓 성공 없음 |
| 취소/수명 | 시작 전/중/완료 직후 취소·viewer 닫기·소유자 종료 | 늦은 결과 처리, 정리 완료, 무단 재실행 없음 |
| 동시성/순서 | 중복 요청·역순 응답·동시 편집·복수 pane/기기 | ID·revision·owner 일관성, lost update/중복 mutation 없음 |
| 영속/복구 | 새로고침·재연결·프로세스 사망·재시작·중간 실패 | 확정 상태 복원 또는 결과 불명, 데이터 손실 없음 |
| 보안/격리 | 인증·deny·승인 범위·path·host/project/session 경계 | 대상 외 읽기/쓰기·비밀정보 유출·정책 우회 없음 |
| 통합/호환 | 실제 호출자·저장·이벤트·UI·다른 기능과의 연결 | 경계 양쪽 계약, 지원 버전/형식, 실제 전체 흐름 |
| 플랫폼/기기 | 기능이 지원하는 OS·아키텍처·브라우저·입력 방식 | 대상별 결과, 미실행 환경은 명확한 미검증 상태 |
| 성능/자원 | 대표/대량 입력·반복 사용·idle·해제 | 지연·CPU/RAM·queue·handle/프로세스 누수·예산 |
| 접근성/사용성 | 키보드·터치·한글 IME·focus·작은 화면·오류 안내 | 실제 수행 가능, 대상 식별, 초안·위치 보존 |
| 모델 품질 | 프롬프트·routing·tool schema·압축·위임 영향 | EVAL baseline 대비 실제 작업 결과·비용·회귀 |

### 36.2 기능별 적용과 시험 깊이

| 기능군 | 필수로 연결할 시험 | 실제 환경 검증 |
|---|---|---|
| 순수 변환·parser·타입 | 정상/오류/경계값·property/fuzz·계약 | 실제 소비자의 통합 fixture |
| DB·세션·이벤트 | transaction·중복·순서·crash·재시작·무결성 | disposable SQLite와 실제 서버 |
| provider·계정 | 요청 매핑·stream·취소·rate limit·secret 보호 | 지원 provider/계정별 승인된 live 시험 |
| 기본 에이전트·workflow | 설정/override·부모/자식 상태·취소·품질 | 실제 모델·안전한 코드 작업 비교 |
| 파일·Git·프로세스 | owner·path·동시 변경·실패·정리·복구 | disposable 저장소와 실제 OS 프로세스 |
| MCP·외부 연동 | handshake·schema·정책·timeout·crash·재연결 | 실제 transport 서버 또는 지원 서비스 |
| 최근 탭·분할·설정 | UI 동작·동시성·대상 고정·복원·접근성 | 실제 서버 + PC/Web/Android의 지원 흐름 |
| 음성·알림·딥링크 | 권한·background·중단·재등록·복귀 | 실제 지원 기기; emulator 성공만으로 대체 금지 |
| 빌드·설치·업데이트 | 입력 영향·cache·hash·반복·부분 실패·rollback | target별 disposable 설치, production 변경 없음 |
| migration | 원본 비교·중복 import·중단 재개·참조 보존 | 비식별 원본 형식 fixture와 복원 가능한 복사본 |

지원 대상 전체를 무조건 같은 방식으로 시험하지 않는다.
예를 들어 parser의 순수 로직은 공통 suite를 재사용하되 Windows 경로와 Linux permission의 차이는 각 OS에서 검증한다.
Linux ARM64 지원 기능은 x86_64 결과만으로 완료 처리하지 않는다.
유효한 통과 결과는 입력·코드·런타임·설정이 그대로면 재사용하고, 변경 영향이 있는 결과만 다시 실행한다.
mock/recorded fixture는 재현성과 장애 주입에 사용하되 실제 인증·OS 권한·기기 수명·모델 품질의 증거를 대신하지 않는다.
과금·외부 모델 평가·실서비스 mutation은 기존 승인 경계를 유지하고, 승인/환경 부족이면 차단 상태로 남긴다.

### 36.3 기능 완료 절차

1. 부모/하위 ID·사용자 흐름·지원 플랫폼·입력/출력·부작용을 확정한다.
2. 원본 계약·명세·독립 불변식으로 기대값을 정하고 공통 시험표의 적용 차원과 case를 선택한다.
3. 구현과 재현 가능한 회귀 테스트를 함께 작성한다. 버그 수정은 실용적인 경로가 있으면 수정 전 실패를 확인한다.
4. 단위/계약 시험 후 실제 소비자·서버·저장·UI를 연결한 통합 흐름을 실행한다.
5. 실패·취소·동시성·복구·권한 경계를 시험하고, 해당 OS/기기·성능·모델 품질까지 검증한다.
6. 실패 원인을 제품/fixture/환경 문제로 구분해 수정하고 실패 또는 무효화된 검사만 다시 실행한다.
7. 필요한 차원에 실패·미검증이 없을 때 하위 항목을 완료한다. 제외가 필요하면 명시적 범위 결정을 먼저 남긴다.
8. 상위 기능은 하위 결과와 기능 간 연결 시험까지 통과했을 때 완료한다. 릴리스/설치 검증은 별도로 유지한다.

- [ ] CHECK-001 모든 구현 ID에 사용자 흐름과 적용 시험 차원·지원 target·독립 기대값을 연결한다.
- [ ] CHECK-002 각 기능의 test 파일/명령·fixture·대상 commit/target·결과를 TODO에서 추적 가능하게 한다.
- [ ] CHECK-003 실패·취소·불명확 결과·환경 blocker가 완료 체크에 섞이지 않는지 검증한다.
- [ ] CHECK-004 부모 기능 완료 전에 필수 하위 작업과 실제 통합 흐름의 통과 여부를 확인한다.
- [ ] CHECK-005 기능 간 연결부와 공유 코드 변경 시 영향을 받는 다른 기능의 회귀 검사를 선택해 실행한다.
- [ ] CHECK-006 지원 provider/형식/OS/기기별 미검증 상태를 분리하고 전체 지원 완료로 과장하지 않는다.
- [ ] CHECK-007 모델 품질 변경은 EVAL을 통과해야 채택하고 불충분하면 동등 이식한 baseline을 유지한다.
- [ ] CHECK-008 최종 전환 전에 필수 기능 전체의 적용 시험표와 FLOW 시나리오에 미해결 blocker가 없는지 확인한다.
