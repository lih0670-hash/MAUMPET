-- 검증용 Supabase/PostgreSQL DB에 migrations + seed.sql 적용 후 psql -v ON_ERROR_STOP=1 -f 로 실행.
-- 테스트는 임시 auth 사용자만 만들며 마지막에 전부 롤백한다. 운영 DB 사용 금지.
begin;
insert into auth.users (id, raw_app_meta_data) values
 ('10000000-0000-0000-0000-000000000001', '{"maumpet_demo":true,"maumpet_admin_created":true}'),
 ('10000000-0000-0000-0000-000000000002', '{"maumpet_admin_created":true}'),
 ('10000000-0000-0000-0000-000000000003', '{"maumpet_demo":true,"maumpet_admin_created":true}'),
 ('10000000-0000-0000-0000-000000000004', '{"maumpet_demo":true,"maumpet_admin_created":true}');
insert into public.profiles (id, nickname, role) values
 ('10000000-0000-0000-0000-000000000001', '데모', 'client'),
 ('10000000-0000-0000-0000-000000000002', '다른 계정', 'client'),
 ('10000000-0000-0000-0000-000000000003', '상담사', 'counselor'),
 ('10000000-0000-0000-0000-000000000004', '펫 없음', 'client');
insert into public.pets (client_id, name, xp, stage) values
 ('10000000-0000-0000-0000-000000000001', '새싹', 0, 1),
 ('10000000-0000-0000-0000-000000000002', '보존', 42, 1);
insert into public.assignments (client_id, counselor_id) values
 ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003');
insert into public.consents (client_id, type, version) values
 ('10000000-0000-0000-0000-000000000001', 'sensitive_data', 'v0.1');
insert into public.check_ins (client_id, day, mood, note) values
 ('10000000-0000-0000-0000-000000000002', '2026-10-01', 3, '보존');

-- 숫자·날짜·중복·게임 규칙·안전 검증. 날짜 이동 시 주/월/연 경계도 포함한다.
do $$
declare
  v_client uuid := '10000000-0000-0000-0000-000000000001';
  v_result jsonb;
  v_again jsonb;
  v_as_of date;
  v_before jsonb;
  v_after jsonb;
  v_other uuid;
  v_rejected boolean;
begin
  foreach v_as_of in array array[date '2026-01-01', date '2026-03-02', date '2026-11-07'] loop
    v_result := public._seed_demo_client(v_client, v_as_of);
    assert (v_result->>'check_ins')::int = 18, '18 recorded days';
    assert (v_result->>'mission_logs')::int = 36, '36 mission logs';
    assert (v_result->>'inventory')::int = 7, '7 earned items';
    assert (v_result->>'xp')::int = 560 and (v_result->>'stage')::int = 4, 'XP/stage';
    assert (select min(day) = v_as_of - 21 and max(day) = v_as_of - 1 from public.check_ins where client_id = v_client), '21-day window';
    assert not exists (select 1 from public.check_ins where client_id = v_client and day = v_as_of), 'today available';
    assert not exists (select 1 from public.mission_logs where client_id = v_client and day >= v_as_of), 'no future/today missions';
    assert (select count(*) = 1 from public.seasons where client_id = v_client and status = 'active' and next_session_date = v_as_of + 1), 'one active season';
    assert not exists (select 1 from public.check_ins where client_id = v_client and (note not like '[데모]%' or char_length(note) > 200)), 'synthetic notes';
    assert not exists (
      select 1 from public.xp_ledger where client_id = v_client and capped group by day having sum(amount) <> 20
    ), 'daily capped XP exactly 20';
    assert (select count(*) = 8 from public.xp_ledger where client_id = v_client and amount = 0), 'extra basic missions receive zero XP';
    assert (select sum(amount) = (select xp from public.pets where client_id = v_client) from public.xp_ledger where client_id = v_client), 'ledger matches pet';
    assert not exists (
      select 1 from public.mission_logs l join public.missions m on m.id = l.mission_id
      where l.client_id = v_client and m.kind = 'weekly'
      group by l.mission_id, date_trunc('week', l.day) having count(*) > 1
    ), 'weekly uniqueness';
    assert (select count(*) = 1 from public.mission_logs where client_id = v_client and mission_id = 'assigned'), 'assigned once';
    assert not exists (
      select 1 from public.inventory i where i.client_id = v_client and not exists (
        select 1 from public.mission_logs l join public.missions m on m.id = l.mission_id
        where l.client_id = i.client_id and m.item_id = i.item_id
          and l.created_at = i.acquired_at
      )
    ), 'inventory linked to actual mission completion';
    assert not exists (select 1 from public.reports where client_id = v_client), 'no automatic report sharing';

    -- ID를 포함한 기록 내용은 재실행 후에도 동일하다. 원장 identity 번호는 재사용하지 않는다.
    select jsonb_agg(to_jsonb(c) order by c.day) into v_before from public.check_ins c where client_id = v_client;
    v_again := public._seed_demo_client(v_client, v_as_of);
    select jsonb_agg(to_jsonb(c) order by c.day) into v_after from public.check_ins c where client_id = v_client;
    assert v_result = v_again and v_before = v_after, 'same-day idempotence';
    assert (select count(*) = 54 from public.xp_ledger where client_id = v_client), 'no ledger duplication';
  end loop;

  -- 전날 실행 후 시연으로 생긴 기록·리포트도 해당 데모 계정만 정리한다.
  insert into public.reports (client_id, season_id, shared_at)
    select v_client, id, now() from public.seasons where client_id = v_client;
  perform public._seed_demo_client(v_client, date '2026-11-07');
  assert not exists (select 1 from public.reports where client_id = v_client), 'stale report removed';
  assert (select count(*) = 1 from public.assignments where client_id = v_client), 'assignment preserved';
  assert (select count(*) = 1 from public.consents where client_id = v_client), 'consent preserved';
  assert (select name = '새싹' from public.pets where client_id = v_client), 'pet name preserved';
  assert (select xp = 42 and name = '보존' from public.pets where client_id = '10000000-0000-0000-0000-000000000002'), 'other pet unchanged';
  assert (select count(*) = 1 from public.check_ins where client_id = '10000000-0000-0000-0000-000000000002' and note = '보존'), 'other records unchanged';

  foreach v_other in array array[
    '10000000-0000-0000-0000-000000000002'::uuid,
    '10000000-0000-0000-0000-000000000003'::uuid,
    '10000000-0000-0000-0000-000000000004'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid, null::uuid
  ] loop
    v_rejected := false;
    begin perform public._seed_demo_client(v_other, date '2026-11-07');
    exception when raise_exception then v_rejected := true; end;
    assert v_rejected, 'reject unmarked, counselor, unonboarded or missing account';
  end loop;
  v_rejected := false;
  begin perform public._seed_demo_client(v_client, null);
  exception when raise_exception then v_rejected := true; end;
  assert v_rejected, 'reject null date';
  v_rejected := false;
  begin perform public._seed_demo_client(v_client, public.today_kst() + 1);
  exception when raise_exception then v_rejected := true; end;
  assert v_rejected, 'reject future date';
  assert not has_function_privilege('anon', 'public._seed_demo_client(uuid,date)', 'EXECUTE'), 'anon denied';
  assert not has_function_privilege('authenticated', 'public._seed_demo_client(uuid,date)', 'EXECUTE'), 'authenticated denied';
  assert not has_function_privilege('service_role', 'public._seed_demo_client(uuid,date)', 'EXECUTE'), 'service role denied';
  assert not has_function_privilege('authenticated', 'public._award_xp_on_day(uuid,integer,text,boolean,date)', 'EXECUTE'), 'internal award denied';
  assert not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname in
    ('check_ins','mission_logs','inventory','xp_ledger','pets','reports') and not relrowsecurity), 'RLS preserved';
  raise notice 'PASS: demo fixtures, rerun/date rollover, XP, isolation, guards and grants';
end $$;

-- 기존 앱 RPC의 동작도 보존: 오늘 첫 체크 +10, 기본 미션 +10, 이후 +0.
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
set local role authenticated;
do $$
declare v_result json;
begin
  v_result := public.submit_check_in(1, array['무기력'], '테스트');
  assert (v_result->>'gained_xp')::int = 10, 'existing check-in RPC';
  v_result := public.submit_check_in(5, array['편안함'], '테스트 수정');
  assert (v_result->>'gained_xp')::int = 0, 'no reward for editing mood';
  v_result := public.complete_mission('walk');
  assert (v_result->>'gained_xp')::int = 10, 'existing mission RPC';
  v_result := public.complete_mission('breath');
  assert (v_result->>'gained_xp')::int = 0, 'existing daily cap';
  assert (select count(*) = 0 from public.check_ins where client_id <> auth.uid()), 'other client hidden by RLS';
  raise notice 'PASS: existing authenticated RPCs and RLS';
end $$;
reset role;
rollback;
