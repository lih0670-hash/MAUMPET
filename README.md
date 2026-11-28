# 마음펫 (코드네임)

상담과 상담 사이, 하루 1~2분 마음을 돌보면 펫이 자라고, 그 기록이 다음 상담으로 이어지는 웹앱.
S.O.S 팀 × 토닥토닥협동조합 · 카카오임팩트 테크포임팩트 캠퍼스 26-2

> 문서: 작업 규칙 `AGENTS.md` (Codex 등 AI 코딩 도구가 자동으로 읽음) · 제품 결정 `docs/PRODUCT.md` · 요청 흐름도 `docs/FLOWS.md`

## Supabase 없이 로컬에서 바로 실행하기

프로토타입 시연은 **Node.js 24 LTS만 설치**하면 된다. Supabase 계정, `.env`, Python 서버, API 키가 필요 없다.

```bash
cd web
npm ci
npm run dev:demo
```

브라우저에서 **http://localhost:5173**을 연다. 터미널은 켜 두고, 종료할 때 `Ctrl+C`를 누른다.
Windows는 루트의 `start-demo.bat`를 더블클릭해도 된다. macOS/Linux는 `sh start-demo.sh`로 실행한다.
첫 실행의 `npm ci`는 인터넷 연결이 필요하고, 설치 이후 로컬 데모는 외부 서비스에 요청하지 않는다.

- 초대 정보 `DEMO01` / `체험내담자` / `010-0000-0000` 확인 → 회원가입 체험 → 닉네임·펫 설정 → 내담자 화면 순서로 시작한다. 실제 계정은 생성하지 않으며 입력한 이메일·비밀번호는 저장·전송하지 않는다. 마음 체크·미션·펫 성장·아이템·리포트가 동작한다.
- 상단 **3주 예시 기록**으로 발표 데이터를 넣고, **처음부터 체험**으로 다시 시작한다.
- 리포트 공유 후 **상담사 체험**으로 전환하면 공유된 항목만 보인다. 실제 상담사에게 전송하지 않는다.
- 기록은 **접속한 주소의 브라우저 localStorage**에 저장된다. 같은 주소에서 새로고침하면 유지되지만
  다른 PC·브라우저와 동기화되지 않으며, 브라우저 데이터 삭제 시 사라진다. 가짜 데이터로만 시연한다.
- 리포트는 로컬 통계로 생성한다. LLM 요약과 실제 계정 인증은 사용하지 않는다.
- 이 모드는 운영용 접근 제어가 아니다. 기존 `npm run dev`의 Supabase/RLS 경로는 유지한다.

자세한 시연 순서와 같은 Wi-Fi의 폰에서 여는 방법: [LOCAL-DEMO.md](LOCAL-DEMO.md).
DB 담당자와 통합할 때의 화면 변경사항·테이블/RPC 규격·검증 항목: [docs/DB-INTEGRATION.md](docs/DB-INTEGRATION.md).

## 큰 구조

```
[내담자 폰]  [상담사 PC·폰]
      └── web/ (React PWA) ──┘
               │  로그인·저장·조회 (anon 키 + RLS)
               ▼
        Supabase (Auth · Postgres · RLS · DB 함수)   ← supabase/
               ▲  기록 읽기·리포트 저장 (service_role 키)
               │
         ai/ (FastAPI) ── LLM API (요약, 선택)
```

| 폴더 | 무엇 | 담당 | 핵심 파일 |
|---|---|---|---|
| `web/` | 내담자 앱 + 상담사 화면 (한 앱, 역할로 분기) | 프론트 | `src/App.tsx`(화면 흐름), `src/pages/*` |
| `supabase/` | 테이블, 권한(RLS), 게임 규칙 함수, 기본 데이터 | 프론트·DB | `migrations/*.sql`, `seed.sql` |
| `ai/` | 상담 전 리포트 생성, 위기 표현 확인 | AI | `app/main.py`, `app/report.py`, `app/llm.py` |

**규칙이 사는 곳**
- 경험치·단계·아이템·초대코드·공유 → `supabase/migrations/20261105000002_functions.sql` (화면은 `supabase.rpc()`로 부르기만)
- 누가 무엇을 볼 수 있나 → `supabase/migrations/20261105000001_init.sql` 아래쪽 RLS
- 서비스명·안내 문구·감정 태그 → `web/src/copy.ts`
- 위기 키워드 → `web/src/lib/safety.ts` 와 `ai/app/safety.py` (같은 목록 유지, 상담사 검수 후 확정)

## 처음 세팅 (각자 1시간)

준비물: Node.js LTS, Python 3.12, Git, VS Code

### 1) Supabase (팀장 또는 DB 담당이 한 번만)
1. supabase.com 에서 프로젝트 생성 (리전: 가능하면 Seoul)
2. 테스트 DB에서 검증 후 SQL Editor에 `supabase/migrations/*.sql`을 파일명 순서대로 적용하고, `supabase/seed.sql`을 실행한다. 기존 DB에는 아직 적용하지 않은 새 마이그레이션만 실행한다.
   - `20261112000001_invite_signup_functions.sql`은 새 계정 생성에 상담사 초대코드를 필수로 한다. [적용·검증 안내](docs/DB-INTEGRATION.md#초대코드-필수-가입-추가-2026-11-12)를 먼저 확인한다.
3. Authentication > Providers > Email 에서 **Confirm email 끄기** (테스트 기간. 기본 메일 발송 한도가 낮음)
4. Project Settings > API에서 프로젝트 URL과 공개 키를 확인한다. 비밀 키는 리포트 서버와 상담사 초기 설정을 담당하는 팀장만 사용한다.
5. 첫 상담사 계정은 [DB 연결 안내](docs/DB-START-HERE.md#새-프로젝트-설치-순서)의 관리자 초기 설정 절차로 만든다.

> 이후 테이블 변경은 대시보드에서 직접 하지 말고 `supabase/migrations/` 에 새 SQL 파일(날짜_이름.sql)을 만들어 PR 로 올린 뒤 SQL Editor 에서 실행한다.

### 2) 웹 (`web/`)
```bash
cd web
npm install
cp .env.example .env.local   # Supabase URL, anon 키 입력
npm run dev                  # 같은 와이파이의 폰에서 http://<내PC IP>:5173 로 접속 가능
```

### 3) AI 서비스 (`ai/`, AI 담당)
```bash
cd ai
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env               # Supabase 키 3개. LLM_PROVIDER=none 이면 통계만으로 리포트 생성
uvicorn app.main:app --reload      # http://localhost:8000/docs
pytest -q
```

#### GX10의 카나나를 리포트에 연결하기

GX10에서 vLLM의 `127.0.0.1:8001`이 실행 중이라면 Windows PowerShell에서 SSH 터널을 연다. 아래 주소와 계정은 GX10 환경에 맞춘다.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18001:127.0.0.1:8001 your-user@GX10_HOST
```

터널을 열어 둔 채 별도 PowerShell에서 `curl.exe -fsS http://127.0.0.1:18001/v1/models`로 모델 이름을 확인한다. 기존 Supabase 설정을 유지하고, `ai/.env`의 모델 설정에 아래 값을 사용한다.

```dotenv
LLM_PROVIDER=openai_compatible
LLM_MODEL=kakaocorp/kanana-2-3b-instruct
LLM_BASE_URL=http://127.0.0.1:18001/v1
LLM_API_KEY=
```

FastAPI를 GX10에서 직접 실행할 때는 `LLM_BASE_URL=http://127.0.0.1:8001/v1`을 사용한다. 설정을 바꾸면 FastAPI를 다시 시작한다. 실제 연결용 웹의 `VITE_AI_API_URL`은 FastAPI 주소를 가리킨다. FastAPI의 `ALLOWED_ORIGINS`에 실제 연결용 웹 주소(로컬 예시 `http://localhost:5174`)를 추가한다.

가상 내담자의 기록으로 실제 연결 화면의 리포트 초안을 만들어 확인한다. 모델이 응답하지 않으면 초안에는 통계만 저장된다. 로컬 데모 화면의 리포트는 브라우저 안의 통계로 동작한다.

초기 모델 비교에서는 카나나와 Qwen3-8B가 동일하게 temperature 0.2, top_p 0.95, top_k 20, max_tokens 650 및 3~5문장 배열의 JSON 스키마를 사용했다. 서버는 응답 형식을 다시 검사한다. 기록 일수는 서버가 집계하며 상담 횟수로 해석하지 않는다. AI의 상담 표현을 원문에서 검증할 수 없을 때 실제 원문이 있으면 날짜와 함께 인용하고, 원문이 없거나 날짜가 맞지 않으면 요약을 버리고 통계만 저장한다. 이는 확인된 상담 표현 오류에 대한 보완이며 다른 내용까지 정확함을 보장하는 검사는 아니다.

로컬 리포트 서버를 카나나로 다시 시작하려면 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\restart-report-kanana.ps1`을 실행한다. 기존 리포트는 자동으로 바뀌지 않으며 새로 만들거나 다시 만드는 리포트에 적용된다.

#### Qwen3-8B로 전환하기

명령에 나오는 your-user와 GX10_HOST는 본인의 SSH 사용자 이름과 GX10 주소로 바꾼다. GX10에서 이미 설치한 `Qwen/Qwen3-8B`가 `127.0.0.1:8002`에서 실행 중이면 아래 터널을 연다.

```powershell
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -L 127.0.0.1:18002:127.0.0.1:8002 your-user@GX10_HOST
```

다른 PowerShell에서 `curl.exe -fsS http://127.0.0.1:18002/v1/models`로 `Qwen/Qwen3-8B`를 확인한다. 기존 Supabase 설정을 유지하고 `ai/.env`에서 아래 세 값만 바꾼 뒤 FastAPI를 다시 시작한다.

```dotenv
LLM_PROVIDER=openai_compatible
LLM_MODEL=Qwen/Qwen3-8B
LLM_BASE_URL=http://127.0.0.1:18002/v1
```

Qwen으로 돌아가려면 `restart-report-qwen.ps1`을 사용한다. 이미 실행 중인 FastAPI는 시작 스크립트를 다시 실행하는 것만으로 설정이 바뀌지 않으므로 서버 프로세스를 재시작해야 한다. 외부 터널은 계속 실행해 두면 공개 주소를 유지할 수 있다. Qwen3-8B는 상담 기간 전체를 대상으로 기분 변화가 큰 날짜를 정리한다. 서버가 변화 폭을 계산하고, Qwen이 고른 기록 문장을 원문과 대조해 확인된 내용만 리포트에 넣는다. Qwen3-8B 요청에는 `enable_thinking=false`를 추가한다. 초기 비교 실험과 출력 조건이 달라졌으므로 응답 시간은 구분해서 해석한다. 기존 리포트는 자동으로 바뀌지 않고 새로 생성하거나 다시 만드는 리포트에 적용된다.

## 화면과 파일

| 화면 | 파일 | 하는 일 | 부르는 DB 함수 / API |
|---|---|---|---|
| 로그인 | `pages/Login.tsx` | 이메일 가입·로그인 | Supabase Auth |
| 온보딩 | `pages/Onboarding.tsx` | 닉네임, 펫 이름, 동의와 상담사 자동 연결 | `onboard` (DB에서 예약된 코드 사용) |
| 홈 | `pages/Home.tsx` | 펫, D-day, 경험치 바, 시즌 시작 | `start_season` |
| 마음 체크 | `pages/CheckIn.tsx` | 기분 5단계 + 감정 태그 + 한 줄, 위기 안내 | `submit_check_in` |
| 미션 | `pages/Missions.tsx` | 기본·주간·상담사 미션 완료 | `complete_mission` |
| 방 | `pages/Room.tsx` | 얻은 아이템을 정해진 자리에 표시 | (조회만) |
| 리포트 | `pages/Report.tsx` | 만들기 → 숨기기·메모 → 공유/취소 | AI `POST /reports/draft`, `review_report` |
| 상담사 | `pages/Counselor.tsx` | 초대코드, 담당 내담자, 다음 상담일·지정 미션, 공유된 리포트 | `create_invite`, `start_season` |

## 게임 규칙 (functions.sql 상단에서 수정)

- 마음 체크 +10 XP (하루 1회), 기본 미션 +10 XP (미션별 하루 1회) — 둘을 합쳐 **하루 20 XP 까지**
- 주간 미션 +20 XP (미션별 주 1회), 상담사 미션 +20 XP (시즌당 1회)
- 펫 단계: 1단계 0~99 / 2단계 100~299 / 3단계 300+
- 미션을 처음 완료하면 그 미션의 아이템 지급
- 기분 점수와 보상은 무관. 놓친 날 벌칙 없음 (펫은 "쉬는 중")

## 그림 바꾸기 (디자인)

임시 그림을 **같은 파일명**으로 덮어쓰면 끝.
- 펫: `web/public/pet/stage-1.svg`, `stage-2.svg`, `stage-3.svg` (PNG로 바꾸면 `components/Pet.tsx` 확장자 수정)
- 아이템: `web/public/items/<아이템id>.svg`
- 방 배경: `web/public/room/background.svg`, 아이템 자리 좌표: `web/src/lib/room.ts`
- 앱 아이콘: `web/public/icon.svg`

## 배포

- 웹: Vercel 에서 레포 import → Root Directory `web` → 환경변수 3개(`VITE_...`) 입력. main 에 합치면 자동 배포, PR 마다 미리보기 주소 생성
- AI: Render 에서 Blueprint 로 이 레포 연결 (`render.yaml`) → 키 입력 → `ALLOWED_ORIGINS` 에 Vercel 주소 추가
- 웹의 `VITE_AI_API_URL` 을 Render 주소로 바꾼다
- 무료 플랜 주의: Render 는 15분 쉬면 잠듦(시연 전 `/health` 호출), Supabase 는 1주일 활동 없으면 일시 중지

## 작업 방식

이슈 → `feat/기능명` 브랜치 → PR (템플릿 체크) → 리뷰 1명 승인 → squash merge → 자동 배포 → 목요일 폰 데모.
main 직접 push 금지. 11/29 기능 동결 이후에는 버그 수정만.

## 아직 안 된 것 (다음 작업 후보)

- [ ] 리마인더 알림 (Web Push, iOS 는 홈 화면 추가 필요)
- [x] 데모 모드: 3주치 가짜 기록을 넣는 스크립트 (`supabase/demo.sql`)
- [ ] 리포트 "이틀 전" 알림, 공유 시 상담사 화면 새로고침
- [ ] LLM 요약 프롬프트 튜닝 (`ai/app/prompts/summary.txt`) — 실제 기록 대신 가짜 데이터로만
- [ ] (선택) PyTorch 감정 태그 추천 모델 — 핵심 기능 완료 후


## 발표용 데모 데이터

`supabase/demo.sql`은 **가짜 데이터만 쓰는 전용 내담자 1명**을 대상으로 한다.
일반 계정은 거부하고, 관리자 SQL Editor에서만 실행한다. 앱·anon 키·service_role로 호출하지 않는다.

1. `supabase/migrations/`의 SQL을 파일명 순서대로 적용한다. 기존 설치에는
   `20261107000001_demo_functions.sql`만 추가 적용한다. 이어서 `supabase/seed.sql`을 실행한다.
2. 앱에서 발표 전용 계정을 가입하고 온보딩(닉네임·펫·동의)을 완료한다.
   상담사 화면까지 시연하려면 초대코드로 담당 상담사를 연결한다.
3. Authentication > Users에서 이 계정의 UUID를 복사한다. **실제 사용자가 아닌지 확인**한 뒤
   SQL Editor에서 아래 UUID를 교체하여 전용 계정 표시를 한 번 설정한다.
   사용자 편집 가능 `raw_user_meta_data`가 아니라 관리자 전용 `raw_app_meta_data`를 사용한다.

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
       || '{"maumpet_demo": true}'::jsonb
   where id = '발표용 계정 UUID'::uuid;
   ```

4. `supabase/demo.sql`의 `p_client` UUID 한 곳을 바꿔 파일 전체를 실행한다.
   기본 기준일은 `today_kst()`이며, 재현 시에는 `date '2026-11-07'`처럼 과거 날짜를 지정할 수 있다.
5. 결과 `demo_result`에서 **check_ins 18 / mission_logs 36 / inventory 7 / xp 560 / stage 3**을 확인한다
   (기본 seed의 보상 기준). 앱을 새로고침한다.

어제까지 최근 21일 중 18일은 기록, 3일은 쉬는 날이다. 기분 1~5와 감정 태그가 섞이며
모든 메모는 `[데모]`로 시작하는 가상 문장이다. 기본 미션 26건, 주간 미션 9건,
상담사 지정 미션 1건이 있고, 같은 날 두 번째 기본 미션 8건은 기록만 남고 XP는 0이다.
기분과 무관하게 기록일의 마음 체크·기본 미션 합계는 20 XP다. 펫 단계는 기존 `stage_for()`를 따른다.
아이템 7개는 각 미션의 첫 완료일에 연결된다.

오늘 체크·기본 미션은 비어 있어 현장에서 완료할 수 있다. 다음 상담일은 기준일 다음 날로
설정되어 리포트 초안을 생성할 수 있다. 리포트는 자동 생성하거나 공유하지 않으며,
내담자 화면에서 생성 → 확인 → 공유해야 상담사에게 보인다. 주간/지정 미션은 이미 완료된
상태일 수 있다.

**재실행 영향:** 해당 데모 계정의 모든 시즌·리포트·체크·미션·인벤토리·XP를 지우고
현재 기준일의 가짜 기록으로 대체한다. 발표 중 입력한 기록과 공유된 데모 리포트도 사라진다.
Auth 계정, 프로필, 펫 이름·종류, 동의 이력, 담당 상담사·초대코드, 다른 계정의 데이터는 유지한다.
동일 날짜 재실행 시 같은 논리적 결과가 나오며, 날짜가 달라져도 과거 가짜 데이터는 누적되지 않는다.
실패 시 트랜잭션 전체가 롤백된다. XP 원장의 identity 번호는 다시 발급될 수 있다.

### 데모 SQL 회귀 검증

마이그레이션과 seed를 적용한 **일회용 검증 DB**에서 실행한다. 테스트용 Auth 사용자 4명을
트랜잭션 안에 생성한 후 마지막에 롤백한다. 실제 Supabase Auth 서비스나 LLM 호출은 없다.

```bash
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/demo.sql
```

검증 범위: 같은 날 재실행, 주·월·연 경계의 기준일 이동, 다른 계정 보존, 데모 계정/역할/온보딩
검사, 오늘 시연 가능 여부, 하루 XP 상한, 주간·시즌 중복, 펫·원장 정합성, 아이템 지급일,
기존 RPC 동작, RLS 및 실행 권한. 테이블과 웹 타입은 변경하지 않았다.
