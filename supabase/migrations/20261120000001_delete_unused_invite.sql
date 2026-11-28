begin;

create function public.delete_unused_invite(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  -- DELETE locks the same row as signup, so an invite already reserved by signup is kept.
  delete from public.invites i
    where i.code = upper(trim(p_code))
      and i.counselor_id = v_user
      and i.reserved_user_id is null
      and i.redeemed_by is null
      and i.redeemed_at is null
      and exists (select 1 from public.profiles p where p.id = v_user and p.role = 'counselor');
  return found;
end $$;

revoke all on function public.delete_unused_invite(text) from public, anon, authenticated;
grant execute on function public.delete_unused_invite(text) to authenticated;

commit;
