-- 모든 migrations + seed 적용 후 테스트 DB에서 실행. 끝에 롤백한다.
begin;
insert into auth.users(id,raw_app_meta_data) values
 ('30000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('30000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname) values
 ('30000000-0000-0000-0000-000000000001','방 테스트'),
 ('30000000-0000-0000-0000-000000000002','다른 사용자');
insert into public.pets(client_id,name) values
 ('30000000-0000-0000-0000-000000000001','새싹'),
 ('30000000-0000-0000-0000-000000000002','새싹');
insert into public.inventory(client_id,item_id) values('30000000-0000-0000-0000-000000000002','cushion');
select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare rejected boolean:=false; v_before int; begin
  assert (select count(*)=0 from public.inventory), 'new room has no inventory';
  begin perform public.set_room_item('diary',true);
  exception when raise_exception then rejected:=true; end;
  assert rejected, 'cannot place unowned furniture';
  perform public.complete_mission('journal');
  assert (select count(*)=0 from public.inventory), 'missions no longer grant furniture';
  perform public.complete_mission('gratitude');
  perform public.complete_mission('praise');
  perform public.complete_mission('breath');
  perform public.purchase_item('diary');
  assert (select not placed from public.inventory where item_id='diary'), 'purchased item stays in storage';
  select xp into v_before from public.pets where client_id=auth.uid();
  perform public.set_room_item('diary',true);
  perform public.set_room_item('diary',true);
  assert (select placed from public.inventory where item_id='diary'), 'placed persists';
  assert (select count(*)=1 from public.inventory), 'placement does not grant copies';
  perform public.set_room_item('diary',false);
  assert (select not placed from public.inventory where item_id='diary'), 'stored without losing ownership';
  assert (select xp=v_before from public.pets where client_id=auth.uid()), 'no XP for placement';
  assert (select count(*)=4 from public.mission_logs where client_id=auth.uid()), 'no extra mission logs';
  rejected:=false;
  begin perform public.set_room_item('cushion',true);
  exception when raise_exception then rejected:=true; end;
  assert rejected, 'cannot place another users item';
end $$;
reset role;
do $$ begin
  assert (select not placed from public.inventory where client_id='30000000-0000-0000-0000-000000000002'), 'other user unchanged';
end $$;
set local role anon;
do $$ declare rejected boolean:=false; begin
  begin perform public.set_room_item('diary',true);
  exception when insufficient_privilege then rejected:=true; end;
  assert rejected, 'anonymous execution denied';
end $$;
reset role;
rollback;
