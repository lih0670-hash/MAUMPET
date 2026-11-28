# 화면 수정본과 DB 통합 안내

점검 기준: 2026-11-12, 이 폴더의 `web/` 및 `supabase/migrations/`.
DB 담당자의 별도 저장소·최신 SQL과 실제 Supabase 프로젝트는 아직 확인하지 않았다.
아래 내용은 연결 규격과 합동 검증 항목이며 실DB 통합 완료를 뜻하지 않는다.

## 실행 모드

- `web/`에서 `npm run dev:demo`: 브라우저 localStorage로 시연. Supabase Auth/DB와 AI 서버에 연결하지 않는다.
- `npm run dev`: `web/.env.local`의 Supabase URL·anon 키로 실제 Auth/DB에 연결.
- 실제 DB 버전 배포는 `npm run build`; 데모 배포는 `npm run build:demo`.
- 모드 선택은 `web/src/lib/supabase.ts`, 화면의 공통 인터페이스는 `web/src/lib/client.ts`에 있다.
- 이 점검 시 `web/`에는 `.env.example`만 있고 실제 연결 설정 파일은 없다.
- 데모의 사용자 ID는 `local-demo-client` 같은 문자열이다. 운영 DB의 UUID와 호환되지 않으며 데모 기록을 자동 이관하지 않는다.
- 웹에는 service_role/LLM 키를 넣지 않는다. 실제 리포트 생성은 `ai/`의 서버 환경변수로 별도 연결한다.

## 이번 화면 변경과 DB 영향

| 변경 | 현재 화면 동작 | DB 담당자와 유지할 규칙 |
| --- | --- | --- |
| 초대 정보 필수 가입 | 코드·이름·전화번호 일치 확인 후 가입, 이후 닉네임·펫 설정 | `validate_invite` → Auth 가입 시 정보 재확인·코드 예약 → `onboard`에서 담당 연결 |
| 마음 체크 입력 초기화 | 저장 성공 후 기분·태그·입력문 비움, 다시 들어와도 자동 채우기 없음 | `(client_id, day)` 하루 1건을 갱신. 입력창 초기화는 저장된 행 삭제가 아님 |
| 기본 미션 완료 표시 | 당일 완료 로그가 있으면 버튼 비활성화, 다음 날 다시 가능 | 한국 시간 날짜 기준, 미션별 하루 1회 보상 |
| 주간 미션 완료 표시 | 같은 주 완료 로그가 있으면 비활성화, 월요일 다시 가능 | 월요일~일요일, 한국 시간 기준. 과거 로그는 보존 |
| 상담사 미션 | 현재 시즌에 완료한 로그가 있으면 비활성화 | 시즌당 1회 |
| 응원 한 줄 제거 | 상담사 입력란·홈 응원 표시 제거, 시즌 저장 시 응원 필드를 보내지 않음 | `seasons.counselor_note` nullable 컬럼은 유지. 삭제 마이그레이션 불필요 |

경험치·아이템 지급의 최종 판단은 DB 함수가 한다. 화면의 완료 표시는 중복 클릭을 줄이는 용도다.
화면의 날짜는 기기의 시각을 사용하므로 실제 저장 날짜와 보상은 서버의 `today_kst()`가 기준이다.

## 웹이 사용하는 DB 읽기 규격

| 테이블 | 필요한 컬럼 |
| --- | --- |
| `profiles` | `id`, `org_id`, `role` (`client`/`counselor`), `nickname` |
| `pets` | `client_id`, `species`, `name`, `xp`, `stage` |
| `seasons` | `id`, `client_id`, `start_date`, `next_session_date`, `status`, `assigned_mission` (기존 타입에는 nullable `counselor_note`도 남음) |
| `check_ins` | `id`, `client_id`, `season_id`, `day`, `mood`, `emotion_tags`, `note` |
| `mission_logs` | `id`, `client_id`, `season_id`, `mission_id`, `day` |
| `missions` | `id`, `kind` (`basic`/`weekly`/`assigned`), `title`, `description`, `xp`, `item_id`, `sort` |
| `items` | `id`, `name`, `slot`, `image` |
| `inventory` | `client_id`, `item_id`, `placed` (미배치 기본값 false) |
| `assignments` | `client_id`, `counselor_id` |
| `invites` (가입 화면에서 직접 조회하지 않음) | 기존 컬럼에 `reserved_user_id`, `invitee_name`, `invitee_phone` 추가. 가입 전 검증 함수는 일치 여부만 반환 |
| `reports` | `id`, `season_id`, `client_id`, `summary`, `stats`, `client_note`, `hidden_fields`, `shared_at`, `safety_flag` |

`stats` 구조는 `web/src/lib/types.ts`의 `ReportStats`를 참고한다.
기존 SQL에는 `mission_logs`의 본인 한정 SELECT 정책이 있다. 최신 DB에도 이 권한이 필요하다.
DB 담당자가 테이블명·컬럼명을 바꾸면 `client.ts`·`types.ts`·화면의 호출부도 함께 맞춘다.

## 공개 DB 함수(RPC) 규격

| 함수명 | 인자명 | 반환값 |
| --- | --- | --- |
| `validate_invite` | `p_code`, `p_name`, `p_phone` | boolean (익명/로그인 사용자 호출 가능, 개인정보 반환 없음) |
| `onboard` | `p_nickname`, `p_pet_name`, `p_sensitive_consent` | void |
| `redeem_invite` | `p_code` | void |
| `create_invite` | `p_name`, `p_phone` | 6글자 코드 |
| `start_season` | `p_client`, `p_next_session` | 새 시즌 UUID |
| `submit_check_in` | `p_mood`, `p_tags`, `p_note` | PetState |
| `complete_mission` | `p_mission_id` | PetState |
| `review_report` | `p_report`, `p_hidden`, `p_note`, `p_summary`, `p_share` | void |
| `set_room_item` | `p_item`, `p_placed` | void (보유품 배치/보관) |

PetState: `{ gained_xp: number, xp: number, stage: PetStage /* 1~10 */, new_item: string | null }`.
실제 리포트 생성은 AI 서버의 `POST /reports/draft`로 요청한다.
본문 `{ season_id }`와 Authorization의 Bearer 토큰을 전달하고, 저장 후 `reports`를 다시 조회한다.
`draft_report` RPC와 `DEMO01` 코드는 로컬 데모 전용이다. 운영 DB에 추가할 필요는 없다. 운영의 코드 사전 확인은 `validate_invite` RPC로 처리한다.
상담사 화면은 `seasons.assigned_mission`을 UPDATE하므로 담당 관계에 따른 UPDATE 권한도 필요하다.

## 실제 DB 연결 전에 확인할 차이

1. **이메일 인증**: 가입 후 세션이 없으면 이메일 확인 후 로그인하라는 안내를 표시한다. 코드 예약은 이메일 확인 전에 이루어지고, 담당 연결은 로그인 후 온보딩에서 처리한다. 인증 여부·메일 발송·리다이렉트 주소는 실제 Supabase에서 확인해야 한다. 인증 설정을 임의로 변경하지 않는다.
2. **미션 재전송**: 현재 SQL의 `complete_mission`은 보상을 중복 지급하지 않지만, 이미 완료해도 `mission_logs`에 행을 추가한다. 데모는 추가하지 않는다. 통신 재시도 시 기록·통계 중복을 막는 방침을 합의하고 필요한 수정은 새 마이그레이션으로 추가한다.
3. **첫 시즌**: 데모에는 초기 시즌이 있지만, 실제 DB의 `onboard`는 프로필·펫·동의만 만든다. 실제 DB에서는 홈에서 다음 상담일을 설정하는 흐름이다.
4. **프로필 조회 오류**: 현재 세션 처리는 조회 결과가 없으면 온보딩을 표시한다. RLS·연결 오류와 프로필 미생성을 구분하는 개선도 통합 시 확인한다.
5. **최신 DB와의 차이**: 이 자료는 동봉 SQL을 정적으로 대조한 결과다. DB 담당자의 최신 마이그레이션, Auth 설정, RLS, AI 서버의 허용 출처·실행 주소를 별도로 대조해야 한다.

## 공동 동작 검증

- [ ] 테스트 DB에 합의한 마이그레이션을 순서대로 적용하고 seed를 넣는다.
- [ ] 실제 DB 모드에서 가입→이메일 확인(활성화 시)→온보딩→재로그인을 확인한다.
- [ ] 마음 체크 저장 후 입력이 비워지고 DB 행은 남는지, 같은 날 다시 저장하면 동일한 1행을 갱신하는지 확인한다.
- [ ] 기본 미션의 완료 표시·새로고침 후 유지·다음 날 재개·같은 날 재전송 시 로그와 보상을 확인한다.
- [ ] 일요일 23:59→월요일 00:00(Asia/Seoul) 및 월·연도를 넘는 주의 경계를 확인한다. 과거 로그는 남긴다.
- [ ] 새 시즌에서 지정 미션이 다시 활성화되고, 펫 성장과 보유 아이템은 유지되는지 확인한다.
- [ ] 내담자 2명·상담사 1명으로 권한을 확인한다. 다른 내담자의 원문은 읽을 수 없어야 하며, 담당 상담사는 공유된 리포트만 볼 수 있어야 한다.
- [ ] 리포트의 숨김 항목·공유 취소가 상담사 화면에 반영되는지 확인한다.
- [ ] 다른 기기에서 같은 실제 계정으로 로그인해 기록이 동기화되는지 확인한다.

## DB 담당자에게 받을 자료

- 작업 저장소 URL, 대상 브랜치, 최신 SQL·마이그레이션 또는 해당 파일 경로.
- 기존 규격에서 변경한 테이블·컬럼·RPC 인자·반환값.
- Auth의 이메일 인증과 리다이렉트 주소 설정 방침.
- 공동 테스트용 프로젝트 URL과 브라우저 공개용 키의 설정 방법. service_role·LLM 비밀키는 자료나 채팅에 붙여 넣지 않는다.

담당자의 최신본을 받은 뒤 필요한 DB 변경은 새 마이그레이션으로 통합하고 실제 테스트 DB에서 위 항목을 검증한다.

## 초대코드 필수 가입 추가 (2026-11-12)

새 파일: `supabase/migrations/20261112000001_invite_signup_functions.sql`.
기존 SQL은 수정하지 않았으며, 실제 프로젝트에는 아직 적용하지 않았다.

1. 가입 전 `validate_invite(p_code)`는 미사용·미예약·상담사 발급 코드인지 확인하고 boolean만 반환한다. 이 단계는 코드를 소모하지 않는다.
2. 웹은 Supabase `auth.signUp`의 `options.data.invite_code`에 확인한 코드를 전달한다.
3. `auth.users`의 AFTER INSERT 트리거는 코드를 잠그고 `invites.reserved_user_id`에 새 사용자 UUID를 예약한다. 코드 누락·오류·예약·사용 완료 시 계정 생성 트랜잭션을 거절한다. 화면 우회 호출도 차단한다.
4. 가입 후 `onboard`는 서버에 예약된 코드를 이용해 프로필·펫·동의·담당 상담사 연결을 한 트랜잭션으로 저장한다. 사용자가 변경할 수 있는 사용자 메타데이터로 담당자를 다시 고르지 않는다.
5. 코드 한 개는 신규 계정 한 개에 사용한다. 이메일 미인증·가입 중단 계정도 예약을 유지하므로, 다른 내담자에게는 상담사가 새 코드를 발급한다. 무인 만료·자동 회수는 구현하지 않았다.

RLS는 기존 정책을 유지한다. 익명 사용자에게 `invites` 테이블을 공개하지 않는다.
클라이언트는 `redeem_invite`를 별도로 호출하지 않는다. 기존 함수 인자는 유지하고, 재시도 시 같은 본인의 코드에는 성공하도록 했다.
새 `Invite` 타입은 `web/src/lib/types.ts`에 반영했다.

### 관리자·상담사 계정 준비

기존에 가입된 계정과 프로필은 보존한다. 신규 상담사 등 관리자가 직접 준비하는 계정은 서버/Admin API의 **app_metadata**에 `maumpet_admin_created: true`를 지정해 발급하고, 관리자가 상담사 프로필을 별도로 생성한다. 이 표시는 자체로 상담사 권한을 주지 않는다.
일반 가입의 **user_metadata**에 같은 값을 넣어도 우회할 수 없다. 브라우저에는 service_role 키를 넣지 않는다.
기존 README의 일반 가입 후 역할 변경 방식은 유효한 내담자 초대코드를 쓰는 경우에만 가능하므로, 최초 상담사는 관리자 방식으로 준비한다.

### 검증 결과와 실제 적용 전 확인

- 운영·데모 웹 빌드 및 데모 자동 테스트를 실행한다.
- `supabase/tests/invite_signup.sql`: 무코드·오코드 거절, 가짜 관리자 표시 거절, 코드 예약·중복 가입 거절, 메타데이터 변경 방지, 온보딩·담당 연결·재시도·동의·롤백을 검사한다. 테스트 전용 DB에서 실행하며 끝에 롤백한다.
- 임시 로컬 PGlite(PostgreSQL)에서 최소 Auth 스키마·역할·RLS와 함께 전체 마이그레이션, 신규 가입 SQL 테스트 및 기존 `supabase/tests/demo.sql`을 통과했다. 실제 Supabase Auth HTTP 요청·메일 발송까지 검증한 것은 아니다.
- DB 담당자는 최신 스키마 및 기존 `auth.users` 트리거와 충돌 여부를 검토한 뒤 테스트 프로젝트에 적용하고, 실제 signUp·이메일 확인·로그인·상담사 연결을 확인한다. DB 마이그레이션과 프론트엔드 변경을 함께 반영해야 한다.
- 코드 확인 RPC의 요청 빈도 제한은 이 SQL에 포함되지 않았다. 실제 공개 가입에서는 Supabase Auth의 제한과 별도로 해당 RPC의 호출 제한을 검토한다.

참고: [Supabase 가입 메타데이터](https://supabase.com/docs/reference/javascript/auth-signup), [가입 트리거](https://supabase.com/docs/guides/auth/managing-user-data).

## 코드·이름·전화번호 대조 추가 (2026-11-12)

후속 마이그레이션 `20261112000002_invite_identity_functions.sql`을 위 마이그레이션 다음에 적용한다. 아직 실제 Supabase에는 연결·적용하지 않았다.

- 상담사: `create_invite(p_name, p_phone)`로 초대 대상 정보를 등록하고 코드를 발급한다.
- 가입자: `validate_invite(p_code, p_name, p_phone)`로 세 정보가 일치하는지 확인한다. 어떤 항목이 틀렸는지는 응답하지 않는다.
- Auth 가입에는 `options.data`로 `invite_code`, `invite_name`, `invite_phone`을 보낸다. BEFORE INSERT 트리거가 다시 비교하고, 불일치하면 계정 생성과 코드 예약을 모두 거절한다.
- 검증된 이름·전화번호는 Auth 사용자 메타데이터에서 제거한 뒤 저장한다. 상담사에게 한정된 기존 `invites` RLS 아래 등록 정보를 보관한다. 프로필·앱·리포트·LLM에는 이 이름·전화번호를 사용하지 않는다.
- 코드만 받는 구형 `validate_invite(text)`는 false를 반환하고, 인자 없는 구형 `create_invite()`는 거절한다.
- 등록 정보가 없는 기존 미사용 코드는 새 가입에 사용할 수 없다. 이름·전화번호를 입력해 새 코드를 발급한다. 이미 가입한 사용자·담당 관계·기록은 유지한다.
- 이름은 앞뒤 공백을 제거하고 연속 공백을 하나로 합친 뒤 일치 비교한다. 전화번호는 공백·하이픈·괄호·점·더하기 기호를 제거한 숫자열(9~15자리)로 비교한다. 국가번호와 국내번호를 자동 변환하지는 않는다.
- 이는 상담사 사전 등록 정보 대조이며 SMS 인증이나 통신사 본인확인 기능은 아니다.
- 고정 예시 `DEMO01`은 `체험내담자`, `01000000000`과만 일치한다. 데모에서 상담사가 발급한 다른 코드는 1회 사용 후 예약된다. 브라우저 데모의 역할 전환은 실제 접근 제어가 아니므로 가상 정보만 사용한다.

### 추가 검증

- 데모 테스트: 이름만 불일치, 번호만 불일치, 코드만 전송, 직접 signUp 호출, 상담사 사전 등록·정규화·1회 사용을 검증한다.
- PostgreSQL 테스트: 동일 조건의 DB 거절, 미일치 시 예약 보존, 일반 내담자의 코드 발급 거절, Auth 메타데이터의 이름·번호 제거, 기존 SQL 테스트 회귀를 검증한다.
- 임시 PGlite PostgreSQL에서 전체 마이그레이션과 `invite_signup.sql`·`demo.sql`을 통과했다. 실제 Supabase Auth·이메일·운영 DB는 별도 검증이 필요하다.

## 4주 테스트 용량 가정

참여 인원 30명 이하, 28일, 사진·영상 업로드 없음, 매일 마음 체크 1건·기본 미션 3종 전부, 주간 미션 3종·주 1회, 지정 미션·시즌 1회 기준이다.

- 마음 체크: 30 × 28 = 840행.
- 미션 로그: 30 × (28 × 3 + 4 × 3 + 1) = 2,910행.
- 경험치 원장: 마음 체크와 각 미션을 합쳐 최대 약 3,750행(같은 요청 반복 전송에 따른 기존 SQL 중복은 제외).
- 여기에 프로필·시즌·아이템 보유·동의·리포트가 더해진다. 이미지 에셋은 웹 배포 파일로 제공하므로 사용자마다 DB에 복제하지 않는다.

이는 논리 행 수 계산이며 실제 저장 바이트를 측정한 값은 아니다. 현재처럼 짧은 텍스트 중심이면 무료 DB 500MB 내에 충분히 들어갈 것으로 예상한다. 실DB 연결 후 DB 크기·전송량을 확인한다. 동일 코드/함수라도 DB 담당자가 사진·대용량 로그 등을 추가하면 다시 산정한다.

## 미션 보상 가구와 배치 저장

`20261112000003_room_placement_functions.sql`은 `inventory.placed boolean not null default false`와 `set_room_item(p_item,p_placed)`를 추가한다. 아직 실제 DB에는 적용하지 않았다.
기존 `items` ID와 미션의 보상 연결은 유지하면서 책상·소파 등의 표시 이름을 갱신한다. `seed.sql`에도 같은 이름을 반영했다.
새 보유품은 자동 배치하지 않는다. 최초/기존 보유품 모두 보관 상태로 시작하고, 본인 보유품만 RPC로 배치·보관한다. 아이템을 얻은 기록·경험치·보유권은 그대로다.
화면은 배치 여부가 없는 구버전 데이터도 보관 상태로 읽는다. 실제 배치 RPC를 쓰려면 신규 마이그레이션이 필요하다.
`supabase/tests/room_placement.sql`은 미획득·타인 보유품 배치 거절, 익명 실행 거절, 미션 획득 후 기본 미배치, 반복 배치, 보관, 보상 불변을 검증한다. 임시 PGlite PostgreSQL에서 기존 SQL 테스트와 함께 통과했다.

### 자유 배치 좌표

다음으로 `20261112000004_room_free_placement_functions.sql`을 적용한다. `inventory.placement jsonb`에 `{surface,x,y,z,rotation}`을 저장한다. surface는 `floor`/`left`/`back`, rotation은 각도 단위다. 좌표가 없는 기존 배치품은 프론트의 기본 위치로 표시한다.
`set_room_placement(p_item text,p_placement jsonb)`는 본인 보유품만 검증한 뒤 `placed=true`와 좌표를 함께 저장한다. 가구 크기·방 경계·벽/바닥 구분·90도 회전을 DB에서도 검사한다. `set_room_item(...,false)`는 좌표를 보존하며 보관한다. RLS·보상 규칙은 유지한다.
`supabase/tests/room_free_placement.sql`은 좌표 저장·보관 후 유지·잘못된 좌표·소유권·익명 거절·보상 불변을 검사한다. 전체 SQL 테스트를 임시 PGlite에서 통과했다. 실제 DB에는 아직 연결하거나 적용하지 않았다.

## 코인 상점 (최신 보상 규칙)

### 착용 소품 추가

최신 구성은 `20261112000007_wardrobe_functions.sql`까지 적용하고 현재 `seed.sql`을 실행한다. `items.wear_slot`은 `head`/`body`/`lower`이며 `set_pet_accessory`는 같은 부위만 교체한다. 상세 ID 매핑과 마이그레이션 정책은 [ITEM-CATALOG.md](ITEM-CATALOG.md)에 있다. 소파·책상만 배치하고 나머지 5개는 착용품이다. 기존 보유권은 유지하고 이전 장식 좌표만 비운다. 실제 DB 적용 전까지는 아래 초기 소품 단일 착용 설명 대신 이 규칙을 기준으로 통합한다.

`20261112000006_pet_accessory_functions.sql`을 순서대로 추가 적용한다. `inventory.equipped boolean default false`와 `set_pet_accessory(p_item,p_equipped)`를 추가한다. 기존 RLS를 유지하고 본인 보유 소품만 착용 가능하며 펫 행 잠금으로 동시에 한 소품만 착용한다. 착용에는 잔액/XP 변화가 없다. DB 트리거는 소품의 `placed`/`placement` 저장 및 가구의 `equipped=true`를 거절한다.
기존 `sneakers` ID를 선글라스(`slot=accessory`, `image=sunglasses.svg`)로 전환하여 보유권·코인을 보존하고 과거 바닥 좌표만 해제한다. 구매 가격은 동일한 30코인이다. `pet_accessory.sql`과 기존 전체 SQL 테스트 및 데모 테스트 21개를 통과했다. 실제 DB 적용은 아직 하지 않았다.

`20261112000005_coin_shop_functions.sql`을 추가 적용한다. 실제 DB에는 아직 미적용 상태다.

- `missions.coins`: 일일 5, 주간·상담사 10. `items.price`: 모든 가구 30. `seed.sql`을 재실행해도 같은 금액이다.
- `coin_wallets(client_id,balance)`: 자기 지갑만 SELECT하는 RLS를 적용한다. 클라이언트 직접 쓰기는 금지한다. 초기 잔액은 0이며 과거 기록 소급 지급은 없다.
- `complete_mission`: 새 완료만 기록하고 코인을 지급한다. 일일/월요일 주간/시즌별 중복을 막으며 사용자 펫과 지갑 행 잠금으로 동시 요청을 직렬화한다. 반환 JSON에 `gained_coins`, `balance`를 추가한다. XP 정책은 유지하고 `new_item`은 null이다.
- `purchase_item(p_item)`: 가격을 DB에서 읽고, 본인 지갑 잠금 후 보유 여부와 잔액을 검증한다. 코인 차감과 보관함 추가가 같은 트랜잭션에서 실행된다. 실패 시 모두 롤백한다. 반환은 `{item_id,balance}`다. 프론트 가격 인자는 받지 않는다.
- 기존 `inventory` 보유품·배치와 미션 이력은 보존한다. `missions.item_id`는 과거 시연 데이터 출처용으로만 남기며 새 보상을 지급하지 않는다.
- 데모 테스트 20개 및 `coin_shop.sql`과 기존 SQL 테스트를 임시 PostgreSQL에서 통과했다. 실제 Supabase의 동시 HTTP 요청·운영 데이터는 연결 단계에서 추가 검증한다.


## 최신 착용 종류 확장

`20261112000008_wardrobe_variants_functions.sql`까지 적용한 뒤 현재 `seed.sql`을 실행한다. `items.wear_slot`의 허용값은 `eyes`/`hat`/`body`/`lower`다. 기존 head 아이템은 안경 또는 모자로 옮겨지며 착용 상태와 잔액을 유지한다. 옷·신발 각 두 개를 새로 추가해 각각 세 종류를 제공한다. 같은 wear_slot만 해제하는 기존 RPC와 RLS를 유지하므로 네 종류를 함께 착용할 수 있다. 이전 문서의 head 단일 착용 규칙 대신 이 규칙을 따른다. 전체 SQL 테스트를 임시 PostgreSQL에서 통과했으며 실제 DB에는 아직 적용하지 않았다.


캡모자 추가: `20261112000009_cap_functions.sql`은 `cap`(하늘색 캡모자, 30코인, wear_slot=hat)을 추가한다. 기존 구매·착용 RPC/RLS를 재사용한다. seed.sql과 프론트 카탈로그를 함께 갱신했으며 전체 SQL 테스트를 통과했다. 실제 DB 미적용 상태다.


성장 단계 확장: `20261112000010_pet_growth_functions.sql`까지 적용한다. 기존 XP로 1~10단계를 재계산하며 코인·보유품·착용·기록은 보존한다. 자세한 XP 기준과 검증은 `docs/PET-GROWTH.md`를 따른다. 실제 DB에는 아직 적용하지 않았다.


침대 추가: `20261112000011_bed_functions.sql`은 bed(포근한 침대, 30코인, wear_slot=null)를 추가하고 배치 RPC의 반폭 .9/반깊이 1.42 및 회전 규격을 검사한다. 기존 지갑·구매·RLS·착용 제약은 유지한다. 눕기는 화면 동작이며 DB 보상/활동 기록을 생성하지 않는다. 데모 테스트 24개와 전체 SQL 테스트 9개 파일을 통과했으며 실제 DB에는 아직 적용하지 않았다.
