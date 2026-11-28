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
