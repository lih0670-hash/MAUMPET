begin;
set local role service_role;
insert into public.admin_signup_reservations(user_id,email) values
 ('52000000-0000-0000-0000-000000000001','bootstrap@example.test');
reset role;
-- Reproduce real GoTrue ordering: initial INSERT has only default app metadata.
insert into auth.users(id,email) values ('52000000-0000-0000-0000-000000000001','bootstrap@example.test');
update auth.users set raw_app_meta_data='{"maumpet_admin_created":true}' where id='52000000-0000-0000-0000-000000000001';
do $$ declare rejected boolean; begin
  assert not exists(select 1 from public.admin_signup_reservations), 'reservation consumed atomically';
  rejected:=false;
  begin insert into auth.users(id,email) values ('52000000-0000-0000-0000-000000000002','bootstrap@example.test'); exception when raise_exception then rejected:=true; end;
  assert rejected, 'email alone does not bypass invitations';
end $$;
set local role authenticated;
do $$ declare rejected boolean; begin
  rejected:=false;
  begin insert into public.admin_signup_reservations values ('52000000-0000-0000-0000-000000000003','self-promote@example.test',now()); exception when insufficient_privilege then rejected:=true; end;
  assert rejected, 'client cannot create administrator reservation';
  rejected:=false;
  begin perform * from public.admin_signup_reservations; exception when insufficient_privilege then rejected:=true; end;
  assert rejected, 'client cannot read bootstrap email';
end $$;
reset role;
rollback;
