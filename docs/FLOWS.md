# 요청 흐름

GitHub와 VS Code(Mermaid 확장)에서 그림으로 보인다.

## 전체 구조

```mermaid
flowchart TB
  client["내담자 앱<br/>React PWA (폰)"]
  counselor["상담사 화면<br/>같은 React 앱"]
  subgraph supa["Supabase (BaaS, 빌려 쓰는 서버)"]
    auth["Auth<br/>로그인·토큰"]
    db["PostgreSQL<br/>테이블"]
    fn["DB 함수<br/>경험치·아이템·초대·공유"]
    rls["RLS<br/>누가 뭘 보나"]
  end
  ai["FastAPI (직접 만든 서버)<br/>리포트 집계·요약"]
  llm["LLM API<br/>Gemini 등 1개"]

  client -->|"rpc / select (anon 키)"| supa
  counselor -->|"rpc / select (anon 키)"| supa
  client -->|"POST /reports/draft (사용자 토큰)"| ai
  ai <-->|"service_role 키"| supa
  ai --> llm
```

## 가입·초대코드 연결

```mermaid
sequenceDiagram
  participant C as 상담사 화면
  participant U as 내담자 폰
  participant A as Supabase Auth
  participant F as DB 함수
  C->>F: rpc create_invite()
  F-->>C: 6자리 코드 (예: K7M2QX)
  Note over C,U: 상담사가 코드를 말로/종이로 전달
  U->>A: signUp(email, password)
  A-->>U: 세션 토큰
  U->>F: rpc onboard(닉네임, 펫 이름, 민감정보 동의)
  F-->>U: profiles·pets·consents 생성
  U->>F: rpc redeem_invite(code)
  F-->>U: assignments 생성, org_id = 상담사 기관
  U->>F: rpc start_season(내 id, 다음 상담일)
  F-->>U: 진행 중 시즌 1개
```

## 미션 완료 (마음 체크도 같은 구조)

```mermaid
sequenceDiagram
  participant P as 폰 (React)
  participant A as Supabase Auth
  participant F as DB 함수 complete_mission
  participant T as DB 테이블
  P->>A: rpc complete_mission('walk') + 토큰
  A->>F: uid 확인 후 실행
  F->>T: 이미 했나? (기본: 오늘 / 주간: 이번 주 / 지정: 이번 시즌)
  F->>T: mission_logs insert
  alt 처음이면
    F->>T: 하루 상한 확인 (기본 미션·체크 합계 ≤ 20)
    F->>T: xp_ledger insert, pets.xp·stage 갱신
  end
  F->>T: 첫 완료면 inventory insert (운동화)
  F-->>P: {gained_xp, xp, stage, new_item}
  P->>P: 펫 애니메이션·토스트
```

## 상담 전 리포트

```mermaid
sequenceDiagram
  participant P as 내담자 폰
  participant S as FastAPI
  participant D as Supabase
  participant L as LLM API
  participant C as 상담사 화면
  P->>S: POST /reports/draft {season_id} + 토큰
  S->>D: GET /auth/v1/user (토큰 확인)
  D-->>S: user id
  S->>D: seasons·check_ins·mission_logs 조회 (client_id 조건)
  D-->>S: 시즌 기록
  S->>S: 통계 계산 (기록 일수, 기분 흐름, 감정 순위, 미션 횟수)
  opt LLM_PROVIDER 설정됨
    S->>L: 기록만 전송 (닉네임·이메일 제외)
    L-->>S: {"summary", "themes"} JSON
  end
  S->>D: reports upsert (shared_at = null)
  S-->>P: 리포트 초안
  P->>D: rpc review_report(숨김 항목, 메모, 공유=true)
  D-->>P: shared_at 기록
  C->>D: select reports (RLS: 담당 + 공유된 것만)
  D-->>C: 리포트 (숨긴 항목은 화면에서 제외)
```
