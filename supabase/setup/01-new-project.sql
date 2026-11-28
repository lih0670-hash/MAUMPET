-- Generated from migrations and seed. NEW, EMPTY PROJECT ONLY.
-- This file never contains credentials, users or sample personal records.
begin;
do $$ begin
  if to_regclass('public.profiles') is not null or to_regclass('public.pets') is not null
    or to_regclass('public.invites') is not null then
    raise exception 'This database already contains app tables. Apply only missing migrations instead.';
  end if;
end $$;

-- Source: migrations/20261105000001_init.sql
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


-- Source: migrations/20261105000002_functions.sql
-- =====================================================================
-- 마음펫 DB 함수 v1
-- 게임 규칙(경험치, 단계, 아이템)과 연결 규칙(초대코드, 공유)은 전부 여기에 둔다.
-- 화면은 supabase.rpc('함수이름', {...}) 로 호출만 한다.
--
-- 규칙 요약 (바꾸려면 아래 상수만 수정)
--   * 마음 체크 +10 XP, 하루 1회
--   * 기본 미션 +10 XP, 미션별 하루 1회
--   * 마음 체크 + 기본 미션 합계는 하루 20 XP 까지만 (기록은 저장되고 XP 만 0)
--   * 주간 미션 +20 XP, 미션별 주 1회, 하루 상한에 포함 안 됨
--   * 상담사 지정 미션 +20 XP, 시즌당 1회
--   * 단계: 1단계 0~99 / 2단계 100~299 / 3단계 300 이상
--   * 미션을 처음 완료하면 그 미션의 아이템 지급
--   * 기분 점수는 보상과 무관하다. 힘든 날도 같은 보상.
-- =====================================================================

create or replace function public.today_kst()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Seoul')::date;
$$;

create or replace function public.stage_for(p_xp int)
returns smallint language sql immutable as $$
  select case when p_xp >= 300 then 3 when p_xp >= 100 then 2 else 1 end::smallint;
$$;

-- 내부용: 경험치 지급. 하루 상한을 적용하고 실제로 받은 양을 돌려준다.
create or replace function public._award_xp(p_client uuid, p_amount int, p_source text, p_capped boolean)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_daily_cap constant int := 20;
  v_today date := today_kst();
  v_used int;
  v_gain int := p_amount;
begin
  if p_capped then
    select coalesce(sum(amount), 0) into v_used
      from xp_ledger where client_id = p_client and day = v_today and capped;
    v_gain := greatest(0, least(p_amount, v_daily_cap - v_used));
  end if;

  insert into xp_ledger (client_id, day, amount, source, capped)
  values (p_client, v_today, v_gain, p_source, p_capped);

  update pets set xp = xp + v_gain, stage = stage_for(xp + v_gain)
   where client_id = p_client;

  return v_gain;
end $$;
revoke all on function public._award_xp(uuid, int, text, boolean) from public, anon, authenticated;

-- 내부용: 현재 상태를 화면에 돌려줄 JSON
create or replace function public._pet_state(p_client uuid, p_gain int, p_new_item text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'gained_xp', p_gain,
    'xp', p.xp,
    'stage', p.stage,
    'new_item', p_new_item
  ) from pets p where p.client_id = p_client;
$$;
revoke all on function public._pet_state(uuid, int, text) from public, anon, authenticated;

-- ---------- 가입 직후: 프로필 + 펫 + 동의 ----------
create or replace function public.onboard(p_nickname text, p_pet_name text, p_sensitive_consent boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not p_sensitive_consent then raise exception '민감정보 처리 동의가 필요합니다'; end if;

  insert into profiles (id, nickname) values (auth.uid(), p_nickname)
  on conflict (id) do update set nickname = excluded.nickname;

  insert into pets (client_id, name) values (auth.uid(), p_pet_name)
  on conflict (client_id) do nothing;

  insert into consents (client_id, type, version) values
    (auth.uid(), 'service', 'v0.1'),
    (auth.uid(), 'sensitive_data', 'v0.1');
end $$;

-- ---------- 초대코드 ----------
create or replace function public.create_invite()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if not is_counselor() then raise exception '상담사만 초대코드를 만들 수 있습니다'; end if;
  loop
    -- 헷갈리는 글자(0, O, 1, I, L) 제외
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', (floor(random() * 31) + 1)::int, 1), '')
      into v_code from generate_series(1, 6);
    exit when not exists (select 1 from invites where code = v_code);
  end loop;
  insert into invites (code, counselor_id) values (v_code, auth.uid());
  return v_code;
end $$;

create or replace function public.redeem_invite(p_code text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_inv invites%rowtype;
begin
  select * into v_inv from invites where code = upper(trim(p_code)) for update;
  if not found then raise exception '초대코드를 찾을 수 없습니다'; end if;
  if v_inv.redeemed_by is not null then raise exception '이미 사용된 초대코드입니다'; end if;

  insert into assignments (client_id, counselor_id) values (auth.uid(), v_inv.counselor_id)
  on conflict (client_id) do update set counselor_id = excluded.counselor_id, created_at = now();

  update profiles p set org_id = c.org_id
    from profiles c where p.id = auth.uid() and c.id = v_inv.counselor_id;

  update invites set redeemed_by = auth.uid(), redeemed_at = now() where code = v_inv.code;
end $$;

-- ---------- 시즌 ----------
-- 진행 중 시즌을 닫고 새 시즌을 연다. 내담자 본인 또는 담당 상담사가 호출.
create or replace function public.start_season(p_client uuid, p_next_session date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_client <> auth.uid() and not is_counselor_of(p_client) then
    raise exception '권한이 없습니다';
  end if;
  update seasons set status = 'closed' where client_id = p_client and status = 'active';
  insert into seasons (client_id, next_session_date) values (p_client, p_next_session) returning id into v_id;
  return v_id;
end $$;

-- ---------- 마음 체크 ----------
create or replace function public.submit_check_in(p_mood int, p_tags text[], p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_season uuid;
  v_gain int := 0;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  select id into v_season from seasons where client_id = v_me and status = 'active';

  insert into check_ins (client_id, season_id, day, mood, emotion_tags, note)
  values (v_me, v_season, today_kst(), p_mood, coalesce(p_tags, '{}'), nullif(trim(p_note), ''))
  on conflict (client_id, day) do update
    set mood = excluded.mood, emotion_tags = excluded.emotion_tags, note = excluded.note;

  -- 오늘 첫 체크일 때만 XP
  if not exists (select 1 from xp_ledger where client_id = v_me and day = today_kst() and source = 'check_in') then
    v_gain := _award_xp(v_me, 10, 'check_in', true);
  end if;

  return _pet_state(v_me, v_gain, null);
end $$;

-- ---------- 미션 완료 ----------
create or replace function public.complete_mission(p_mission_id text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_m missions%rowtype;
  v_season uuid;
  v_gain int := 0;
  v_new_item text;
  v_done boolean;
begin
  if v_me is null then raise exception 'not signed in'; end if;
  select * into v_m from missions where id = p_mission_id;
  if not found then raise exception '없는 미션입니다'; end if;
  select id into v_season from seasons where client_id = v_me and status = 'active';

  -- 이미 했는지 (기본: 오늘, 주간: 이번 주, 지정: 이번 시즌)
  select exists (
    select 1 from mission_logs l
     where l.client_id = v_me and l.mission_id = v_m.id
       and case v_m.kind
             when 'basic'    then l.day = today_kst()
             when 'weekly'   then date_trunc('week', l.day) = date_trunc('week', today_kst())
             when 'assigned' then l.season_id is not distinct from v_season
           end
  ) into v_done;

  insert into mission_logs (client_id, season_id, mission_id, day)
  values (v_me, v_season, v_m.id, today_kst());

  if not v_done then
    v_gain := _award_xp(v_me, v_m.xp, 'mission:' || v_m.id, v_m.kind = 'basic');
  end if;

  if v_m.item_id is not null then
    insert into inventory (client_id, item_id) values (v_me, v_m.item_id)
    on conflict do nothing
    returning item_id into v_new_item;
  end if;

  return _pet_state(v_me, v_gain, v_new_item);
end $$;

-- ---------- 리포트 확인·공유 (내담자) ----------
create or replace function public.review_report(p_report uuid, p_hidden text[], p_note text, p_summary text, p_share boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update reports
     set hidden_fields = coalesce(p_hidden, '{}'),
         client_note   = nullif(trim(p_note), ''),
         summary       = coalesce(p_summary, summary),
         shared_at     = case when p_share then coalesce(shared_at, now()) else null end,
         updated_at    = now()
   where id = p_report and client_id = auth.uid();
  if not found then raise exception '리포트를 찾을 수 없습니다'; end if;
end $$;

-- 로그인한 사용자만 공개 함수를 호출할 수 있게
revoke execute on function public.onboard(text, text, boolean)            from public, anon;
revoke execute on function public.create_invite()                          from public, anon;
revoke execute on function public.redeem_invite(text)                      from public, anon;
revoke execute on function public.start_season(uuid, date)                 from public, anon;
revoke execute on function public.submit_check_in(int, text[], text)       from public, anon;
revoke execute on function public.complete_mission(text)                   from public, anon;
revoke execute on function public.review_report(uuid, text[], text, text, boolean) from public, anon;
grant execute on function public.onboard(text, text, boolean)              to authenticated;
grant execute on function public.create_invite()                           to authenticated;
grant execute on function public.redeem_invite(text)                       to authenticated;
grant execute on function public.start_season(uuid, date)                  to authenticated;
grant execute on function public.submit_check_in(int, text[], text)        to authenticated;
grant execute on function public.complete_mission(text)                    to authenticated;
grant execute on function public.review_report(uuid, text[], text, text, boolean) to authenticated;


-- Source: migrations/20261107000001_demo_functions.sql
-- 과거 데모 기록에도 실제 보상 규칙을 적용한다. 공개 RPC의 인자는 유지한다.
-- _award_xp의 날짜만 분리: 게임 규칙은 이 함수 한 곳에 둔다.
create or replace function public._award_xp_on_day(
  p_client uuid, p_amount int, p_source text, p_capped boolean, p_day date
)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_daily_cap constant int := 20;
  v_used int;
  v_gain int := p_amount;
begin
  if p_capped then
    select coalesce(sum(amount), 0) into v_used
      from xp_ledger where client_id = p_client and day = p_day and capped;
    v_gain := greatest(0, least(p_amount, v_daily_cap - v_used));
  end if;
  insert into xp_ledger (client_id, day, amount, source, capped)
  values (p_client, p_day, v_gain, p_source, p_capped);
  update pets set xp = xp + v_gain, stage = stage_for(xp + v_gain)
   where client_id = p_client;
  return v_gain;
end $$;
revoke all on function public._award_xp_on_day(uuid, int, text, boolean, date)
  from public, anon, authenticated, service_role;

create or replace function public._award_xp(p_client uuid, p_amount int, p_source text, p_capped boolean)
returns int language sql security definer set search_path = public as $$
  select _award_xp_on_day(p_client, p_amount, p_source, p_capped, today_kst());
$$;
revoke all on function public._award_xp(uuid, int, text, boolean)
  from public, anon, authenticated, service_role;

-- 관리자 SQL Editor 전용. 앱에서 부르는 RPC가 아니다.
-- auth.users.raw_app_meta_data.maumpet_demo = true인 기존 온보딩 계정만 허용.
-- 해당 계정의 시즌/리포트/게임 기록을 대체한다. 계정·동의·담당 관계는 보존한다.
create or replace function public._seed_demo_client(p_client uuid, p_as_of date default public.today_kst())
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_season uuid := md5(p_client::text || ':maumpet-demo-season')::uuid;
  v_day date;
  v_stamp timestamptz;
  v_offset int;
  v_mood smallint;
  v_mission text;
  v_m missions%rowtype;
  v_missions text[];
  v_moods int[] := array[3, 2, 4, 3, 2, 1, 3, 4, 2, 3, 5, 4, 3, 2, 4, 3, 2, 5, 3, 4, 2];
  v_tags text[];
  v_notes text[] := array[
    '[데모] 할 일을 적어 두니 하루를 정리할 수 있었다.',
    '[데모] 약속을 앞두고 여러 생각이 들었다.',
    '[데모] 잠깐 걸으며 주변 풍경을 보았다.',
    '[데모] 오늘은 조용히 쉬는 시간을 가졌다.',
    '[데모] 친구와 짧게 안부를 나누었다.',
    '[데모] 해야 할 일이 많아 마음이 복잡했다.',
    '[데모] 좋아하는 음악을 들었다.'
  ];
begin
  if p_as_of is null or p_as_of > today_kst() then
    raise exception '기준일은 한국 시간 오늘 또는 과거 날짜여야 합니다';
  end if;
  -- 같은 계정의 동시 재실행도 직렬화한다. 일반 사용자를 자동으로 데모로 바꾸지 않는다.
  perform 1 from profiles where id = p_client and role = 'client' for update;
  if not found then raise exception '온보딩을 마친 데모 내담자 UUID가 필요합니다'; end if;
  if not exists (
    select 1 from auth.users where id = p_client
      and raw_app_meta_data @> '{"maumpet_demo": true}'::jsonb
  ) then
    raise exception '관리자가 maumpet_demo=true로 표시한 전용 계정만 초기화할 수 있습니다';
  end if;
  perform 1 from pets where client_id = p_client for update;
  if not found then raise exception '데모 계정의 펫이 없습니다. 먼저 온보딩을 완료하세요'; end if;
  if (select count(*) from missions where id in
      ('journal', 'walk', 'breath', 'gratitude', 'praise', 'reach_out', 'assigned')) <> 7 then
    raise exception '먼저 supabase/seed.sql을 실행하세요';
  end if;

  -- 전용 데모 계정만 삭제한다. 날짜가 바뀌어도 예전 가짜 기록이 누적되지 않는다.
  delete from reports where client_id = p_client;
  delete from check_ins where client_id = p_client;
  delete from mission_logs where client_id = p_client;
  delete from inventory where client_id = p_client;
  delete from xp_ledger where client_id = p_client;
  delete from seasons where client_id = p_client;
  update pets set xp = 0, stage = stage_for(0) where client_id = p_client;

  insert into seasons (id, client_id, start_date, next_session_date, assigned_mission, created_at)
  values (v_season, p_client, p_as_of - 21, p_as_of + 1,
    '[데모] 하루 중 편안했던 순간을 한 번 떠올려 보기',
    (p_as_of - 21)::timestamp at time zone 'Asia/Seoul');

  -- 어제까지 21일, 3일은 쉬는 날. 오늘의 체크·기본 미션은 시연 중 직접 완료한다.
  for v_offset in 0..20 loop
    if v_offset in (4, 10, 16) then continue; end if;
    v_day := p_as_of - 21 + v_offset;
    v_stamp := (v_day + time '19:00') at time zone 'Asia/Seoul';
    v_mood := v_moods[v_offset + 1];
    v_tags := case v_mood
      when 1 then array['무기력', '외로움']
      when 2 then array['불안', '답답함']
      when 3 then array['기대됨']
      when 4 then array['편안함', '고마움']
      else array['뿌듯함', '고마움'] end;
    insert into check_ins (id, client_id, season_id, day, mood, emotion_tags, note, created_at)
    values (md5(p_client::text || ':demo-check:' || v_day::text)::uuid,
      p_client, v_season, v_day, v_mood, v_tags,
      v_notes[v_offset % array_length(v_notes, 1) + 1], v_stamp);
    perform _award_xp_on_day(p_client, 10, 'check_in', true, v_day);

    v_missions := array[(array['journal', 'walk', 'breath'])[v_offset % 3 + 1]];
    -- 일부 날은 기본 미션 2개: 두 번째 기록도 남고 추가 XP는 상한으로 0.
    if v_offset % 2 = 0 then
      v_missions := v_missions || (array['journal', 'walk', 'breath'])[(v_offset + 1) % 3 + 1];
    end if;
    -- 정확히 7일 간격이므로 각 주간 미션은 한국 달력의 같은 주에 중복되지 않는다.
    if v_offset in (5, 12, 19) then
      v_missions := v_missions || array['gratitude', 'praise', 'reach_out'];
    end if;
    if v_offset = 20 then v_missions := v_missions || array['assigned']; end if;

    foreach v_mission in array v_missions loop
      select * into strict v_m from missions where id = v_mission;
      insert into mission_logs (id, client_id, season_id, mission_id, day, created_at)
      values (md5(p_client::text || ':demo-mission:' || v_day::text || ':' || v_m.id)::uuid,
        p_client, v_season, v_m.id, v_day, v_stamp + interval '10 minutes');
      perform _award_xp_on_day(p_client, v_m.xp, 'mission:' || v_m.id, v_m.kind = 'basic', v_day);
      if v_m.item_id is not null then
        insert into inventory (client_id, item_id, acquired_at)
        values (p_client, v_m.item_id, v_stamp + interval '10 minutes')
        on conflict (client_id, item_id) do nothing;
      end if;
    end loop;
  end loop;
  -- 과거 XP 이벤트의 타임스탬프도 실제 기록 날짜와 맞춘다.
  update xp_ledger set created_at =
    (day + case when source = 'check_in' then time '19:00' else time '19:10' end) at time zone 'Asia/Seoul'
    where client_id = p_client;

  return jsonb_build_object(
    'client_id', p_client, 'season_id', v_season, 'period_start', p_as_of - 21,
    'period_end', p_as_of - 1, 'next_session_date', p_as_of + 1,
    'check_ins', (select count(*) from check_ins where client_id = p_client),
    'mission_logs', (select count(*) from mission_logs where client_id = p_client),
    'inventory', (select count(*) from inventory where client_id = p_client),
    'xp', (select xp from pets where client_id = p_client),
    'stage', (select stage from pets where client_id = p_client)
  );
end $$;
revoke all on function public._seed_demo_client(uuid, date)
  from public, anon, authenticated, service_role;


-- Source: migrations/20261112000001_invite_signup_functions.sql
-- DB 담당자가 테스트 DB에서 검증한 후 적용한다. 기존 데이터는 유지한다.
-- 신규 내담자: 코드 사전 확인 → Auth 가입 시 예약 → 온보딩과 담당 연결을 한 트랜잭션으로 처리.

alter table public.invites
  add column reserved_user_id uuid references auth.users(id) on delete set null;
create unique index invites_one_reservation_per_user
  on public.invites(reserved_user_id) where reserved_user_id is not null;
-- invites의 기존 RLS는 유지하며 anon에 테이블 조회 권한을 추가하지 않는다.

create function public.validate_invite(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = upper(trim(p_code)) and i.redeemed_by is null and i.reserved_user_id is null
  );
$$;
revoke all on function public.validate_invite(text) from public;
grant execute on function public.validate_invite(text) to anon, authenticated;

-- 공개 signUp API를 직접 호출해도 코드 없는 계정이 만들어지지 않도록 DB에서 강제한다.
-- raw_user_meta_data는 사용자가 수정할 수 있으므로 이후 연결 판단은 반드시 예약 컬럼을 사용한다.
create function public.reserve_signup_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(trim(new.raw_user_meta_data ->> 'invite_code'));
  v_inv public.invites%rowtype;
begin
  -- 관리자 전용 계정 생성/테스트 픽스처. app metadata는 일반 사용자가 설정할 수 없다.
  -- 이 표시는 역할 권한을 부여하지 않는다. 상담사 프로필은 관리자가 별도로 만든다.
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = v_code for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null then
    raise exception '사용할 수 없는 상담사 초대코드입니다';
  end if;
  update public.invites set reserved_user_id = new.id where code = v_inv.code;
  return new;
end $$;
revoke all on function public.reserve_signup_invite() from public, anon, authenticated;
create trigger maumpet_reserve_signup_invite
  after insert on auth.users for each row execute function public.reserve_signup_invite();

create or replace function public.redeem_invite(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_inv public.invites%rowtype;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = upper(trim(p_code)) for update of i;
  if not found then raise exception '사용할 수 없는 상담사 초대코드입니다'; end if;
  if v_inv.reserved_user_id is not null and v_inv.reserved_user_id <> v_me then
    raise exception '사용할 수 없는 상담사 초대코드입니다';
  end if;
  if v_inv.redeemed_by = v_me then return; end if;
  if v_inv.redeemed_by is not null then raise exception '이미 사용된 초대코드입니다'; end if;
  if not exists (select 1 from public.profiles where id = v_me and role = 'client') then
    raise exception '내담자 프로필이 필요합니다';
  end if;
  insert into public.assignments (client_id, counselor_id) values (v_me, v_inv.counselor_id)
    on conflict (client_id) do update set counselor_id = excluded.counselor_id, created_at = now();
  update public.profiles p set org_id = c.org_id
    from public.profiles c where p.id = v_me and c.id = v_inv.counselor_id;
  update public.invites set reserved_user_id = v_me, redeemed_by = v_me, redeemed_at = now()
    where code = v_inv.code;
end $$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- 기존 공개 인자를 유지한다. 클라이언트가 보내는 코드 대신 서버에 예약된 코드를 사용한다.
create or replace function public.onboard(p_nickname text, p_pet_name text, p_sensitive_consent boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_code text;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if p_sensitive_consent is distinct from true then raise exception '동의가 필요합니다'; end if;
  -- 같은 계정의 중복 온보딩 요청도 직렬화한다.
  perform 1 from auth.users where id = v_me for update;
  select code into v_code from public.invites where reserved_user_id = v_me for update;
  -- 기존에 가입을 마친 사용자의 프로필 갱신은 허용한다.
  if v_code is null and not exists (select 1 from public.profiles where id = v_me) then
    raise exception '상담사 초대코드 확인 후 가입해 주세요';
  end if;
  insert into public.profiles (id, nickname) values (v_me, p_nickname)
    on conflict (id) do update set nickname = excluded.nickname;
  insert into public.pets (client_id, name) values (v_me, p_pet_name)
    on conflict (client_id) do nothing;
  insert into public.consents (client_id, type, version)
    select v_me, t, 'v0.1' from unnest(array['service', 'sensitive_data']) t
    where not exists (select 1 from public.consents c
      where c.client_id = v_me and c.type = t and c.version = 'v0.1' and c.revoked_at is null);
  if v_code is not null then perform public.redeem_invite(v_code); end if;
end $$;
revoke all on function public.onboard(text, text, boolean) from public, anon;
grant execute on function public.onboard(text, text, boolean) to authenticated;



-- Source: migrations/20261112000002_invite_identity_functions.sql
-- 이름·전화번호는 초대 사전 등록/대조용이다. profiles에는 닉네임만 유지한다.
-- 기존 코드에는 등록 정보가 없으므로 새 화면에서 사용할 초대코드를 다시 발급한다.

alter table public.invites add column invitee_name text, add column invitee_phone text;
alter table public.invites add constraint invites_identity_pair check (
  (invitee_name is null and invitee_phone is null) or
  (invitee_name is not null and char_length(invitee_name) between 1 and 80
    and invitee_phone is not null and invitee_phone ~ '^[0-9]{9,15}$')
);
-- 기존 invites RLS 유지: 발급 상담사만 직접 조회, 익명 사용자는 테이블 접근 불가.

create function public._invite_name(p_value text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(btrim(p_value), '\s+', ' ', 'g');
$$;
create function public._invite_phone(p_value text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(p_value, '[[:space:]()+.\-]', '', 'g');
$$;
revoke all on function public._invite_name(text), public._invite_phone(text) from public, anon, authenticated;

-- 구형 화면/API가 코드만 보내는 요청은 실패하게 한다.
create or replace function public.validate_invite(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$ select false; $$;

create function public.validate_invite(p_code text, p_name text, p_phone text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = upper(trim(p_code)) and i.redeemed_by is null and i.reserved_user_id is null
      and i.invitee_name = public._invite_name(p_name)
      and i.invitee_phone = public._invite_phone(p_phone)
  );
$$;
revoke all on function public.validate_invite(text,text,text) from public;
grant execute on function public.validate_invite(text,text,text) to anon, authenticated;

create or replace function public.create_invite()
returns text language plpgsql security definer set search_path = '' as $$
begin raise exception '내담자의 이름과 전화번호를 먼저 등록해 주세요'; end;
$$;

create function public.create_invite(p_name text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_name text := public._invite_name(p_name);
  v_phone text := public._invite_phone(p_phone);
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null or not public.is_counselor() then raise exception '상담사만 초대할 수 있습니다'; end if;
  if v_name is null or v_name = '' or char_length(v_name)>80 or v_phone is null or v_phone !~ '^[0-9]{9,15}$' then
    raise exception '이름과 전화번호를 올바르게 입력해 주세요';
  end if;
  loop
    select string_agg(substr(v_alphabet, (floor(random()*char_length(v_alphabet))+1)::int,1),'')
      into v_code from generate_series(1,6);
    begin
      insert into public.invites(code,counselor_id,invitee_name,invitee_phone)
        values(v_code,auth.uid(),v_name,v_phone);
      return v_code;
    exception when unique_violation then null;
    end;
  end loop;
end $$;
revoke all on function public.create_invite(text,text) from public, anon;
grant execute on function public.create_invite(text,text) to authenticated;

-- BEFORE에서 정보 일치 검증 + 초대 행 잠금, 기존 AFTER에서 새 Auth UUID로 예약.
-- 같은 트랜잭션에서 잠금을 유지하므로 동시 가입도 같은 코드를 중복 사용할 수 없다.
create function public.match_signup_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inv public.invites%rowtype;
begin
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=upper(trim(new.raw_user_meta_data->>'invite_code')) for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null
    or v_inv.invitee_name is null or v_inv.invitee_phone is null
    or v_inv.invitee_name is distinct from public._invite_name(new.raw_user_meta_data->>'invite_name')
    or v_inv.invitee_phone is distinct from public._invite_phone(new.raw_user_meta_data->>'invite_phone') then
    raise exception '초대 정보를 확인할 수 없습니다';
  end if;
  -- 검증 후 이름·전화번호를 Auth 사용자 메타데이터에 중복 저장하지 않는다.
  new.raw_user_meta_data := new.raw_user_meta_data - 'invite_name' - 'invite_phone';
  return new;
end $$;
revoke all on function public.match_signup_identity() from public, anon, authenticated;
create trigger maumpet_match_signup_identity
  before insert on auth.users for each row execute function public.match_signup_identity();

-- 기존 회원도 코드만으로 다른 사람의 미예약 초대를 가져갈 수 없도록 예약 소유권 확인.
create or replace function public.redeem_invite(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_inv public.invites%rowtype;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=upper(trim(p_code)) for update of i;
  if not found then raise exception '초대 정보를 확인할 수 없습니다'; end if;
  if v_inv.redeemed_by=v_me then return; end if;
  if v_inv.reserved_user_id is distinct from v_me or v_inv.redeemed_by is not null then
    raise exception '초대 정보를 확인할 수 없습니다';
  end if;
  if not exists(select 1 from public.profiles where id=v_me and role='client') then
    raise exception '내담자 프로필이 필요합니다';
  end if;
  insert into public.assignments(client_id,counselor_id) values(v_me,v_inv.counselor_id)
    on conflict(client_id) do update set counselor_id=excluded.counselor_id,created_at=now();
  update public.profiles p set org_id=c.org_id from public.profiles c
    where p.id=v_me and c.id=v_inv.counselor_id;
  update public.invites set redeemed_by=v_me,redeemed_at=now() where code=v_inv.code;
end $$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;


-- Source: migrations/20261112000003_room_placement_functions.sql
-- 화면 미리보기와 같은 배치 규격. 실제 DB 연결 단계에서 DB 담당자가 검토 후 적용한다.

alter table public.inventory add column placed boolean not null default false;
-- 보유품·보상 연결·경험치를 보존하면서, 아이템의 이름과 3D 표현을 가구로 확장한다.
update public.items set name = case id
  when 'diary' then '일기 책상' when 'cushion' then '포근한 소파'
  when 'trophy' then '트로피 선반' when 'phone' then '작은 티테이블'
  when 'season_star' then '별빛 창문' else name end
where id in ('diary','cushion','trophy','phone','season_star');

create function public.set_room_item(p_item text, p_placed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  if p_placed is null then raise exception '배치 여부가 필요합니다'; end if;
  update public.inventory set placed = p_placed
    where client_id = auth.uid() and item_id = p_item;
  if not found then raise exception '먼저 미션으로 이 아이템을 얻어 주세요'; end if;
end $$;
revoke all on function public.set_room_item(text,boolean) from public, anon;
grant execute on function public.set_room_item(text,boolean) to authenticated;
-- 기존 inventory RLS를 유지한다. 클라이언트는 RPC로만 본인 보유품의 배치를 바꾼다.


-- Source: migrations/20261112000004_room_free_placement_functions.sql
-- 자유 배치 좌표. 보상 및 소유권은 기존 미션 함수를 그대로 사용한다.

alter table public.inventory add column placement jsonb;

create function public.set_room_placement(p_item text, p_placement jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_slot text; v_surface text;
  v_x numeric; v_y numeric; v_z numeric; v_r numeric;
  v_w numeric; v_d numeric; v_swap numeric; v_min numeric; v_max numeric;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  select i.slot into v_slot from public.inventory inv join public.items i on i.id = inv.item_id
    where inv.client_id = auth.uid() and inv.item_id = p_item for update of inv;
  if not found then raise exception '먼저 미션으로 이 아이템을 얻어 주세요'; end if;
  if p_placement is null or jsonb_typeof(p_placement) <> 'object'
    or not (p_placement ?& array['surface','x','y','z','rotation']) then
    raise exception '올바른 배치 좌표가 필요합니다';
  end if;
  if jsonb_typeof(p_placement->'surface') <> 'string'
    or jsonb_typeof(p_placement->'x') <> 'number' or jsonb_typeof(p_placement->'y') <> 'number'
    or jsonb_typeof(p_placement->'z') <> 'number' or jsonb_typeof(p_placement->'rotation') <> 'number' then
    raise exception '올바른 배치 좌표가 필요합니다';
  end if;
  v_surface := p_placement->>'surface'; v_x := (p_placement->>'x')::numeric;
  v_y := (p_placement->>'y')::numeric; v_z := (p_placement->>'z')::numeric;
  v_r := (p_placement->>'rotation')::numeric;
  if v_slot in ('wall','shelf','window') then
    v_w := case v_slot when 'window' then .75 when 'shelf' then .48 else .34 end;
    v_min := case v_slot when 'window' then -.85 when 'shelf' then .65 else .5 end;
    v_max := case v_slot when 'window' then .25 when 'shelf' then 2.25 else 2.55 end;
    if v_y < v_min or v_y > v_max then raise exception '벽 안에 배치해 주세요'; end if;
    if v_surface = 'left' then
      if v_r <> 90 or v_x <> (case when v_slot = 'shelf' then -2.86 else -2.935 end)
        or v_z < -2.3 + v_w or v_z > 2.45 - v_w then raise exception '벽 안에 배치해 주세요'; end if;
    elsif v_surface = 'back' then
      if v_r <> 0 or v_z <> (case when v_slot = 'shelf' then -2.42 else -2.5 end)
        or v_x < -2.85 + v_w or v_x > 2.9 - v_w then raise exception '벽 안에 배치해 주세요'; end if;
    else raise exception '벽 안에 배치해 주세요'; end if;
  else
    v_w := case v_slot when 'sofa' then .85 when 'table' then .5 when 'floor' then .3 else .64 end;
    v_d := case v_slot when 'sofa' then .49 when 'table' then .38 when 'floor' then .32 else .48 end;
    if v_r not in (0,90,180,270) then raise exception '방향은 90도 단위입니다'; end if;
    if v_r in (90,270) then v_swap := v_w; v_w := v_d; v_d := v_swap; end if;
    if v_surface <> 'floor' or v_y <> (case when v_slot = 'floor' then .11 else 0 end)
      or v_x < -2.9 + v_w or v_x > 2.9 - v_w or v_z < -2.4 + v_d or v_z > 2.45 - v_d then
      raise exception '방 안에 배치해 주세요';
    end if;
  end if;
  update public.inventory set placed = true,
    placement = jsonb_build_object('surface',v_surface,'x',v_x,'y',v_y,'z',v_z,'rotation',v_r)
    where client_id = auth.uid() and item_id = p_item;
end $$;
revoke all on function public.set_room_placement(text,jsonb) from public, anon;
grant execute on function public.set_room_placement(text,jsonb) to authenticated;
-- inventory RLS 및 기존 set_room_item을 유지한다. 보관 시에도 마지막 좌표를 기억한다.


-- Source: migrations/20261112000005_coin_shop_functions.sql
-- 미션은 코인 지급, 가구는 상점 구매. 기존 보유품과 배치 좌표는 보존한다.

alter table public.missions add column coins integer not null default 5 check (coins > 0);
update public.missions set coins = case when kind = 'basic' then 5 else 10 end;
alter table public.items add column price integer not null default 30 check (price > 0);
create table public.coin_wallets (
  client_id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0)
);
alter table public.coin_wallets enable row level security;
create policy "wallet self read" on public.coin_wallets for select to authenticated using (client_id = auth.uid());
revoke all on public.coin_wallets from anon, authenticated;
grant select on public.coin_wallets to authenticated;

create or replace function public.complete_mission(p_mission_id text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid(); v_m public.missions%rowtype; v_season uuid;
  v_gain int := 0; v_coins int := 0; v_balance int; v_done boolean;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  -- 같은 사용자의 미션 완료를 직렬화하여 중복 클릭/동시 요청을 막는다.
  perform 1 from public.pets where client_id = v_me for update;
  if not found then raise exception '먼저 펫을 만들어 주세요'; end if;
  select * into v_m from public.missions where id = p_mission_id;
  if not found then raise exception '없는 미션입니다'; end if;
  select id into v_season from public.seasons where client_id = v_me and status = 'active';
  if v_m.kind = 'assigned' and not exists (
    select 1 from public.seasons where id = v_season and nullif(trim(assigned_mission),'') is not null
  ) then raise exception '상담사 미션이 없습니다'; end if;
  insert into public.coin_wallets(client_id) values(v_me) on conflict do nothing;
  select balance into v_balance from public.coin_wallets where client_id = v_me for update;
  select exists (
    select 1 from public.mission_logs l where l.client_id = v_me and l.mission_id = v_m.id
    and case v_m.kind
      when 'basic' then l.day = public.today_kst()
      when 'weekly' then date_trunc('week',l.day) = date_trunc('week',public.today_kst())
      when 'assigned' then l.season_id is not distinct from v_season end
  ) into v_done;
  if not v_done then
    insert into public.mission_logs(client_id,season_id,mission_id,day) values(v_me,v_season,v_m.id,public.today_kst());
    v_gain := public._award_xp(v_me,v_m.xp,'mission:' || v_m.id,v_m.kind = 'basic');
    v_coins := v_m.coins;
    update public.coin_wallets set balance = balance + v_coins where client_id = v_me returning balance into v_balance;
  end if;
  return (public._pet_state(v_me,v_gain,null)::jsonb || jsonb_build_object('gained_coins',v_coins,'balance',v_balance))::json;
end $$;
revoke all on function public.complete_mission(text) from public, anon;
grant execute on function public.complete_mission(text) to authenticated;

create function public.purchase_item(p_item text)
returns json language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_price int; v_balance int;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if not exists(select 1 from public.pets where client_id = v_me) then raise exception '먼저 펫을 만들어 주세요'; end if;
  select price into v_price from public.items where id = p_item;
  if not found then raise exception '구매할 수 없는 가구입니다'; end if;
  insert into public.coin_wallets(client_id) values(v_me) on conflict do nothing;
  select balance into v_balance from public.coin_wallets where client_id = v_me for update;
  if exists(select 1 from public.inventory where client_id = v_me and item_id = p_item) then
    raise exception '이미 보유한 가구입니다';
  end if;
  if v_balance < v_price then raise exception '코인이 부족합니다'; end if;
  update public.coin_wallets set balance = balance - v_price where client_id = v_me returning balance into v_balance;
  insert into public.inventory(client_id,item_id,placed) values(v_me,p_item,false);
  return json_build_object('balance',v_balance,'item_id',p_item);
end $$;
revoke all on function public.purchase_item(text) from public, anon;
grant execute on function public.purchase_item(text) to authenticated;
-- missions.item_id는 이전 데모 기록의 출처를 읽는 용도로만 보존하며 보상 지급에 사용하지 않는다.
-- 과거 기록에 코인을 소급 지급하지 않는다. 신규 완료부터 적립한다.


-- Source: migrations/20261112000006_pet_accessory_functions.sql

alter table public.inventory add column equipped boolean not null default false;
-- 보유권/구매 기록의 ID는 유지하고, 이전 바닥 소품을 착용 소품으로 전환한다.
update public.items set name='선글라스',slot='accessory',image='sunglasses.svg' where id='sneakers';
update public.inventory set placed=false,placement=null where item_id='sneakers';

create function public._check_inventory_usage() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_slot text;
begin
  select slot into v_slot from public.items where id=new.item_id;
  if v_slot='accessory' and (new.placed or new.placement is not null) then
    raise exception '착용 아이템은 방에 배치할 수 없습니다';
  end if;
  if v_slot<>'accessory' and new.equipped then raise exception '가구는 착용할 수 없습니다'; end if;
  return new;
end $$;
revoke all on function public._check_inventory_usage() from public,anon,authenticated;
create trigger check_inventory_usage before insert or update on public.inventory
  for each row execute function public._check_inventory_usage();

create function public.set_pet_accessory(p_item text,p_equipped boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_me uuid:=auth.uid();
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if p_equipped is null then raise exception '착용 여부가 필요합니다'; end if;
  perform 1 from public.pets where client_id=v_me for update;
  if not found then raise exception '먼저 펫을 만들어 주세요'; end if;
  if not exists(select 1 from public.inventory inv join public.items i on i.id=inv.item_id
    where inv.client_id=v_me and inv.item_id=p_item and i.slot='accessory') then
    raise exception '보유한 착용 아이템을 선택해 주세요';
  end if;
  if p_equipped then update public.inventory set equipped=false where client_id=v_me and equipped; end if;
  update public.inventory set equipped=p_equipped,placed=false,placement=null where client_id=v_me and item_id=p_item;
end $$;
revoke all on function public.set_pet_accessory(text,boolean) from public,anon;
grant execute on function public.set_pet_accessory(text,boolean) to authenticated;
-- 기존 inventory RLS를 유지한다. 변경은 소유권 확인 RPC로만 가능하다.


-- Source: migrations/20261112000007_wardrobe_functions.sql
-- 두 가구 + 다섯 착용 소품. 내부 ID와 보유권은 유지한다.

alter table public.items add column wear_slot text check (wear_slot in ('head','body','lower'));
-- 이전 장식의 위치만 비우고 신규 착용품으로 전환한다.
update public.inventory set placed=false,placement=null,equipped=false where item_id in ('frame','trophy','phone','season_star');
update public.items set name='사각 선글라스',slot='accessory',image='sunglasses.svg',wear_slot='head' where id='sneakers';
update public.items set name='초록 조끼',slot='accessory',image='vest.svg',wear_slot='body' where id='frame';
update public.items set name='분홍 운동화',slot='accessory',image='shoes.svg',wear_slot='lower' where id='trophy';
update public.items set name='동그란 선글라스',slot='accessory',image='round-glasses.svg',wear_slot='head' where id='phone';
update public.items set name='새싹 모자',slot='accessory',image='hat.svg',wear_slot='head' where id='season_star';
alter table public.items add constraint items_wear_slot_matches check ((slot='accessory') = (wear_slot is not null));
create or replace function public.set_pet_accessory(p_item text,p_equipped boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_me uuid:=auth.uid(); v_wear text;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if p_equipped is null then raise exception '착용 여부가 필요합니다'; end if;
  perform 1 from public.pets where client_id=v_me for update;
  if not found then raise exception '먼저 펫을 만들어 주세요'; end if;
  if not exists(select 1 from public.inventory inv join public.items i on i.id=inv.item_id
    where inv.client_id=v_me and inv.item_id=p_item and i.slot='accessory') then
    raise exception '보유한 착용 아이템을 선택해 주세요';
  end if;
  select wear_slot into v_wear from public.items where id=p_item;
  if p_equipped then
    update public.inventory inv set equipped=false from public.items i
      where inv.client_id=v_me and inv.equipped and inv.item_id=i.id and i.wear_slot=v_wear;
  end if;
  update public.inventory set equipped=p_equipped,placed=false,placement=null where client_id=v_me and item_id=p_item;
end $$;
revoke all on function public.set_pet_accessory(text,boolean) from public,anon;
grant execute on function public.set_pet_accessory(text,boolean) to authenticated;


-- Source: migrations/20261112000008_wardrobe_variants_functions.sql
-- 옷 3종/신발 3종과 안경·모자 동시 착용. 기존 보유·착용·코인을 보존한다.

alter table public.items drop constraint items_wear_slot_check;
update public.items set wear_slot=case when id='season_star' then 'hat' else 'eyes' end where wear_slot='head';
alter table public.items add constraint items_wear_slot_check check (wear_slot in ('eyes','hat','body','lower'));
insert into public.items(id,name,slot,image,price,wear_slot) values
  ('shirt_stripe','줄무늬 티셔츠','accessory','shirt-stripe.svg',30,'body'),
  ('hoodie','분홍 후드티','accessory','hoodie.svg',30,'body'),
  ('boots','하늘색 부츠','accessory','boots.svg',30,'lower'),
  ('loafers','크림 로퍼','accessory','loafers.svg',30,'lower')
on conflict(id) do nothing;
-- 기존 set_pet_accessory는 wear_slot이 같은 항목만 교체하므로 함수/RLS 변경이 필요 없다.


-- Source: migrations/20261112000009_cap_functions.sql
-- 모자 슬롯을 공유하는 캡모자. 착용 교체·소유권·가격 검증은 기존 RPC를 사용한다.

insert into public.items(id,name,slot,image,price,wear_slot)
values('cap','하늘색 캡모자','accessory','cap.svg',30,'hat')
on conflict(id) do nothing;


-- Source: migrations/20261112000010_pet_growth_functions.sql

alter table public.pets drop constraint pets_stage_check;
alter table public.pets add constraint pets_stage_check check(stage between 1 and 10);
create or replace function public.stage_for(p_xp int)
returns smallint language sql immutable as $$
  select case when p_xp >= 1800 then 10 when p_xp >= 1500 then 9
    when p_xp >= 1250 then 8 when p_xp >= 1000 then 7 when p_xp >= 800 then 6
    when p_xp >= 600 then 5 when p_xp >= 450 then 4 when p_xp >= 300 then 3
    when p_xp >= 100 then 2 else 1 end::smallint;
$$;
-- 이미 모은 경험치로 단계를 다시 계산한다. XP·코인·착용·기록은 보존한다.
update public.pets set stage=public.stage_for(xp);


-- Source: migrations/20261112000011_bed_functions.sql
-- 침대 구매와 자유 배치. 기존 가격/소유권/RLS/착용 규칙을 유지한다.

insert into public.items(id,name,slot,image,price,wear_slot)
values('bed','포근한 침대','bed','bed.svg',30,null) on conflict(id) do nothing;
create or replace function public.set_room_placement(p_item text, p_placement jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_slot text; v_surface text;
  v_x numeric; v_y numeric; v_z numeric; v_r numeric;
  v_w numeric; v_d numeric; v_swap numeric; v_min numeric; v_max numeric;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  select i.slot into v_slot from public.inventory inv join public.items i on i.id = inv.item_id
    where inv.client_id = auth.uid() and inv.item_id = p_item for update of inv;
  if not found then raise exception '먼저 미션으로 이 아이템을 얻어 주세요'; end if;
  if p_placement is null or jsonb_typeof(p_placement) <> 'object'
    or not (p_placement ?& array['surface','x','y','z','rotation']) then
    raise exception '올바른 배치 좌표가 필요합니다';
  end if;
  if jsonb_typeof(p_placement->'surface') <> 'string'
    or jsonb_typeof(p_placement->'x') <> 'number' or jsonb_typeof(p_placement->'y') <> 'number'
    or jsonb_typeof(p_placement->'z') <> 'number' or jsonb_typeof(p_placement->'rotation') <> 'number' then
    raise exception '올바른 배치 좌표가 필요합니다';
  end if;
  v_surface := p_placement->>'surface'; v_x := (p_placement->>'x')::numeric;
  v_y := (p_placement->>'y')::numeric; v_z := (p_placement->>'z')::numeric;
  v_r := (p_placement->>'rotation')::numeric;
  if v_slot in ('wall','shelf','window') then
    v_w := case v_slot when 'window' then .75 when 'shelf' then .48 else .34 end;
    v_min := case v_slot when 'window' then -.85 when 'shelf' then .65 else .5 end;
    v_max := case v_slot when 'window' then .25 when 'shelf' then 2.25 else 2.55 end;
    if v_y < v_min or v_y > v_max then raise exception '벽 안에 배치해 주세요'; end if;
    if v_surface = 'left' then
      if v_r <> 90 or v_x <> (case when v_slot = 'shelf' then -2.86 else -2.935 end)
        or v_z < -2.3 + v_w or v_z > 2.45 - v_w then raise exception '벽 안에 배치해 주세요'; end if;
    elsif v_surface = 'back' then
      if v_r <> 0 or v_z <> (case when v_slot = 'shelf' then -2.42 else -2.5 end)
        or v_x < -2.85 + v_w or v_x > 2.9 - v_w then raise exception '벽 안에 배치해 주세요'; end if;
    else raise exception '벽 안에 배치해 주세요'; end if;
  else
    v_w := case v_slot when 'bed' then .9 when 'sofa' then .85 when 'table' then .5 when 'floor' then .3 else .64 end;
    v_d := case v_slot when 'bed' then 1.42 when 'sofa' then .49 when 'table' then .38 when 'floor' then .32 else .48 end;
    if v_r not in (0,90,180,270) then raise exception '방향은 90도 단위입니다'; end if;
    if v_r in (90,270) then v_swap := v_w; v_w := v_d; v_d := v_swap; end if;
    if v_surface <> 'floor' or v_y <> (case when v_slot = 'floor' then .11 else 0 end)
      or v_x < -2.9 + v_w or v_x > 2.9 - v_w or v_z < -2.4 + v_d or v_z > 2.45 - v_d then
      raise exception '방 안에 배치해 주세요';
    end if;
  end if;
  update public.inventory set placed = true,
    placement = jsonb_build_object('surface',v_surface,'x',v_x,'y',v_y,'z',v_z,'rotation',v_r)
    where client_id = auth.uid() and item_id = p_item;
end $$;
revoke all on function public.set_room_placement(text,jsonb) from public, anon;
grant execute on function public.set_room_placement(text,jsonb) to authenticated;


-- Source: migrations/20261118000001_mission_reflection_functions.sql
-- Optional private mission reflections. Existing reward RPC stays the single reward implementation.

alter table public.mission_logs add column note text check (char_length(note) <= 500);
alter table public.mission_logs add column elapsed_seconds integer check (elapsed_seconds between 0 and 86400);
-- Existing self-read RLS remains in effect; no counselor access to raw text is added.
create function public.complete_mission_with_note(p_mission_id text, p_note text default '', p_elapsed_seconds integer default null)
returns json language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_result json; v_m public.missions%rowtype; v_season uuid;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if char_length(coalesce(p_note,'')) > 500 then raise exception '500자 안으로 적어 주세요'; end if;
  if p_elapsed_seconds is not null and (p_elapsed_seconds < 0 or p_elapsed_seconds > 86400) then raise exception '시간을 확인해 주세요'; end if;
  if p_mission_id = 'breath' and (p_elapsed_seconds is null or p_elapsed_seconds < 180) then raise exception '3분 호흡을 마친 뒤 기록해 주세요'; end if;
  v_result := public.complete_mission(p_mission_id);
  -- complete_mission locks this client's pet, so duplicate/concurrent requests cannot replace a saved note.
  if (v_result->>'gained_coins')::int > 0 then
    select * into v_m from public.missions where id = p_mission_id;
    select id into v_season from public.seasons where client_id = v_me and status = 'active';
    update public.mission_logs l set note = nullif(trim(coalesce(p_note,'')),''), elapsed_seconds = p_elapsed_seconds
    where l.client_id = v_me and l.mission_id = p_mission_id and case v_m.kind
      when 'basic' then l.day = public.today_kst()
      when 'weekly' then date_trunc('week',l.day) = date_trunc('week',public.today_kst())
      when 'assigned' then l.season_id is not distinct from v_season end;
  end if;
  return v_result;
end $$;
revoke all on function public.complete_mission_with_note(text,text,integer) from public, anon;
grant execute on function public.complete_mission_with_note(text,text,integer) to authenticated;
update public.missions set title='안부 글 남기기', description='생각나는 사람에게 전하고 싶은 말을 적어요' where id='reach_out';


-- Source: migrations/20261118000002_api_grants.sql
-- Explicit API privileges for new Supabase projects without automatic table grants.
-- These grants do not change any row policy; writes to rewards remain RPC-only.

grant usage on schema public to anon, authenticated, service_role;
grant select on public.organizations, public.profiles, public.invites, public.assignments,
  public.seasons, public.check_ins, public.items, public.missions, public.mission_logs,
  public.pets, public.inventory, public.xp_ledger, public.reports, public.consents,
  public.coin_wallets to authenticated;
grant update (assigned_mission, counselor_note) on public.seasons to authenticated;
grant select on public.profiles, public.assignments, public.seasons, public.check_ins,
  public.missions, public.mission_logs to service_role;
grant select, insert, update on public.reports to service_role;


-- Source: migrations/20261118000003_admin_signup_reservation_functions.sql
-- GoTrue sets custom app_metadata AFTER auth.users INSERT. Reserve a trusted UUID first.
-- Public signup cannot choose this UUID or write this administrator-only reservation.

create table public.admin_signup_reservations (
  user_id uuid primary key,
  email text not null unique check (email = lower(trim(email))),
  created_at timestamptz not null default now()
);
alter table public.admin_signup_reservations enable row level security;
revoke all on public.admin_signup_reservations from public, anon, authenticated;
grant select, insert, delete on public.admin_signup_reservations to service_role;
grant insert on public.profiles to service_role;

create or replace function public.match_signup_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inv public.invites%rowtype;
begin
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  if exists(select 1 from public.admin_signup_reservations r where r.user_id=new.id and r.email=lower(trim(new.email))) then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=upper(trim(new.raw_user_meta_data->>'invite_code')) for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null
    or v_inv.invitee_name is null or v_inv.invitee_phone is null
    or v_inv.invitee_name is distinct from public._invite_name(new.raw_user_meta_data->>'invite_name')
    or v_inv.invitee_phone is distinct from public._invite_phone(new.raw_user_meta_data->>'invite_phone') then
    raise exception '초대 정보를 확인할 수 없습니다';
  end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'invite_name' - 'invite_phone';
  return new;
end $$;
revoke all on function public.match_signup_identity() from public, anon, authenticated;

create or replace function public.reserve_signup_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_code text := upper(trim(new.raw_user_meta_data ->> 'invite_code')); v_inv public.invites%rowtype;
begin
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  delete from public.admin_signup_reservations where user_id=new.id and email=lower(trim(new.email));
  if found then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=v_code for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null then
    raise exception '사용할 수 없는 상담사 초대코드입니다';
  end if;
  update public.invites set reserved_user_id=new.id where code=v_inv.code;
  return new;
end $$;
revoke all on function public.reserve_signup_invite() from public, anon, authenticated;


-- Source: migrations/20261120000001_delete_unused_invite.sql

create function public.delete_unused_invite(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  -- DELETE locks the same row as signup, so an invite already reserved by signup is kept.
  delete from public.invites i
    where i.code = upper(trim(p_code))
      and i.counselor_id = v_user
      and i.reserved_user_id is null
      and i.redeemed_by is null
      and i.redeemed_at is null
      and exists (select 1 from public.profiles p where p.id = v_user and p.role = 'counselor');
  return found;
end $$;

revoke all on function public.delete_unused_invite(text) from public, anon, authenticated;
grant execute on function public.delete_unused_invite(text) to authenticated;



-- Source: migrations/20261120000002_delete_issued_invite.sql

create function public.delete_issued_invite(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  -- Completed signup stores the counselor link in assignments. Pending signup still needs its invite.
  delete from public.invites i
    where i.code = upper(trim(p_code))
      and i.counselor_id = v_user
      and (
        (i.reserved_user_id is null and i.redeemed_by is null and i.redeemed_at is null)
        or (i.redeemed_by is not null and i.redeemed_at is not null)
      )
      and exists (select 1 from public.profiles p where p.id = v_user and p.role = 'counselor');
  return found;
end $$;

revoke all on function public.delete_issued_invite(text) from public, anon, authenticated;
grant execute on function public.delete_issued_invite(text) to authenticated;



-- Source: migrations/20261120000003_hide_pending_invite.sql

alter table public.invites add column counselor_hidden_at timestamptz;

create function public.hide_pending_invite(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  update public.invites i
    set counselor_hidden_at = coalesce(i.counselor_hidden_at, now())
    where i.code = upper(trim(p_code))
      and i.counselor_id = v_user
      and i.reserved_user_id is not null
      and i.redeemed_by is null
      and i.redeemed_at is null
      and exists (select 1 from public.profiles p where p.id = v_user and p.role = 'counselor');
  return found;
end $$;

revoke all on function public.hide_pending_invite(text) from public, anon, authenticated;
grant execute on function public.hide_pending_invite(text) to authenticated;



-- Source: migrations/20261121000001_breathing_duration_functions.sql

create or replace function public.complete_mission_with_note(p_mission_id text, p_note text default '', p_elapsed_seconds integer default null)
returns json language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_result json; v_m public.missions%rowtype; v_season uuid;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if char_length(coalesce(p_note,'')) > 500 then raise exception '500자 안으로 적어 주세요'; end if;
  if p_elapsed_seconds is not null and (p_elapsed_seconds < 0 or p_elapsed_seconds > 86400) then raise exception '시간을 확인해 주세요'; end if;
  if p_mission_id = 'breath' and (p_elapsed_seconds is null or p_elapsed_seconds < 90) then
    raise exception '1분 30초 호흡을 마친 뒤 기록해 주세요';
  end if;
  v_result := public.complete_mission(p_mission_id);
  -- The reward function locks the pet, so repeated submissions keep the original note.
  if (v_result->>'gained_coins')::int > 0 then
    select * into v_m from public.missions where id = p_mission_id;
    select id into v_season from public.seasons where client_id = v_me and status = 'active';
    update public.mission_logs l set note = nullif(trim(coalesce(p_note,'')),''), elapsed_seconds = p_elapsed_seconds
    where l.client_id = v_me and l.mission_id = p_mission_id and case v_m.kind
      when 'basic' then l.day = public.today_kst()
      when 'weekly' then date_trunc('week',l.day) = date_trunc('week',public.today_kst())
      when 'assigned' then l.season_id is not distinct from v_season end;
  end if;
  return v_result;
end $$;

update public.missions
set title = '1분 30초 호흡', description = '천천히 들이쉬고 내쉬기를 1분 30초 해요'
where id = 'breath';



-- Source: migrations/20261124000001_reschedule_season_functions.sql

-- An appointment change keeps the active season and all of its existing records.
create or replace function public.reschedule_season(p_season uuid, p_next_session date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception using errcode = '42501', message = '로그인이 필요해요.';
  end if;

  if p_next_session is null or not isfinite(p_next_session) or p_next_session < public.today_kst() then
    raise exception using errcode = '22023', message = '오늘 이후의 상담일을 선택해 주세요.';
  end if;

  update public.seasons as season
     set next_session_date = p_next_session
   where season.id = p_season
     and season.status = 'active'
     and (season.client_id = v_user or public.is_counselor_of(season.client_id));

  return found;
end;
$$;

revoke all on function public.reschedule_season(uuid, date) from public, anon;
grant execute on function public.reschedule_season(uuid, date) to authenticated;



-- Source: migrations/20261124000002_report_privacy_and_freshness.sql

-- Counselors receive only the client-approved projection, never the raw row.
create or replace function public.get_counselor_reports()
returns setof jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_counselor() then
    raise exception using errcode = '42501', message = '상담사 로그인이 필요해요.';
  end if;
  return query
  select jsonb_build_object(
    'id', r.id, 'season_id', r.season_id, 'client_id', r.client_id,
    'stats', jsonb_build_object(
      'period', r.stats->'period', 'days_in_season', r.stats->'days_in_season',
      'days_recorded', r.stats->'days_recorded',
      'source_stale', coalesce(r.stats->'source_stale', 'false'::jsonb),
      'mood_by_day', case when 'mood' = any(r.hidden_fields) then '[]'::jsonb else coalesce(r.stats->'mood_by_day','[]'::jsonb) end,
      'top_emotions', case when 'emotions' = any(r.hidden_fields) then '[]'::jsonb else coalesce(r.stats->'top_emotions','[]'::jsonb) end,
      'missions', case when 'missions' = any(r.hidden_fields) then '[]'::jsonb else coalesce(r.stats->'missions','[]'::jsonb) end
    ) || case when 'summary' = any(r.hidden_fields) then '{}'::jsonb
              else jsonb_build_object('themes',coalesce(r.stats->'themes','[]'::jsonb)) end,
    'summary', case when 'summary' = any(r.hidden_fields) then null else r.summary end,
    'safety_flag', false, 'client_note', r.client_note,
    'hidden_fields', r.hidden_fields, 'shared_at', r.shared_at
  )
  from public.reports r
  where r.shared_at is not null and public.is_counselor_of(r.client_id);
end;
$$;
revoke all on function public.get_counselor_reports() from public, anon;
grant execute on function public.get_counselor_reports() to authenticated;
drop policy if exists "report counselor read" on public.reports;

-- Editing source records marks the existing snapshot as stale without losing it.
create or replace function public.mark_report_source_stale()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    update public.reports set stats = stats || '{"source_stale":true}'::jsonb, updated_at = now()
      where season_id = old.season_id and client_id = old.client_id;
  end if;
  if tg_op <> 'DELETE' then
    update public.reports set stats = stats || '{"source_stale":true}'::jsonb, updated_at = now()
      where season_id = new.season_id and client_id = new.client_id;
    return new;
  end if;
  return old;
end;
$$;
revoke all on function public.mark_report_source_stale() from public, anon, authenticated;
drop trigger if exists check_ins_stale_report on public.check_ins;
create trigger check_ins_stale_report after insert or update or delete on public.check_ins
  for each row execute function public.mark_report_source_stale();
drop trigger if exists mission_logs_stale_report on public.mission_logs;
create trigger mission_logs_stale_report after insert or update or delete on public.mission_logs
  for each row execute function public.mark_report_source_stale();

create or replace function public.mark_rescheduled_report_stale()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.next_session_date is distinct from old.next_session_date then
    update public.reports set stats = stats || '{"source_stale":true}'::jsonb, updated_at = now()
      where season_id = new.id and client_id = new.client_id;
  end if;
  return new;
end;
$$;
revoke all on function public.mark_rescheduled_report_stale() from public, anon, authenticated;
drop trigger if exists seasons_stale_report on public.seasons;
create trigger seasons_stale_report after update of next_session_date on public.seasons
  for each row execute function public.mark_rescheduled_report_stale();

notify pgrst, 'reload schema';


-- Source: migrations/20261124000003_report_review_validation.sql

create or replace function public.review_report(p_report uuid, p_hidden text[], p_note text, p_summary text, p_share boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_stats jsonb;
begin
  select stats into v_stats from public.reports
    where id = p_report and client_id = auth.uid() for update;
  if not found then
    raise exception using errcode = '42501', message = '리포트를 찾을 수 없어요.';
  end if;
  if not coalesce(p_hidden,'{}'::text[]) <@ array['mood','emotions','missions','summary']::text[] then
    raise exception using errcode = '22023', message = '공유 항목을 다시 선택해 주세요.';
  end if;
  if p_summary is not null then
    raise exception using errcode = '22023', message = '요약은 리포트를 다시 만들어 변경해 주세요.';
  end if;
  if p_share and coalesce((v_stats->>'source_stale')::boolean,false) then
    raise exception using errcode = '22023', message = '최신 기록으로 리포트를 다시 만든 뒤 공유해 주세요.';
  end if;
  update public.reports
    set hidden_fields = coalesce(p_hidden,'{}'::text[]),
        client_note = nullif(trim(p_note),''),
        shared_at = case when p_share then coalesce(shared_at,now()) else null end,
        updated_at = now()
    where id = p_report and client_id = auth.uid();
end;
$$;
revoke all on function public.review_report(uuid,text[],text,text,boolean) from public, anon;
grant execute on function public.review_report(uuid,text[],text,text,boolean) to authenticated;
notify pgrst, 'reload schema';


-- Source: migrations/20261125000001_session_date_requests.sql

-- Appointment requests never change the confirmed season until its counselor approves.
create table public.session_date_requests (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  original_date date,
  requested_date date not null check (isfinite(requested_date)),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','expired')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  check (requested_date is distinct from original_date)
);
create unique index session_date_requests_one_pending on public.session_date_requests(season_id) where status='pending';
create index session_date_requests_client_history on public.session_date_requests(client_id, created_at desc);
alter table public.session_date_requests enable row level security;
create policy "appointment participants read" on public.session_date_requests for select to authenticated
  using (client_id=auth.uid() or (public.is_counselor() and public.is_counselor_of(client_id)));
revoke all on public.session_date_requests from anon, authenticated;
grant select on public.session_date_requests to authenticated;

-- Close pending requests whenever an appointment is independently changed or a season closes.
create function public.expire_session_date_requests()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.next_session_date is distinct from old.next_session_date or new.status <> 'active' then
    update public.session_date_requests set status='expired', reviewed_at=now()
      where season_id=new.id and status='pending';
  end if;
  return new;
end; $$;
revoke all on function public.expire_session_date_requests() from public, anon, authenticated;
create trigger seasons_expire_date_requests after update of next_session_date, status on public.seasons
  for each row execute function public.expire_session_date_requests();

create function public.request_session_date(p_season uuid, p_next_session date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_season public.seasons%rowtype; v_request public.session_date_requests%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception using errcode='42501',message='로그인이 필요해요.'; end if;
  select * into v_season from public.seasons where id=p_season for update;
  if not found or v_season.client_id<>auth.uid() or v_season.status<>'active'
    or not exists(select 1 from public.profiles where id=auth.uid() and role='client') then
    raise exception using errcode='42501',message='현재 본인 시즌에서만 변경을 요청할 수 있어요.';
  end if;
  if not exists(select 1 from public.assignments where client_id=auth.uid()) then
    raise exception using errcode='22023',message='담당 상담사 연결을 먼저 확인해 주세요.';
  end if;
  if p_next_session is null or not isfinite(p_next_session) or p_next_session<public.today_kst()
    or p_next_session is not distinct from v_season.next_session_date then
    raise exception using errcode='22023',message='현재 상담일과 다른 오늘 이후 날짜를 선택해 주세요.';
  end if;
  select * into v_request from public.session_date_requests where season_id=p_season and status='pending';
  if found then
    if v_request.requested_date=p_next_session then return v_request.id; end if;
    raise exception using errcode='22023',message='기존 요청을 취소한 뒤 다시 요청해 주세요.';
  end if;
  insert into public.session_date_requests(season_id,client_id,original_date,requested_date)
    values(p_season,auth.uid(),v_season.next_session_date,p_next_session) returning id into v_id;
  return v_id;
end; $$;

create function public.cancel_session_date_request(p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_season uuid;
begin
  select season_id into v_season from public.session_date_requests where id=p_request and client_id=auth.uid();
  if not found then return false; end if;
  perform 1 from public.seasons where id=v_season for update;
  update public.session_date_requests set status='cancelled',reviewed_at=now(),reviewed_by=auth.uid()
    where id=p_request and client_id=auth.uid() and status='pending';
  return found;
end; $$;

create function public.review_session_date_request(p_request uuid, p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_request public.session_date_requests%rowtype; v_season public.seasons%rowtype;
begin
  if auth.uid() is null or not public.is_counselor() then
    raise exception using errcode='42501',message='담당 상담사만 요청을 처리할 수 있어요.';
  end if;
  select * into v_request from public.session_date_requests where id=p_request;
  if not found or not public.is_counselor_of(v_request.client_id) then return false; end if;
  -- All mutation paths lock the season before a request, including cancellation and the trigger.
  select * into v_season from public.seasons where id=v_request.season_id for update;
  select * into v_request from public.session_date_requests where id=p_request for update;
  if not public.is_counselor_of(v_request.client_id) or v_request.status<>'pending' or p_approve is null then return false; end if;
  if v_season.status<>'active' or v_season.client_id<>v_request.client_id
    or v_season.next_session_date is distinct from v_request.original_date
    or (p_approve and v_request.requested_date<public.today_kst()) then
    update public.session_date_requests set status='expired',reviewed_at=now(),reviewed_by=auth.uid() where id=p_request;
    return false;
  end if;
  if p_approve then
    update public.seasons set next_session_date=v_request.requested_date where id=v_season.id;
  end if;
  update public.session_date_requests set status=case when p_approve then 'approved' else 'rejected' end,
    reviewed_at=now(),reviewed_by=auth.uid() where id=p_request;
  return true;
end; $$;

-- The former RPC also allowed self-service changes; enforce approval even outside the UI.
create or replace function public.reschedule_season(p_season uuid,p_next_session date)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_counselor() then
    raise exception using errcode='42501',message='상담일 변경은 담당 상담사의 승인이 필요해요.';
  end if;
  if p_next_session is null or not isfinite(p_next_session) or p_next_session<public.today_kst() then
    raise exception using errcode='22023',message='오늘 이후의 상담일을 선택해 주세요.';
  end if;
  update public.seasons set next_session_date=p_next_session
    where id=p_season and status='active' and public.is_counselor_of(client_id);
  return found;
end; $$;

-- Preserve first-time setup, but clients cannot bypass approval by replacing an existing season.
create or replace function public.start_season(p_client uuid,p_next_session date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_counselor boolean:=public.is_counselor() and public.is_counselor_of(p_client);
begin
  if auth.uid() is null or not (v_counselor or p_client=auth.uid()) then
    raise exception using errcode='42501',message='권한이 없어요.';
  end if;
  if p_next_session is null or not isfinite(p_next_session) or p_next_session<public.today_kst() then
    raise exception using errcode='22023',message='오늘 이후의 상담일을 선택해 주세요.';
  end if;
  perform 1 from public.profiles where id=p_client for update;
  if not found then raise exception using errcode='22023',message='내담자 정보를 확인해 주세요.'; end if;
  if not v_counselor and exists(select 1 from public.seasons where client_id=p_client) then
    raise exception using errcode='42501',message='새 시즌은 담당 상담사만 시작할 수 있어요.';
  end if;
  update public.seasons set status='closed' where client_id=p_client and status='active';
  insert into public.seasons(client_id,next_session_date) values(p_client,p_next_session) returning id into v_id;
  return v_id;
end; $$;

-- Direct REST inserts/updates cannot bypass the RPC workflow.
drop policy if exists "season client insert" on public.seasons;
drop policy if exists "season update" on public.seasons;
create policy "season counselor update" on public.seasons for update to authenticated
  using (public.is_counselor() and public.is_counselor_of(client_id))
  with check (public.is_counselor() and public.is_counselor_of(client_id));
revoke insert, update on public.seasons from anon, authenticated;
grant update(assigned_mission,counselor_note) on public.seasons to authenticated;

revoke all on function public.request_session_date(uuid,date) from public,anon;
revoke all on function public.cancel_session_date_request(uuid) from public,anon;
revoke all on function public.review_session_date_request(uuid,boolean) from public,anon;
revoke all on function public.reschedule_season(uuid,date) from public,anon;
revoke all on function public.start_season(uuid,date) from public,anon;
grant execute on function public.request_session_date(uuid,date) to authenticated;
grant execute on function public.cancel_session_date_request(uuid) to authenticated;
grant execute on function public.review_session_date_request(uuid,boolean) to authenticated;
grant execute on function public.reschedule_season(uuid,date) to authenticated;
grant execute on function public.start_season(uuid,date) to authenticated;
notify pgrst, 'reload schema';

-- Source: seed.sql
-- 기본 데이터: 기관, 아이템, 미션
-- 미션 문구는 토닥토닥 상담사 검수 후 수정한다.

insert into public.organizations (id, name) values
  ('00000000-0000-0000-0000-000000000001', '토닥토닥 (테스트)')
on conflict do nothing;

insert into public.items (id,name,slot,image,price,wear_slot) values
  ('diary','일기 책상','desk','diary.svg',30,null),
  ('sneakers','사각 선글라스','accessory','sunglasses.svg',30,'eyes'),
  ('cushion','포근한 소파','sofa','cushion.svg',30,null),
  ('frame','초록 조끼','accessory','vest.svg',30,'body'),
  ('trophy','분홍 운동화','accessory','shoes.svg',30,'lower'),
  ('phone','동그란 선글라스','accessory','round-glasses.svg',30,'eyes'),
  ('season_star','새싹 모자','accessory','hat.svg',30,'hat'),
  ('shirt_stripe','줄무늬 티셔츠','accessory','shirt-stripe.svg',30,'body'),
  ('hoodie','분홍 후드티','accessory','hoodie.svg',30,'body'),
  ('boots','하늘색 부츠','accessory','boots.svg',30,'lower'),
  ('loafers','크림 로퍼','accessory','loafers.svg',30,'lower'),
  ('cap','하늘색 캡모자','accessory','cap.svg',30,'hat'),
  ('bed','포근한 침대','bed','bed.svg',30,null)
on conflict (id) do update set name=excluded.name,slot=excluded.slot,image=excluded.image,price=excluded.price,wear_slot=excluded.wear_slot;

insert into public.missions (id, kind, title, description, xp, item_id, sort, coins) values
  ('journal',   'basic',    '감정 기록하기',   '오늘 느낀 감정을 한 문장으로 적어요',          10, 'diary',       1, 5),
  ('walk',      'basic',    '10분 산책',       '밖에서 10분 걸어요',                          10, 'sneakers',    2, 5),
  ('breath',    'basic',    '1분 30초 호흡',   '천천히 들이쉬고 내쉬기를 1분 30초 해요',       10, 'cushion',     3, 5),
  ('gratitude', 'weekly',   '감사 3가지',      '이번 주 고마웠던 일 3가지를 떠올려요',          20, 'frame',       4, 10),
  ('praise',    'weekly',   '나 칭찬하기',     '이번 주 잘한 일 하나를 스스로 칭찬해요',        20, 'trophy',      5, 10),
  ('reach_out', 'weekly',   '안부 글 남기기',   '생각나는 사람에게 전하고 싶은 말을 적어요',    20, 'phone',       6, 10),
  ('assigned',  'assigned', '상담사 미션',     '상담에서 정한 과제를 일상에서 해봐요',          20, 'season_star', 7, 10)
on conflict (id) do update set kind = excluded.kind, title = excluded.title, description = excluded.description,
  xp = excluded.xp, item_id = excluded.item_id, sort = excluded.sort, coins = excluded.coins;

commit;
