begin;
insert into auth.users(id,raw_app_meta_data) values
 ('40000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('40000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname) values
 ('40000000-0000-0000-0000-000000000001','좌표 테스트'),
 ('40000000-0000-0000-0000-000000000002','다른 사용자');
insert into public.pets(client_id,name) values ('40000000-0000-0000-0000-000000000001','새싹');
insert into public.inventory(client_id,item_id) values ('40000000-0000-0000-0000-000000000002','trophy');
insert into public.coin_wallets(client_id,balance) values ('40000000-0000-0000-0000-000000000001',60);
select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare v jsonb; rejected boolean; before_xp int; begin
  perform public.complete_mission('journal');
  perform public.complete_mission('gratitude');
  perform public.purchase_item('diary');
  perform public.purchase_item('cushion');
  select xp into before_xp from public.pets where client_id=auth.uid();
  perform public.set_room_placement('diary','{"surface":"floor","x":1.2,"y":0,"z":1.1,"rotation":90}');
  assert (select placed and placement->>'rotation'='90' from public.inventory where item_id='diary');
  perform public.set_room_item('diary',false);
  assert (select not placed and placement->>'x'='1.2' from public.inventory where item_id='diary');
  for v in select value from jsonb_array_elements('[null,{}, {"surface":"floor","x":99,"y":0,"z":0,"rotation":0}, {"surface":"floor","x":0,"y":0,"z":0,"rotation":45}, {"surface":"back","x":0,"y":0,"z":0,"rotation":0}, {"surface":"floor","x":null,"y":0,"z":0,"rotation":0}]') loop
    rejected:=false;
    begin perform public.set_room_placement('diary',v); exception when raise_exception then rejected:=true; end;
    assert rejected, 'invalid placement rejected';
  end loop;
  perform public.set_room_placement('cushion','{"surface":"floor","x":1,"y":0,"z":1,"rotation":90}');
  rejected:=false;
  begin perform public.set_room_placement('frame','{"surface":"floor","x":0,"y":0,"z":0,"rotation":0}');
  exception when raise_exception then rejected:=true; end;
  assert rejected, 'wearables cannot go on floor';
  rejected:=false;
  begin perform public.set_room_placement('trophy','{"surface":"floor","x":0,"y":0,"z":0,"rotation":0}');
  exception when raise_exception then rejected:=true; end;
  assert rejected, 'cannot use another users inventory';
  assert (select xp=before_xp from public.pets where client_id=auth.uid()), 'no placement XP';
end $$;
reset role;
set local role anon;
do $$ declare rejected boolean:=false; begin
  begin perform public.set_room_placement('diary','{}'); exception when insufficient_privilege then rejected:=true; end;
  assert rejected;
end $$;
reset role;
rollback;
