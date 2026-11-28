-- Optional private mission reflections. Existing reward RPC stays the single reward implementation.
begin;
alter table public.mission_logs add column note text check (char_length(note) <= 500);
alter table public.mission_logs add column elapsed_seconds integer check (elapsed_seconds between 0 and 86400);
-- Existing self-read RLS remains in effect; no counselor access to raw text is added.
create function public.complete_mission_with_note(p_mission_id text, p_note text default '', p_elapsed_seconds integer default null)
returns json language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_result json; v_m public.missions%rowtype; v_season uuid;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if char_length(coalesce(p_note,'')) > 500 then raise exception '500자 안으로 적어 주세요'; end if;
  if p_elapsed_seconds is not null and (p_elapsed_seconds < 0 or p_elapsed_seconds > 86400) then raise exception '시간을 확인해 주세요'; end if;
  if p_mission_id = 'breath' and (p_elapsed_seconds is null or p_elapsed_seconds < 180) then raise exception '3분 호흡을 마친 뒤 기록해 주세요'; end if;
  v_result := public.complete_mission(p_mission_id);
  -- complete_mission locks this client's pet, so duplicate/concurrent requests cannot replace a saved note.
  if (v_result->>'gained_coins')::int > 0 then
    select * into v_m from public.missions where id = p_mission_id;
    select id into v_season from public.seasons where client_id = v_me and status = 'active';
    update public.mission_logs l set note = nullif(trim(coalesce(p_note,'')),''), elapsed_seconds = p_elapsed_seconds
    where l.client_id = v_me and l.mission_id = p_mission_id and case v_m.kind
      when 'basic' then l.day = public.today_kst()
      when 'weekly' then date_trunc('week',l.day) = date_trunc('week',public.today_kst())
      when 'assigned' then l.season_id is not distinct from v_season end;
  end if;
  return v_result;
end $$;
revoke all on function public.complete_mission_with_note(text,text,integer) from public, anon;
grant execute on function public.complete_mission_with_note(text,text,integer) to authenticated;
update public.missions set title='안부 글 남기기', description='생각나는 사람에게 전하고 싶은 말을 적어요' where id='reach_out';
commit;
