begin;

-- Appointment requests never change the confirmed season until its counselor approves.
create table public.session_date_requests (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  original_date date,
  requested_date date not null check (isfinite(requested_date)),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','expired')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  check (requested_date is distinct from original_date)
);
create unique index session_date_requests_one_pending on public.session_date_requests(season_id) where status='pending';
create index session_date_requests_client_history on public.session_date_requests(client_id, created_at desc);
alter table public.session_date_requests enable row level security;
create policy "appointment participants read" on public.session_date_requests for select to authenticated
  using (client_id=auth.uid() or (public.is_counselor() and public.is_counselor_of(client_id)));
revoke all on public.session_date_requests from anon, authenticated;
grant select on public.session_date_requests to authenticated;

-- Close pending requests whenever an appointment is independently changed or a season closes.
create function public.expire_session_date_requests()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.next_session_date is distinct from old.next_session_date or new.status <> 'active' then
    update public.session_date_requests set status='expired', reviewed_at=now()
      where season_id=new.id and status='pending';
  end if;
  return new;
end; $$;
revoke all on function public.expire_session_date_requests() from public, anon, authenticated;
create trigger seasons_expire_date_requests after update of next_session_date, status on public.seasons
  for each row execute function public.expire_session_date_requests();

create function public.request_session_date(p_season uuid, p_next_session date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_season public.seasons%rowtype; v_request public.session_date_requests%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception using errcode='42501',message='로그인이 필요해요.'; end if;
  select * into v_season from public.seasons where id=p_season for update;
  if not found or v_season.client_id<>auth.uid() or v_season.status<>'active'
    or not exists(select 1 from public.profiles where id=auth.uid() and role='client') then
    raise exception using errcode='42501',message='현재 본인 시즌에서만 변경을 요청할 수 있어요.';
  end if;
  if not exists(select 1 from public.assignments where client_id=auth.uid()) then
    raise exception using errcode='22023',message='담당 상담사 연결을 먼저 확인해 주세요.';
  end if;
  if p_next_session is null or not isfinite(p_next_session) or p_next_session<public.today_kst()
    or p_next_session is not distinct from v_season.next_session_date then
    raise exception using errcode='22023',message='현재 상담일과 다른 오늘 이후 날짜를 선택해 주세요.';
  end if;
  select * into v_request from public.session_date_requests where season_id=p_season and status='pending';
  if found then
    if v_request.requested_date=p_next_session then return v_request.id; end if;
    raise exception using errcode='22023',message='기존 요청을 취소한 뒤 다시 요청해 주세요.';
  end if;
  insert into public.session_date_requests(season_id,client_id,original_date,requested_date)
    values(p_season,auth.uid(),v_season.next_session_date,p_next_session) returning id into v_id;
  return v_id;
end; $$;

create function public.cancel_session_date_request(p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_season uuid;
begin
  select season_id into v_season from public.session_date_requests where id=p_request and client_id=auth.uid();
  if not found then return false; end if;
  perform 1 from public.seasons where id=v_season for update;
  update public.session_date_requests set status='cancelled',reviewed_at=now(),reviewed_by=auth.uid()
    where id=p_request and client_id=auth.uid() and status='pending';
  return found;
end; $$;

create function public.review_session_date_request(p_request uuid, p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_request public.session_date_requests%rowtype; v_season public.seasons%rowtype;
begin
  if auth.uid() is null or not public.is_counselor() then
    raise exception using errcode='42501',message='담당 상담사만 요청을 처리할 수 있어요.';
  end if;
  select * into v_request from public.session_date_requests where id=p_request;
  if not found or not public.is_counselor_of(v_request.client_id) then return false; end if;
  -- All mutation paths lock the season before a request, including cancellation and the trigger.
  select * into v_season from public.seasons where id=v_request.season_id for update;
  select * into v_request from public.session_date_requests where id=p_request for update;
  if not public.is_counselor_of(v_request.client_id) or v_request.status<>'pending' or p_approve is null then return false; end if;
  if v_season.status<>'active' or v_season.client_id<>v_request.client_id
    or v_season.next_session_date is distinct from v_request.original_date
    or (p_approve and v_request.requested_date<public.today_kst()) then
    update public.session_date_requests set status='expired',reviewed_at=now(),reviewed_by=auth.uid() where id=p_request;
    return false;
  end if;
  if p_approve then
    update public.seasons set next_session_date=v_request.requested_date where id=v_season.id;
  end if;
  update public.session_date_requests set status=case when p_approve then 'approved' else 'rejected' end,
    reviewed_at=now(),reviewed_by=auth.uid() where id=p_request;
  return true;
end; $$;

-- The former RPC also allowed self-service changes; enforce approval even outside the UI.
create or replace function public.reschedule_season(p_season uuid,p_next_session date)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.is_counselor() then
    raise exception using errcode='42501',message='상담일 변경은 담당 상담사의 승인이 필요해요.';
  end if;
  if p_next_session is null or not isfinite(p_next_session) or p_next_session<public.today_kst() then
    raise exception using errcode='22023',message='오늘 이후의 상담일을 선택해 주세요.';
  end if;
  update public.seasons set next_session_date=p_next_session
    where id=p_season and status='active' and public.is_counselor_of(client_id);
  return found;
end; $$;

-- Preserve first-time setup, but clients cannot bypass approval by replacing an existing season.
create or replace function public.start_season(p_client uuid,p_next_session date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_counselor boolean:=public.is_counselor() and public.is_counselor_of(p_client);
begin
  if auth.uid() is null or not (v_counselor or p_client=auth.uid()) then
    raise exception using errcode='42501',message='권한이 없어요.';
  end if;
  if p_next_session is null or not isfinite(p_next_session) or p_next_session<public.today_kst() then
    raise exception using errcode='22023',message='오늘 이후의 상담일을 선택해 주세요.';
  end if;
  perform 1 from public.profiles where id=p_client for update;
  if not found then raise exception using errcode='22023',message='내담자 정보를 확인해 주세요.'; end if;
  if not v_counselor and exists(select 1 from public.seasons where client_id=p_client) then
    raise exception using errcode='42501',message='새 시즌은 담당 상담사만 시작할 수 있어요.';
  end if;
  update public.seasons set status='closed' where client_id=p_client and status='active';
  insert into public.seasons(client_id,next_session_date) values(p_client,p_next_session) returning id into v_id;
  return v_id;
end; $$;

-- Direct REST inserts/updates cannot bypass the RPC workflow.
drop policy if exists "season client insert" on public.seasons;
drop policy if exists "season update" on public.seasons;
create policy "season counselor update" on public.seasons for update to authenticated
  using (public.is_counselor() and public.is_counselor_of(client_id))
  with check (public.is_counselor() and public.is_counselor_of(client_id));
revoke insert, update on public.seasons from anon, authenticated;
grant update(assigned_mission,counselor_note) on public.seasons to authenticated;

revoke all on function public.request_session_date(uuid,date) from public,anon;
revoke all on function public.cancel_session_date_request(uuid) from public,anon;
revoke all on function public.review_session_date_request(uuid,boolean) from public,anon;
revoke all on function public.reschedule_season(uuid,date) from public,anon;
revoke all on function public.start_season(uuid,date) from public,anon;
grant execute on function public.request_session_date(uuid,date) to authenticated;
grant execute on function public.cancel_session_date_request(uuid) to authenticated;
grant execute on function public.review_session_date_request(uuid,boolean) to authenticated;
grant execute on function public.reschedule_season(uuid,date) to authenticated;
grant execute on function public.start_season(uuid,date) to authenticated;
notify pgrst, 'reload schema';
commit;
