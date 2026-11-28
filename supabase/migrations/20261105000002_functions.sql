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
