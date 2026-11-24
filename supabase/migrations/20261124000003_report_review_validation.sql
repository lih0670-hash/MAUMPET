begin;
create or replace function public.review_report(p_report uuid, p_hidden text[], p_note text, p_summary text, p_share boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_stats jsonb;
begin
  select stats into v_stats from public.reports
    where id = p_report and client_id = auth.uid() for update;
  if not found then
    raise exception using errcode = '42501', message = '리포트를 찾을 수 없어요.';
  end if;
  if not coalesce(p_hidden,'{}'::text[]) <@ array['mood','emotions','missions','summary']::text[] then
    raise exception using errcode = '22023', message = '공유 항목을 다시 선택해 주세요.';
  end if;
  if p_summary is not null then
    raise exception using errcode = '22023', message = '요약은 리포트를 다시 만들어 변경해 주세요.';
  end if;
  if p_share and coalesce((v_stats->>'source_stale')::boolean,false) then
    raise exception using errcode = '22023', message = '최신 기록으로 리포트를 다시 만든 뒤 공유해 주세요.';
  end if;
  update public.reports
    set hidden_fields = coalesce(p_hidden,'{}'::text[]),
        client_note = nullif(trim(p_note),''),
        shared_at = case when p_share then coalesce(shared_at,now()) else null end,
        updated_at = now()
    where id = p_report and client_id = auth.uid();
end;
$$;
revoke all on function public.review_report(uuid,text[],text,text,boolean) from public, anon;
grant execute on function public.review_report(uuid,text[],text,text,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
