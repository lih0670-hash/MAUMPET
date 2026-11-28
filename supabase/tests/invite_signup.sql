-- 모든 migrations와 seed 적용 후 테스트 전용 DB에서 실행. 운영 DB 사용 금지.
-- psql -v ON_ERROR_STOP=1 -f supabase/tests/invite_signup.sql
begin;
insert into auth.users(id,raw_app_meta_data) values
 ('20000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('20000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname,role) values
 ('20000000-0000-0000-0000-000000000001','테스트 상담사','counselor'),
 ('20000000-0000-0000-0000-000000000002','기존 내담자','client');
insert into public.invites(code,counselor_id,invitee_name,invitee_phone) values
 ('TEST01','20000000-0000-0000-0000-000000000001','테스트 내담자','01012345678'),
 ('TEST02','20000000-0000-0000-0000-000000000001','테스트 내담자','01012345678');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ begin
  assert not has_function_privilege('anon','public.delete_unused_invite(text)','EXECUTE'), 'anonymous cannot call delete';
  assert not has_function_privilege('anon','public.delete_issued_invite(text)','EXECUTE'), 'anonymous cannot delete issued codes';
  assert not has_function_privilege('anon','public.hide_pending_invite(text)','EXECUTE'), 'anonymous cannot hide invites';
end $$;
reset role;

set local role anon;
do $$ begin
  assert public.validate_invite(' test01 ','테스트 내담자','010-1234-5678'), 'normalize and accept available code';
  assert not public.validate_invite('BAD999'), 'unknown code';
  assert not public.validate_invite(null), 'missing code';
  assert not public.validate_invite('TEST01'), 'code-only API fails closed';
  assert not public.validate_invite('TEST01','다른 내담자','01012345678'), 'name mismatch';
  assert not public.validate_invite('TEST01','테스트 내담자','01011111111'), 'phone mismatch';
end $$;
reset role;

do $$
declare rejected boolean;
begin
  rejected := false;
  begin
    insert into auth.users(id) values ('20000000-0000-0000-0000-000000000003');
  exception when raise_exception then rejected := true; end;
  assert rejected, 'reject account creation without invitation';
  assert not exists(select 1 from auth.users where id='20000000-0000-0000-0000-000000000003'), 'no partial auth row';
  rejected := false;
  begin
    insert into auth.users(id,raw_user_meta_data) values
      ('20000000-0000-0000-0000-000000000003','{"invite_code":"BAD999","maumpet_admin_created":true}');
  exception when raise_exception then rejected := true; end;
  assert rejected, 'user metadata cannot bypass invitation policy';
end $$;

-- 올바른 코드여도 이름이나 전화번호가 틀리면 Auth 계정과 예약을 만들 수 없다.
do $$ declare v_metadata jsonb; rejected boolean; begin
  foreach v_metadata in array array[
    '{"invite_code":"TEST01"}'::jsonb,
    '{"invite_code":"TEST01","invite_name":"다른 내담자","invite_phone":"01012345678"}'::jsonb,
    '{"invite_code":"TEST01","invite_name":"테스트 내담자","invite_phone":"01011111111"}'::jsonb,
    '{"invite_code":"TEST01","invite_name":"다른 내담자","invite_phone":"01012345678","maumpet_admin_created":true}'::jsonb
  ] loop
    rejected:=false;
    begin
      insert into auth.users(id,raw_user_meta_data) values('20000000-0000-0000-0000-000000000003',v_metadata);
    exception when raise_exception then rejected:=true; end;
    assert rejected, 'identity mismatch blocks signup';
    assert (select reserved_user_id is null from public.invites where code='TEST01'), 'mismatch must not consume invitation';
  end loop;
end $$;

insert into auth.users(id,raw_user_meta_data) values
 ('20000000-0000-0000-0000-000000000003','{"invite_code":" test01 ","invite_name":"테스트 내담자","invite_phone":"010-1234-5678"}');
do $$ declare rejected boolean := false; begin
  assert not (select raw_user_meta_data ? 'invite_name' or raw_user_meta_data ? 'invite_phone' from auth.users where id='20000000-0000-0000-0000-000000000003'), 'identity omitted from auth metadata after matching';
  assert not public.validate_invite('TEST01','테스트 내담자','01012345678'), 'reserved code unavailable before email confirmation';
  assert (select reserved_user_id='20000000-0000-0000-0000-000000000003' from public.invites where code='TEST01');
  begin
    insert into auth.users(id,raw_user_meta_data) values
      ('20000000-0000-0000-0000-000000000004','{"invite_code":"TEST01","invite_name":"테스트 내담자","invite_phone":"01012345678"}');
  exception when raise_exception then rejected := true; end;
  assert rejected, 'one code cannot create two accounts';
end $$;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ begin
  assert not public.delete_unused_invite('TEST01'), 'reserved invite cannot be deleted by issuer';
  assert not public.delete_issued_invite('TEST01'), 'pending signup retains its invite';
  assert not public.hide_pending_invite('TEST02'), 'available invite is not a pending signup';
  assert public.hide_pending_invite('TEST01'), 'issuer can hide pending signup from the list';
  assert public.hide_pending_invite('TEST01'), 'hiding the same pending signup is idempotent';
  assert (select counselor_hidden_at is not null and reserved_user_id is not null from public.invites where code='TEST01'),
    'hidden invite retains its signup reservation';
end $$;
reset role;

-- 가입 후 사용자가 메타데이터를 다른 코드로 바꿔도 예약된 코드로만 연결해야 한다.
update auth.users set raw_user_meta_data='{"invite_code":"TEST02","invite_name":"테스트 내담자","invite_phone":"01012345678"}' where id='20000000-0000-0000-0000-000000000003';
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$ declare rejected boolean := false; begin
  begin perform public.onboard('닉네임','펫',false);
  exception when raise_exception then rejected := true; end;
  assert rejected, 'consent required';
  assert not exists(select 1 from public.profiles where id=auth.uid()), 'failed onboarding has no partial profile';
  perform public.onboard('닉네임','펫',true);
  perform public.onboard('수정 닉네임','펫',true);
  perform public.redeem_invite('TEST01'); -- same owner retries safely
  perform public.submit_check_in(4, array['편안함'], '가상 기록');
  assert (select counselor_id='20000000-0000-0000-0000-000000000001' from public.assignments where client_id=auth.uid()), 'assigned to issuing counselor';
  assert (select count(*)=2 from public.consents where client_id=auth.uid()), 'no duplicate consent on retry';
end $$;
reset role;
do $$ begin
  assert (select redeemed_by='20000000-0000-0000-0000-000000000003' from public.invites where code='TEST01');
  assert (select counselor_hidden_at is not null from public.invites where code='TEST01'), 'completing signup keeps the invite hidden';
  assert public.validate_invite('TEST02','테스트 내담자','01012345678'), 'modified user metadata cannot consume a different invitation';
end $$;

-- 코드가 예약된 상태에서 계정 생성이 롤백되면 예약도 함께 롤백된다.
do $$ begin
  begin
    insert into auth.users(id,raw_user_meta_data) values
      ('20000000-0000-0000-0000-000000000004','{"invite_code":"TEST02","invite_name":"테스트 내담자","invite_phone":"01012345678"}');
    raise exception 'simulate transaction rollback';
  exception when raise_exception then null; end;
  assert public.validate_invite('TEST02','테스트 내담자','01012345678'), 'rollback releases reservation';
end $$;

-- 상담사의 발급은 이름·전화번호가 필수이고, 일반 내담자에게는 허용되지 않는다.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
set local role authenticated;
do $$ declare rejected boolean:=false; begin
  begin perform public.create_invite('가상 이름','01011110000');
  exception when raise_exception then rejected:=true; end;
  assert rejected, 'only counselor can issue invitation';
  assert not exists(select 1 from public.invites where code in ('TEST01','TEST02')), 'client cannot read issued codes';
  assert not public.delete_unused_invite('TEST02'), 'client cannot delete invite';
  assert not public.delete_issued_invite('TEST02'), 'client cannot delete an issued code';
end $$;
reset role;

insert into auth.users(id,raw_app_meta_data) values
 ('20000000-0000-0000-0000-000000000004','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname,role) values
 ('20000000-0000-0000-0000-000000000004','다른 상담사','counselor');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
set local role authenticated;
do $$ begin
  assert not public.delete_issued_invite('TEST01'), 'a different counselor cannot delete a used code';
  assert not public.delete_issued_invite('TEST02'), 'a different counselor cannot delete an available code';
end $$;
reset role;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare v_code text; rejected boolean:=false; begin
  begin perform public.create_invite();
  exception when raise_exception then rejected:=true; end;
  assert rejected, 'legacy creation requires identity';
  v_code:=public.create_invite('  가상   이름  ','010-1111-0000');
  assert exists(select 1 from public.invites where code=v_code and counselor_id=auth.uid()), 'issuer can read newly issued code';
  assert exists(select 1 from public.invites where code='TEST01' and redeemed_at is not null), 'issuer can still read used code';
  assert v_code ~ '^[A-Z0-9]{6}$';
  assert public.validate_invite(v_code,'가상 이름','01011110000'), 'registered identity normalized';
  assert not public.delete_unused_invite('TEST01'), 'used invite cannot be deleted by issuer';
  assert public.delete_unused_invite(lower(v_code)), 'issuer can delete an available invite';
  assert not public.validate_invite(v_code,'가상 이름','01011110000'), 'deleted invite no longer permits signup';
  assert not public.delete_unused_invite(v_code), 'duplicate deletion has no effect';
  assert public.delete_issued_invite('TEST02'), 'issuer can delete an available code with the new function';
  assert public.delete_issued_invite('TEST01'), 'issuer can delete a used code';
  assert not exists(select 1 from public.invites where code='TEST01'), 'deleted code and registration data removed';
  assert not public.delete_issued_invite('TEST01'), 'retry is harmless';
end $$;
reset role;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$ begin
  perform public.onboard('수정 닉네임','펫',true);
  assert exists(select 1 from public.profiles where id=auth.uid()), 'client profile survives code deletion';
  assert exists(select 1 from public.assignments where client_id=auth.uid()), 'counselor assignment survives code deletion';
  assert exists(select 1 from public.check_ins where client_id=auth.uid() and note='가상 기록'), 'check-in survives code deletion';
end $$;
reset role;
rollback;
