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

Symptom: 앱 StyleX 스타일 하나를 추가했더니 다른 화면의 Astryx `ListItem` 높이·여백이 바뀐다.
Cause: 앱의 `paddingBlock: "var(--spacing-1)"` 같은 속성·값 쌍이 Astryx dist CSS와 같은 원자 클래스 이름을 만들고, 앱 CSS에서 다시 정의되면서 Astryx 규칙끼리의 적용 순서가 바뀌었다.
Fix: 앱 스타일에서 Astryx 내부와 겹치는 spacing 변수 값 대신 px 값을 쓰고, 영향 화면의 배치 e2e로 확인한다.
근거: `evidence: web/app/components/composer.stylex.ts`, `evidence: web/e2e/attachment-layout.mobile.spec.ts`.
