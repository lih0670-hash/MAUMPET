# AGENTS.md — 마음펫 (코드네임)

AI 코딩 에이전트(Codex 등)와 팀원이 작업 전에 읽는 파일이다. 여기 규칙이 다른 추측보다 우선한다.
제품 결정은 `docs/PRODUCT.md`, 요청 흐름은 `docs/FLOWS.md`, 사람용 세팅 안내는 `README.md`에 있다.

## 프로젝트 한 줄

상담과 상담 사이(3~6주), 내담자가 하루 1~2분 마음 체크·미션을 하면 펫이 자라고, 그 기록이 다음 상담 전 리포트로 상담사에게 이어지는 웹앱(PWA).
카카오임팩트 테크포임팩트 캠퍼스 26-2, 파트너 기관 토닥토닥협동조합. 목표 수준은 "현장 검증형 MVP"(상용화 아님).

## 구조

| 폴더 | 기술 | 역할 |
|---|---|---|
| `web/` | React 19 + TypeScript + Vite + Tailwind v4 + vite-plugin-pwa + supabase-js | 내담자 앱과 상담사 화면(한 앱, `profiles.role`로 분기) |
| `supabase/` | PostgreSQL SQL (Supabase) | 테이블, RLS, 게임 규칙 DB 함수, seed |
| `ai/` | Python 3.12 + FastAPI + httpx | 상담 전 리포트 생성(통계 + 선택적 LLM 요약), 위기 표현 확인 |

- 웹은 Supabase에 직접 붙는다(anon 키 + RLS). 별도 백엔드 API 서버는 없다.
- AI 서비스만 service_role 키로 DB에 접근한다(RLS 우회). 그래서 `ai/`의 모든 조회에는 `client_id` 조건을 직접 건다.

## 명령어

```bash
# web
cd web && npm install
npm run dev          # 개발 서버 (http://localhost:5173)
npm run build        # tsc --noEmit + vite build. PR 전에 반드시 통과

# ai
cd ai && python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q            # 테스트 통과 필수
uvicorn app.main:app --reload

# supabase
# SQL Editor에서 migrations/*.sql 을 파일명 순서대로, 그다음 seed.sql 실행
```

## 반드시 지킬 규칙

**구조**
- 게임 규칙(경험치, 하루 상한, 단계, 아이템 지급, 초대코드, 리포트 공유)은 `supabase/migrations/*_functions.sql`의 DB 함수에만 둔다. 화면에서 XP를 계산하거나 `pets`/`inventory`/`xp_ledger`에 직접 insert/update 하지 않는다. 화면은 `supabase.rpc()`만 호출한다.
- DB 변경은 기존 migration 파일을 고치지 말고 `supabase/migrations/YYYYMMDDHHMMSS_이름.sql` 새 파일로 추가한다. 새 테이블에는 반드시 RLS를 켜고 정책을 같이 쓴다.
- 테이블을 바꾸면 `web/src/lib/types.ts`도 같이 바꾼다.
- 화면 문구·서비스명·감정 태그는 `web/src/copy.ts`에만 둔다(이름이 상표 검토로 바뀔 수 있음). 컴포넌트에 서비스명을 하드코딩하지 않는다.
- LLM 호출은 `ai/app/llm.py`에서만 한다. 공급사는 환경변수 `LLM_PROVIDER`로 고른다. LLM이 실패해도 리포트는 통계만으로 저장돼야 한다.
- 새 라이브러리는 꼭 필요할 때만 추가하고 PR 설명에 이유를 적는다.

**보안·개인정보**
- service_role 키, LLM 키는 `web/`에 절대 넣지 않는다. `VITE_` 접두사 환경변수는 브라우저에 노출된다.
- `.env`, `.env.local`은 커밋하지 않는다.
- 내담자는 자기 행만, 상담사는 담당 내담자의 `shared_at`이 있는 리포트만 볼 수 있어야 한다. RLS를 약하게 만드는 변경은 하지 않는다.
- LLM에는 닉네임·이메일을 보내지 않는다. 기록(날짜, 기분, 감정 태그, 한 줄)만 보낸다.
- 앱 프로필과 리포트에는 닉네임만 사용한다. 사용자 요청(2026-11-12)에 따라 가입 대조용 이름·전화번호는 상담사 초대 등록(`invites`)에만 저장한다. 발급 상담사에 한정한 RLS를 유지하고, 이 정보를 LLM이나 리포트에 보내지 않는다.

**안전 (심리상담 맥락)**
- 앱은 진단·위험도 판정을 하지 않는다. LLM 프롬프트와 화면 문구에 진단명, "위험", 점수 해석, 조언을 넣지 않는다.
- 위기 키워드 목록은 `web/src/lib/safety.ts`와 `ai/app/safety.py`를 항상 같은 내용으로 유지한다. 감지되면 109(자살예방상담전화) 안내 카드를 보여준다. 상담사에게 자동 알림은 보내지 않는다(기관 절차 확인 전).
- 게임화 금지 사항: 펫이 아프거나 죽거나 실망하는 표현, 연속 기록이 끊기면 잃는 보상, 랭킹·경쟁, 확률형 뽑기, 기분 점수에 따른 보상 차등. 놓친 날은 "쉬는 중"으로만 표시한다.
- 물질 보상(할인·쿠폰)은 핵심 루프에 넣지 않는다. 기관 혜택은 `organizations.benefit_enabled`로 켜고 끄는 선택 기능이다(이번 학기 미구현).

**스타일**
- UI는 모바일 우선(최대 너비 `max-w-md`), 한국어. 색은 `web/src/index.css`의 `@theme` 토큰만 쓴다.
- TypeScript strict. `any` 금지.
- Python은 타입 힌트를 쓰고, 새 로직에는 `ai/tests/`에 테스트를 추가한다.

## 완료 기준 (Definition of Done)

1. `npm run build`(web)와 `pytest -q`(ai)가 통과한다.
2. 화면을 바꿨으면 모바일 크기(390px)에서 확인했다.
3. DB를 바꿨으면 새 migration + RLS + `types.ts` 반영.
4. 위 금지 사항을 어기지 않는다.

## 주요 파일 지도

- 화면 흐름(로그인 → 온보딩 → 역할별 화면): `web/src/App.tsx`
- 화면: `web/src/pages/{Login,Onboarding,Home,CheckIn,Missions,Room,Report,Counselor}.tsx`
- 공통 데이터 훅: `web/src/lib/data.ts`, 세션: `web/src/lib/session.tsx`
- 방 아이템 좌표: `web/src/lib/room.ts` (`items.slot`과 이름을 맞춘다)
- 테이블·RLS: `supabase/migrations/20261105000001_init.sql`
- 게임 규칙 함수: `supabase/migrations/20261105000002_functions.sql`
- 미션·아이템 기본값: `supabase/seed.sql`
- 리포트 생성: `ai/app/main.py`(`POST /reports/draft`), `ai/app/report.py`, 프롬프트 `ai/app/prompts/summary.txt`

## 작업 목록 (우선순위 순)

Must (11/29 기능 동결 전)
1. 데모 모드: `supabase/demo.sql` — 데모 내담자 1명에게 3주치 check_ins·mission_logs·inventory 생성(발표 전날 재실행 가능하게 idempotent)
2. 리포트 버튼 "상담 이틀 전부터" 조건과 안내 문구 다듬기 (`web/src/pages/Report.tsx`)
3. 마음 체크 소요 시간 측정: `check_ins.duration_ms` 칸 추가, CheckIn 화면에서 진입~저장 시간 전송
4. 상담사 리포트 유용성 평가: `report_feedback(report_id, counselor_id, score 1~5, comment)` + 상담사 화면 별점
5. 현장 검증 집계 SQL: `supabase/queries/pilot_metrics.sql` (사용자별 기록 일수, 소요 시간 중앙값, 평가 평균)

Should
6. 상담사 읽음·응원: `reports.counselor_read_at`, `counselor_reply` + `ack_report()` 함수, 내담자 홈에 표시
7. 시즌 앨범: `season_albums` — `start_season()`이 이전 시즌을 닫을 때 요약 1행 저장
8. 리마인더 알림(Web Push, iOS는 홈 화면 추가 필요). 어려우면 이메일

Could (여유 시)
9. 감정 도감, 펫 2~3종(`pets.species` + `public/pet/{species}/`), 방 자유 배치
10. 기관 혜택 테이블 `org_benefits`, `benefit_grants` (지급 UI 없이 구조만)

Won't (이번 학기)
- 실제 쿠폰·할인 지급, 결제, 앱스토어 출시, AI 챗봇 대화, 위험도 자동 판정, 다기관 관리자 콘솔


## 로컬 웹 프로토타입 (사용자 요청으로 추가)

`npm run dev:demo`는 Supabase/AI 서버 없이 실행하는 명시적인 로컬 시연 모드다.
이 모드에 한해 `web/src/lib/demo.ts`가 브라우저 저장소로 기록·보상·리포트를 모사한다.
화면 컴포넌트는 동일한 데이터 인터페이스를 사용하며 보상 계산을 직접 하지 않는다.
운영 모드에서는 기존 Supabase 함수/RLS를 유지한다. 데모의 역할 전환은 실제 인증이 아니며,
공유는 한 브라우저 안의 시연이다. 실제 내담자 데이터용으로 사용하지 않는다.
