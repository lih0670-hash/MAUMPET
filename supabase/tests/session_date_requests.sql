-- Synthetic users only. Every mutation rolls back, including approved dates.
begin;
insert into auth.users(id,raw_app_meta_data) values
 ('53000000-0000-0000-0000-000000000001','{"maumpet_admin_created":true}'),
 ('53000000-0000-0000-0000-000000000002','{"maumpet_admin_created":true}'),
 ('53000000-0000-0000-0000-000000000003','{"maumpet_admin_created":true}'),
 ('53000000-0000-0000-0000-000000000004','{"maumpet_admin_created":true}');
insert into public.profiles(id,nickname,role) values
 ('53000000-0000-0000-0000-000000000001','일정 승인 테스트','client'),
 ('53000000-0000-0000-0000-000000000002','다른 내담자','client'),
 ('53000000-0000-0000-0000-000000000003','담당 상담사','counselor'),
 ('53000000-0000-0000-0000-000000000004','다른 상담사','counselor');
insert into public.assignments(client_id,counselor_id) values
 ('53000000-0000-0000-0000-000000000001','53000000-0000-0000-0000-000000000003'),
 ('53000000-0000-0000-0000-000000000002','53000000-0000-0000-0000-000000000004');
insert into public.seasons(id,client_id,next_session_date) values
 ('53000000-0000-0000-0000-000000000005','53000000-0000-0000-0000-000000000001',public.today_kst()+7);
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare v_id uuid; denied boolean; begin
 v_id:=public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+9);
 assert v_id=public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+9),'duplicate requests are idempotent';
 assert (select count(*)=1 from public.session_date_requests),'one pending request';
 assert (select next_session_date=public.today_kst()+7 from public.seasons),'request does not change date';
 denied:=false;
 begin perform public.reschedule_season('53000000-0000-0000-0000-000000000005',public.today_kst()+9); exception when insufficient_privilege then denied:=true; end;
 assert denied,'clients cannot directly reschedule';
 denied:=false;
 begin perform public.start_season(auth.uid(),public.today_kst()+9); exception when insufficient_privilege then denied:=true; end;
 assert denied,'clients cannot bypass by replacing season';
 denied:=false;
 begin update public.seasons set next_session_date=public.today_kst()+9 where id='53000000-0000-0000-0000-000000000005'; exception when insufficient_privilege then denied:=true; end;
 assert denied,'direct REST date writes are denied';
 denied:=false;
 begin update public.session_date_requests set status='approved'; exception when insufficient_privilege then denied:=true; end;
 assert denied,'request status is RPC only';
 denied:=false;
 begin perform public.review_session_date_request(v_id,true); exception when insufficient_privilege then denied:=true; end;
 assert denied,'client cannot approve';
end $$;
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000002',true);
set local role authenticated;
do $$ declare denied boolean:=false; begin
 assert (select count(*)=0 from public.session_date_requests),'other clients cannot read requests';
 begin perform public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+10); exception when insufficient_privilege then denied:=true; end;
 assert denied,'cannot request for another client';
end $$;
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000004',true);
set local role authenticated;
do $$ begin
 assert (select count(*)=0 from public.session_date_requests),'unassigned counselors cannot read requests';
 assert not public.review_session_date_request('53000000-0000-0000-0000-000000000099',true);
end $$;
reset role;
-- A known ID from the other client's request must also be rejected by the unassigned counselor.
do $$ declare v_id uuid; begin
 select id into v_id from public.session_date_requests where season_id='53000000-0000-0000-0000-000000000005';
 assert not public.review_session_date_request(v_id,true),'unassigned counselor cannot approve a known request ID';
end $$;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$ declare v_id uuid; begin
 select id into v_id from public.session_date_requests where status='pending';
 assert v_id is not null;
 assert public.review_session_date_request(v_id,true),'assigned counselor approves';
 assert not public.review_session_date_request(v_id,false),'cannot process twice';
 assert (select status='approved' from public.session_date_requests where id=v_id);
 assert (select next_session_date=public.today_kst()+9 from public.seasons),'approval changes confirmed date';
end $$;
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+10);
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$ declare v_id uuid; begin
 select id into v_id from public.session_date_requests where status='pending';
 assert public.review_session_date_request(v_id,false);
 assert (select next_session_date=public.today_kst()+9 from public.seasons),'rejection preserves confirmed date';
end $$;
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000001',true);
set local role authenticated;
do $$ declare v_id uuid; begin
 v_id:=public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+10);
 assert public.cancel_session_date_request(v_id);
 assert not public.cancel_session_date_request(v_id);
 perform public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+11);
end $$;
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$ declare v_id uuid; begin
 select id into v_id from public.session_date_requests where status='pending';
 assert public.reschedule_season('53000000-0000-0000-0000-000000000005',public.today_kst()+12);
 assert (select status='expired' from public.session_date_requests where id=v_id),'changed appointments invalidate old requests';
 assert not public.review_session_date_request(v_id,true);
end $$;
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.request_session_date('53000000-0000-0000-0000-000000000005',public.today_kst()+13);
reset role;
select set_config('request.jwt.claim.sub','53000000-0000-0000-0000-000000000003',true);
set local role authenticated;
do $$ declare v_id uuid; begin
 select id into v_id from public.session_date_requests where status='pending';
 perform public.start_season('53000000-0000-0000-0000-000000000001',public.today_kst()+14);
 assert not public.review_session_date_request(v_id,true),'old season requests cannot apply to new season';
end $$;
reset role;
set local role anon;
do $$ declare denied boolean:=false; begin
 begin perform public.request_session_date('53000000-0000-0000-0000-000000000005',current_date+7); exception when insufficient_privilege then denied:=true; end;
 assert denied,'anonymous calls are denied';
end $$;
reset role;
rollback;
select 'session_date_requests: all assertions passed; synthetic rows rolled back' as result;
