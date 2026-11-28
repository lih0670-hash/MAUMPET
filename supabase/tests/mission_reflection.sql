begin;
insert into auth.users(id,raw_app_meta_data) values
 ('51000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('51000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname) values
 ('51000000-0000-0000-0000-000000000001','미션 테스트'),
 ('51000000-0000-0000-0000-000000000002','다른 사용자');
insert into public.pets(client_id,name) values ('51000000-0000-0000-0000-000000000001','새싹');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare r json; rejected boolean; changed integer; begin
  r:=public.complete_mission_with_note('gratitude','가상 미션 기록',null);
  assert (r->>'gained_coins')::int=10;
  assert (select note='가상 미션 기록' from public.mission_logs where mission_id='gratitude');
  r:=public.complete_mission_with_note('gratitude','덮어쓰지 않기',null);
  assert (r->>'gained_coins')::int=0;
  assert (select count(*)=1 from public.mission_logs);
  assert (select note='가상 미션 기록' from public.mission_logs where mission_id='gratitude');
  rejected:=false;
  begin perform public.complete_mission_with_note('breath','',89); exception when raise_exception then rejected:=true; end;
  assert rejected;
  assert not exists(select 1 from public.mission_logs where mission_id='breath');
  r:=public.complete_mission_with_note('breath','',90);
  assert (r->>'gained_coins')::int=5;
  assert (select elapsed_seconds=90 and note is null from public.mission_logs where mission_id='breath');
  rejected:=false;
  begin perform public.complete_mission_with_note('praise',repeat('a',501),null); exception when raise_exception then rejected:=true; end;
  assert rejected;
  assert not exists(select 1 from public.mission_logs where mission_id='praise');
  update public.mission_logs set note='direct write';
  get diagnostics changed = row_count;
  assert changed=0, 'RLS prevents direct writes';
end $$;
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000002',true);
do $$ begin assert (select count(*)=0 from public.mission_logs), 'other users cannot read notes'; end $$;
reset role;
set local role anon;
do $$ declare rejected boolean:=false; begin
  begin perform public.complete_mission_with_note('praise','',null); exception when insufficient_privilege then rejected:=true; end;
  assert rejected;
end $$;
reset role;
rollback;
