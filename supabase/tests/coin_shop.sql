begin;
insert into auth.users(id,raw_app_meta_data) values
 ('50000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('50000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname) values
 ('50000000-0000-0000-0000-000000000001','상점 테스트'),
 ('50000000-0000-0000-0000-000000000002','다른 사용자');
insert into public.pets(client_id,name) values ('50000000-0000-0000-0000-000000000001','새싹');
insert into public.coin_wallets(client_id,balance) values ('50000000-0000-0000-0000-000000000002',100);
select set_config('request.jwt.claim.sub','50000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare r json; rejected boolean; before_xp int; begin
  assert (select bool_and(price=30) from public.items);
  assert (select bool_and(coins=case when kind='basic' then 5 else 10 end) from public.missions);
  rejected:=false;
  begin perform public.purchase_item('diary'); exception when raise_exception then rejected:=true; end;
  assert rejected, 'insufficient balance';
  perform public.submit_check_in(3,array['편안함'],'가상 테스트');
  r:=public.complete_mission('journal'); assert (r->>'gained_coins')::int=5;
  r:=public.complete_mission('journal'); assert (r->>'gained_coins')::int=0;
  assert (select count(*)=1 from public.mission_logs where client_id=auth.uid()), 'duplicate click not logged';
  r:=public.complete_mission('walk'); assert (r->>'gained_xp')::int=0 and (r->>'gained_coins')::int=5, 'coins independent of XP cap';
  r:=public.complete_mission('gratitude'); assert (r->>'gained_coins')::int=10;
  r:=public.complete_mission('gratitude'); assert (r->>'gained_coins')::int=0;
  r:=public.complete_mission('praise'); assert (r->>'gained_coins')::int=10;
  assert (select count(*)=0 from public.inventory), 'no automatic item reward';
  select xp into before_xp from public.pets where client_id=auth.uid();
  r:=public.purchase_item('diary'); assert (r->>'balance')::int=0;
  assert (select count(*)=1 from public.inventory where item_id='diary' and not placed);
  assert (select xp=before_xp from public.pets where client_id=auth.uid());
  rejected:=false;
  begin perform public.purchase_item('diary'); exception when raise_exception then rejected:=true; end;
  assert rejected, 'duplicate ownership refused';
  rejected:=false;
  begin perform public.purchase_item('missing'); exception when raise_exception then rejected:=true; end;
  assert rejected, 'unknown item refused';
  assert (select balance=0 from public.coin_wallets where client_id=auth.uid());
  assert (select count(*)=1 from public.coin_wallets), 'other wallet hidden';
  rejected:=false;
  begin update public.coin_wallets set balance=10000 where client_id=auth.uid();
  exception when insufficient_privilege then rejected:=true; end;
  assert rejected, 'cannot write own wallet directly';
end $$;
reset role;
do $$ begin assert (select balance=100 from public.coin_wallets where client_id='50000000-0000-0000-0000-000000000002'); end $$;
set local role anon;
do $$ declare rejected boolean:=false; begin
  begin perform public.purchase_item('diary'); exception when insufficient_privilege then rejected:=true; end;
  assert rejected, 'anonymous purchase denied';
end $$;
reset role;
rollback;
