-- 이름·전화번호는 초대 사전 등록/대조용이다. profiles에는 닉네임만 유지한다.
-- 기존 코드에는 등록 정보가 없으므로 새 화면에서 사용할 초대코드를 다시 발급한다.
begin;
alter table public.invites add column invitee_name text, add column invitee_phone text;
alter table public.invites add constraint invites_identity_pair check (
  (invitee_name is null and invitee_phone is null) or
  (invitee_name is not null and char_length(invitee_name) between 1 and 80
    and invitee_phone is not null and invitee_phone ~ '^[0-9]{9,15}$')
);
-- 기존 invites RLS 유지: 발급 상담사만 직접 조회, 익명 사용자는 테이블 접근 불가.

create function public._invite_name(p_value text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(btrim(p_value), '\s+', ' ', 'g');
$$;
create function public._invite_phone(p_value text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(p_value, '[[:space:]()+.\-]', '', 'g');
$$;
revoke all on function public._invite_name(text), public._invite_phone(text) from public, anon, authenticated;

-- 구형 화면/API가 코드만 보내는 요청은 실패하게 한다.
create or replace function public.validate_invite(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$ select false; $$;

create function public.validate_invite(p_code text, p_name text, p_phone text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = upper(trim(p_code)) and i.redeemed_by is null and i.reserved_user_id is null
      and i.invitee_name = public._invite_name(p_name)
      and i.invitee_phone = public._invite_phone(p_phone)
  );
$$;
revoke all on function public.validate_invite(text,text,text) from public;
grant execute on function public.validate_invite(text,text,text) to anon, authenticated;

create or replace function public.create_invite()
returns text language plpgsql security definer set search_path = '' as $$
begin raise exception '내담자의 이름과 전화번호를 먼저 등록해 주세요'; end;
$$;

create function public.create_invite(p_name text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_name text := public._invite_name(p_name);
  v_phone text := public._invite_phone(p_phone);
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null or not public.is_counselor() then raise exception '상담사만 초대할 수 있습니다'; end if;
  if v_name is null or v_name = '' or char_length(v_name)>80 or v_phone is null or v_phone !~ '^[0-9]{9,15}$' then
    raise exception '이름과 전화번호를 올바르게 입력해 주세요';
  end if;
  loop
    select string_agg(substr(v_alphabet, (floor(random()*char_length(v_alphabet))+1)::int,1),'')
      into v_code from generate_series(1,6);
    begin
      insert into public.invites(code,counselor_id,invitee_name,invitee_phone)
        values(v_code,auth.uid(),v_name,v_phone);
      return v_code;
    exception when unique_violation then null;
    end;
  end loop;
end $$;
revoke all on function public.create_invite(text,text) from public, anon;
grant execute on function public.create_invite(text,text) to authenticated;

-- BEFORE에서 정보 일치 검증 + 초대 행 잠금, 기존 AFTER에서 새 Auth UUID로 예약.
-- 같은 트랜잭션에서 잠금을 유지하므로 동시 가입도 같은 코드를 중복 사용할 수 없다.
create function public.match_signup_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inv public.invites%rowtype;
begin
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=upper(trim(new.raw_user_meta_data->>'invite_code')) for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null
    or v_inv.invitee_name is null or v_inv.invitee_phone is null
    or v_inv.invitee_name is distinct from public._invite_name(new.raw_user_meta_data->>'invite_name')
    or v_inv.invitee_phone is distinct from public._invite_phone(new.raw_user_meta_data->>'invite_phone') then
    raise exception '초대 정보를 확인할 수 없습니다';
  end if;
  -- 검증 후 이름·전화번호를 Auth 사용자 메타데이터에 중복 저장하지 않는다.
  new.raw_user_meta_data := new.raw_user_meta_data - 'invite_name' - 'invite_phone';
  return new;
end $$;
revoke all on function public.match_signup_identity() from public, anon, authenticated;
create trigger maumpet_match_signup_identity
  before insert on auth.users for each row execute function public.match_signup_identity();

-- 기존 회원도 코드만으로 다른 사람의 미예약 초대를 가져갈 수 없도록 예약 소유권 확인.
create or replace function public.redeem_invite(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_inv public.invites%rowtype;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id=i.counselor_id and c.role='counselor'
    where i.code=upper(trim(p_code)) for update of i;
  if not found then raise exception '초대 정보를 확인할 수 없습니다'; end if;
  if v_inv.redeemed_by=v_me then return; end if;
  if v_inv.reserved_user_id is distinct from v_me or v_inv.redeemed_by is not null then
    raise exception '초대 정보를 확인할 수 없습니다';
  end if;
  if not exists(select 1 from public.profiles where id=v_me and role='client') then
    raise exception '내담자 프로필이 필요합니다';
  end if;
  insert into public.assignments(client_id,counselor_id) values(v_me,v_inv.counselor_id)
    on conflict(client_id) do update set counselor_id=excluded.counselor_id,created_at=now();
  update public.profiles p set org_id=c.org_id from public.profiles c
    where p.id=v_me and c.id=v_inv.counselor_id;
  update public.invites set redeemed_by=v_me,redeemed_at=now() where code=v_inv.code;
end $$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;
commit;
