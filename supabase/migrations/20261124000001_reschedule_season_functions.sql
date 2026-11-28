begin;

-- An appointment change keeps the active season and all of its existing records.
create or replace function public.reschedule_season(p_season uuid, p_next_session date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception using errcode = '42501', message = '로그인이 필요해요.';
  end if;

  if p_next_session is null or not isfinite(p_next_session) or p_next_session < public.today_kst() then
    raise exception using errcode = '22023', message = '오늘 이후의 상담일을 선택해 주세요.';
  end if;

  update public.seasons as season
     set next_session_date = p_next_session
   where season.id = p_season
     and season.status = 'active'
     and (season.client_id = v_user or public.is_counselor_of(season.client_id));

  return found;
end;
$$;

revoke all on function public.reschedule_season(uuid, date) from public, anon;
grant execute on function public.reschedule_season(uuid, date) to authenticated;

commit;
