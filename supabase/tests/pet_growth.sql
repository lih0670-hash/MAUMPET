begin;
do $$ declare starts int[]:=array[0,100,300,450,600,800,1000,1250,1500,1800]; i int; begin
  for i in 1..10 loop
    assert public.stage_for(starts[i])=i;
    if i>1 then assert public.stage_for(starts[i]-1)=i-1; end if;
  end loop;
  assert public.stage_for(999999)=10;
end $$;
insert into auth.users(id,raw_app_meta_data) values ('80000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname) values ('80000000-0000-0000-0000-000000000001','성장 테스트');
insert into public.pets(client_id,name,xp,stage) values ('80000000-0000-0000-0000-000000000001','새싹',1790,9);
select set_config('request.jwt.claim.sub','80000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare r json; begin
  r:=public.complete_mission('journal');
  assert (r->>'stage')::int=10 and (r->>'xp')::int=1800;
  r:=public.complete_mission('walk');
  assert (r->>'stage')::int=10 and (r->>'xp')::int=1810;
  assert (select balance=10 from public.coin_wallets where client_id=auth.uid());
end $$;
reset role;
rollback;
