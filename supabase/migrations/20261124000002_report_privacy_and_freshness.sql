begin;

-- Counselors receive only the client-approved projection, never the raw row.
create or replace function public.get_counselor_reports()
returns setof jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_counselor() then
    raise exception using errcode = '42501', message = '상담사 로그인이 필요해요.';
  end if;
  return query
  select jsonb_build_object(
    'id', r.id, 'season_id', r.season_id, 'client_id', r.client_id,
    'stats', jsonb_build_object(
      'period', r.stats->'period', 'days_in_season', r.stats->'days_in_season',
      'days_recorded', r.stats->'days_recorded',
      'source_stale', coalesce(r.stats->'source_stale', 'false'::jsonb),
      'mood_by_day', case when 'mood' = any(r.hidden_fields) then '[]'::jsonb else coalesce(r.stats->'mood_by_day','[]'::jsonb) end,
      'top_emotions', case when 'emotions' = any(r.hidden_fields) then '[]'::jsonb else coalesce(r.stats->'top_emotions','[]'::jsonb) end,
      'missions', case when 'missions' = any(r.hidden_fields) then '[]'::jsonb else coalesce(r.stats->'missions','[]'::jsonb) end
    ) || case when 'summary' = any(r.hidden_fields) then '{}'::jsonb
              else jsonb_build_object('themes',coalesce(r.stats->'themes','[]'::jsonb)) end,
    'summary', case when 'summary' = any(r.hidden_fields) then null else r.summary end,
    'safety_flag', false, 'client_note', r.client_note,
    'hidden_fields', r.hidden_fields, 'shared_at', r.shared_at
  )
  from public.reports r
  where r.shared_at is not null and public.is_counselor_of(r.client_id);
end;
$$;
revoke all on function public.get_counselor_reports() from public, anon;
grant execute on function public.get_counselor_reports() to authenticated;
drop policy if exists "report counselor read" on public.reports;

-- Editing source records marks the existing snapshot as stale without losing it.
create or replace function public.mark_report_source_stale()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    update public.reports set stats = stats || '{"source_stale":true}'::jsonb, updated_at = now()
      where season_id = old.season_id and client_id = old.client_id;
  end if;
  if tg_op <> 'DELETE' then
    update public.reports set stats = stats || '{"source_stale":true}'::jsonb, updated_at = now()
      where season_id = new.season_id and client_id = new.client_id;
    return new;
  end if;
  return old;
end;
$$;
revoke all on function public.mark_report_source_stale() from public, anon, authenticated;
drop trigger if exists check_ins_stale_report on public.check_ins;
create trigger check_ins_stale_report after insert or update or delete on public.check_ins
  for each row execute function public.mark_report_source_stale();
drop trigger if exists mission_logs_stale_report on public.mission_logs;
create trigger mission_logs_stale_report after insert or update or delete on public.mission_logs
  for each row execute function public.mark_report_source_stale();

create or replace function public.mark_rescheduled_report_stale()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.next_session_date is distinct from old.next_session_date then
    update public.reports set stats = stats || '{"source_stale":true}'::jsonb, updated_at = now()
      where season_id = new.id and client_id = new.client_id;
  end if;
  return new;
end;
$$;
revoke all on function public.mark_rescheduled_report_stale() from public, anon, authenticated;
drop trigger if exists seasons_stale_report on public.seasons;
create trigger seasons_stale_report after update of next_session_date on public.seasons
  for each row execute function public.mark_rescheduled_report_stale();

notify pgrst, 'reload schema';
commit;
