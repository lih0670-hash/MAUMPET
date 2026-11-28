begin;

alter table public.invites add column counselor_hidden_at timestamptz;

create function public.hide_pending_invite(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  update public.invites i
    set counselor_hidden_at = coalesce(i.counselor_hidden_at, now())
    where i.code = upper(trim(p_code))
      and i.counselor_id = v_user
      and i.reserved_user_id is not null
      and i.redeemed_by is null
      and i.redeemed_at is null
      and exists (select 1 from public.profiles p where p.id = v_user and p.role = 'counselor');
  return found;
end $$;

revoke all on function public.hide_pending_invite(text) from public, anon, authenticated;
grant execute on function public.hide_pending_invite(text) to authenticated;

commit;
