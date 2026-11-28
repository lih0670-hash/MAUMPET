-- GoTrue sets custom app_metadata AFTER auth.users INSERT. Reserve a trusted UUID first.
-- Public signup cannot choose this UUID or write this administrator-only reservation.
begin;
create table public.admin_signup_reservations (
  user_id uuid primary key,
  email text not null unique check (email = lower(trim(email))),
  created_at timestamptz not null default now()
);
alter table public.admin_signup_reservations enable row level security;
revoke all on public.admin_signup_reservations from public, anon, authenticated;
grant select, insert, delete on public.admin_signup_reservations to service_role;
grant insert on public.profiles to service_role;

create or replace function public.match_signup_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inv public.invites%rowtype;
begin
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  if exists(select 1 from public.admin_signup_reservations r where r.user_id=new.id and r.email=lower(trim(new.email))) then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=upper(trim(new.raw_user_meta_data->>'invite_code')) for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null
    or v_inv.invitee_name is null or v_inv.invitee_phone is null
    or v_inv.invitee_name is distinct from public._invite_name(new.raw_user_meta_data->>'invite_name')
    or v_inv.invitee_phone is distinct from public._invite_phone(new.raw_user_meta_data->>'invite_phone') then
    raise exception '초대 정보를 확인할 수 없습니다';
  end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'invite_name' - 'invite_phone';
  return new;
end $$;
revoke all on function public.match_signup_identity() from public, anon, authenticated;

create or replace function public.reserve_signup_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_code text := upper(trim(new.raw_user_meta_data ->> 'invite_code')); v_inv public.invites%rowtype;
begin
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  delete from public.admin_signup_reservations where user_id=new.id and email=lower(trim(new.email));
  if found then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=v_code for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null then
    raise exception '사용할 수 없는 상담사 초대코드입니다';
  end if;
  update public.invites set reserved_user_id=new.id where code=v_inv.code;
  return new;
end $$;
revoke all on function public.reserve_signup_invite() from public, anon, authenticated;
commit;
