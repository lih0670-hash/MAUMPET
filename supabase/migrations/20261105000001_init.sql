-- =====================================================================
-- 마음펫 DB v1: 테이블 + RLS(행 단위 권한)
-- 규칙
--   * 내담자는 자기 행만 본다.
--   * 상담사는 담당 내담자의 "공유된" 리포트와 시즌 정보만 본다.
--   * 경험치·아이템은 화면에서 직접 쓰지 않는다. 반드시 DB 함수(다음 파일)로만 바뀐다.
--   * AI 서비스는 service_role 키로 접근하므로 RLS를 우회한다. 키는 서버에만 둔다.
-- =====================================================================

-- ---------- 기관 ----------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  benefit_enabled boolean not null default false,   -- 기관 혜택 슬롯 (MVP에서는 항상 false)
  created_at timestamptz not null default now()
);

-- ---------- 사용자 프로필 ----------
-- 실명은 저장하지 않는다. 상담사 계정은 대시보드에서 role 을 'counselor' 로 직접 바꾼다.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  org_id uuid references public.organizations (id),
  role text not null default 'client' check (role in ('client', 'counselor')),
  nickname text not null check (char_length(nickname) between 1 and 20),
  created_at timestamptz not null default now()
);

-- ---------- 상담사-내담자 연결 ----------
create table public.invites (
  code text primary key check (code ~ '^[0-9A-Z]{6}$'),
  counselor_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  redeemed_by uuid references public.profiles (id),
  redeemed_at timestamptz
);

create table public.assignments (
  client_id uuid primary key references public.profiles (id) on delete cascade,  -- 내담자당 상담사 1명
  counselor_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------- 시즌 = 상담과 다음 상담 사이 ----------
create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  start_date date not null default (now() at time zone 'Asia/Seoul')::date,
  next_session_date date,
  status text not null default 'active' check (status in ('active', 'closed')),
  assigned_mission text,        -- 상담사 지정 미션 (Should)
  counselor_note text,          -- 상담사 응원 한 줄 (Should)
  created_at timestamptz not null default now()
);
create unique index seasons_one_active_per_client on public.seasons (client_id) where status = 'active';

-- ---------- 마음 체크 (하루 1건) ----------
create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  season_id uuid references public.seasons (id) on delete set null,
  day date not null,
  mood smallint not null check (mood between 1 and 5),
  emotion_tags text[] not null default '{}',
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  unique (client_id, day)
);

-- ---------- 미션·아이템 (템플릿, seed.sql 에서 채움) ----------
create table public.items (
  id text primary key,
  name text not null,
  slot text not null,           -- 방 안의 고정 자리 이름 (web/src/lib/room.ts 와 맞춘다)
  image text not null           -- web/public/items/ 아래 파일명
);

create table public.missions (
  id text primary key,
  kind text not null check (kind in ('basic', 'weekly', 'assigned')),
  title text not null,
  description text not null default '',
  xp int not null check (xp > 0),
  item_id text references public.items (id),
  sort int not null default 0
);

create table public.mission_logs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  season_id uuid references public.seasons (id) on delete set null,
  mission_id text not null references public.missions (id),
  day date not null,
  created_at timestamptz not null default now()
);
create index mission_logs_client_day on public.mission_logs (client_id, day);

-- ---------- 펫·인벤토리·경험치 ----------
create table public.pets (
  client_id uuid primary key references public.profiles (id) on delete cascade,
  species text not null default 'sprout',
  name text not null check (char_length(name) between 1 and 12),
  xp int not null default 0,
  stage smallint not null default 1 check (stage between 1 and 3),
  created_at timestamptz not null default now()
);

create table public.inventory (
  client_id uuid not null references public.profiles (id) on delete cascade,
  item_id text not null references public.items (id),
  acquired_at timestamptz not null default now(),
  primary key (client_id, item_id)
);

-- 하루 경험치 상한을 계산하기 위한 기록
create table public.xp_ledger (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  amount int not null,
  source text not null,         -- 'check_in' | 'mission:<id>'
  capped boolean not null,      -- true = 하루 상한(20)에 포함
  created_at timestamptz not null default now()
);
create index xp_ledger_client_day on public.xp_ledger (client_id, day);

-- ---------- 상담 전 리포트 ----------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null unique references public.seasons (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  stats jsonb not null default '{}',
  summary text,                 -- LLM 요약 (실패하면 null, 통계만 보여준다)
  safety_flag boolean not null default false,
  client_note text check (char_length(client_note) <= 500),  -- "상담에서 말하고 싶은 것"
  hidden_fields text[] not null default '{}',                 -- 내담자가 숨긴 항목
  shared_at timestamptz,        -- null 이면 상담사는 볼 수 없다
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 동의 이력 ----------
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('service', 'sensitive_data')),
  version text not null,
  agreed_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.organizations enable row level security;
alter table public.profiles      enable row level security;
alter table public.invites       enable row level security;
alter table public.assignments   enable row level security;
alter table public.seasons       enable row level security;
alter table public.check_ins     enable row level security;
alter table public.items         enable row level security;
alter table public.missions      enable row level security;
alter table public.mission_logs  enable row level security;
alter table public.pets          enable row level security;
alter table public.inventory     enable row level security;
alter table public.xp_ledger     enable row level security;
alter table public.reports       enable row level security;
alter table public.consents      enable row level security;

-- 담당 관계 확인용 (RLS 안에서 재귀를 피하려고 security definer)
create or replace function public.is_counselor_of(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from assignments a where a.client_id = p_client and a.counselor_id = auth.uid());
$$;

create or replace function public.is_counselor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'counselor');
$$;

-- 공용 읽기
create policy "read orgs"     on public.organizations for select to authenticated using (true);
create policy "read items"    on public.items         for select to authenticated using (true);
create policy "read missions" on public.missions      for select to authenticated using (true);

-- 프로필: 본인 + 담당 내담자. 가입 시 본인 프로필(client)만 만들 수 있다.
create policy "profile self read"      on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_counselor_of(id));
create policy "profile self insert"    on public.profiles for insert to authenticated
  with check (id = auth.uid() and role = 'client');
create policy "profile self update"    on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
-- 본인이 바꿀 수 있는 컬럼은 닉네임뿐 (role 을 스스로 counselor 로 못 바꾸게)
revoke update on public.profiles from authenticated;
grant update (nickname) on public.profiles to authenticated;

-- 초대코드: 상담사가 만들고 본인 것만 본다. 사용은 redeem_invite() 로만.
create policy "invite counselor read"   on public.invites for select to authenticated using (counselor_id = auth.uid());
create policy "invite counselor create" on public.invites for insert to authenticated
  with check (counselor_id = auth.uid() and public.is_counselor());

-- 담당 관계: 당사자만 읽기
create policy "assignment read" on public.assignments for select to authenticated
  using (client_id = auth.uid() or counselor_id = auth.uid());

-- 시즌: 내담자는 자기 것 읽기/만들기/수정, 상담사는 담당 내담자 것 읽기/수정
create policy "season client read"   on public.seasons for select to authenticated
  using (client_id = auth.uid() or public.is_counselor_of(client_id));
create policy "season client insert" on public.seasons for insert to authenticated
  with check (client_id = auth.uid());
create policy "season update"        on public.seasons for update to authenticated
  using (client_id = auth.uid() or public.is_counselor_of(client_id));

-- 기록류: 본인만 읽기 (쓰기는 함수로만)
create policy "checkin self read"  on public.check_ins    for select to authenticated using (client_id = auth.uid());
create policy "mlog self read"     on public.mission_logs for select to authenticated using (client_id = auth.uid());
create policy "pet self read"      on public.pets         for select to authenticated using (client_id = auth.uid());
create policy "inv self read"      on public.inventory    for select to authenticated using (client_id = auth.uid());
create policy "xp self read"       on public.xp_ledger    for select to authenticated using (client_id = auth.uid());

-- 리포트: 내담자는 자기 것 읽기, 상담사는 공유된 것만 읽기
-- 숨기기·메모·공유는 review_report() 함수로만 (요약·통계를 내담자가 고칠 수 없게)
create policy "report client read"    on public.reports for select to authenticated using (client_id = auth.uid());
create policy "report counselor read" on public.reports for select to authenticated
  using (shared_at is not null and public.is_counselor_of(client_id));

-- 동의: 본인만
create policy "consent self read"   on public.consents for select to authenticated using (client_id = auth.uid());
create policy "consent self insert" on public.consents for insert to authenticated with check (client_id = auth.uid());
create policy "consent self update" on public.consents for update to authenticated using (client_id = auth.uid());
