begin;
insert into auth.users(id,raw_app_meta_data) values
 ('60000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('60000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname) values
 ('60000000-0000-0000-0000-000000000001','착용 테스트'),
 ('60000000-0000-0000-0000-000000000002','다른 사용자');
insert into public.pets(client_id,name) values ('60000000-0000-0000-0000-000000000001','새싹');
insert into public.coin_wallets(client_id,balance) values ('60000000-0000-0000-0000-000000000001',30);
insert into public.inventory(client_id,item_id) values ('60000000-0000-0000-0000-000000000002','sneakers');
select set_config('request.jwt.claim.sub','60000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare rejected boolean; begin
  rejected:=false;
  begin perform public.set_pet_accessory('sneakers',true); exception when raise_exception then rejected:=true; end;
  assert rejected,'cannot equip another users item';
  perform public.purchase_item('sneakers');
  perform public.set_pet_accessory('sneakers',true);
  assert (select equipped and not placed and placement is null from public.inventory where item_id='sneakers');
  rejected:=false;
  begin perform public.set_room_item('sneakers',true); exception when raise_exception then rejected:=true; end;
  assert rejected,'accessories cannot be floor furniture';
  rejected:=false;
  begin perform public.set_room_placement('sneakers','{"surface":"floor","x":0,"y":0,"z":0,"rotation":0}');
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  rejected:=false;
  begin perform public.set_pet_accessory('diary',true); exception when raise_exception then rejected:=true; end;
  assert rejected;
  rejected:=false;
  begin perform public.set_pet_accessory('sneakers',null); exception when raise_exception then rejected:=true; end;
  assert rejected;
  perform public.set_pet_accessory('sneakers',false);
  assert (select not equipped from public.inventory where item_id='sneakers');
  assert (select balance=0 from public.coin_wallets where client_id=auth.uid()),'equip does not cost coins';
end $$;
reset role;
set local role anon;
do $$ declare rejected boolean:=false; begin
  begin perform public.set_pet_accessory('sneakers',true); exception when insufficient_privilege then rejected:=true; end;
  assert rejected;
end $$;
reset role;
rollback;
