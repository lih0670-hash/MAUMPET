-- DB 담당자가 테스트 DB에서 검증한 후 적용한다. 기존 데이터는 유지한다.
-- 신규 내담자: 코드 사전 확인 → Auth 가입 시 예약 → 온보딩과 담당 연결을 한 트랜잭션으로 처리.
begin;

alter table public.invites
  add column reserved_user_id uuid references auth.users(id) on delete set null;
create unique index invites_one_reservation_per_user
  on public.invites(reserved_user_id) where reserved_user_id is not null;
-- invites의 기존 RLS는 유지하며 anon에 테이블 조회 권한을 추가하지 않는다.

create function public.validate_invite(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = upper(trim(p_code)) and i.redeemed_by is null and i.reserved_user_id is null
  );
$$;
revoke all on function public.validate_invite(text) from public;
grant execute on function public.validate_invite(text) to anon, authenticated;

-- 공개 signUp API를 직접 호출해도 코드 없는 계정이 만들어지지 않도록 DB에서 강제한다.
-- raw_user_meta_data는 사용자가 수정할 수 있으므로 이후 연결 판단은 반드시 예약 컬럼을 사용한다.
create function public.reserve_signup_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(trim(new.raw_user_meta_data ->> 'invite_code'));
  v_inv public.invites%rowtype;
begin
  -- 관리자 전용 계정 생성/테스트 픽스처. app metadata는 일반 사용자가 설정할 수 없다.
  -- 이 표시는 역할 권한을 부여하지 않는다. 상담사 프로필은 관리자가 별도로 만든다.
  if new.raw_app_meta_data ->> 'maumpet_admin_created' = 'true' then return new; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = v_code for update of i;
  if not found or v_inv.redeemed_by is not null or v_inv.reserved_user_id is not null then
    raise exception '사용할 수 없는 상담사 초대코드입니다';
  end if;
  update public.invites set reserved_user_id = new.id where code = v_inv.code;
  return new;
end $$;
revoke all on function public.reserve_signup_invite() from public, anon, authenticated;
create trigger maumpet_reserve_signup_invite
  after insert on auth.users for each row execute function public.reserve_signup_invite();

create or replace function public.redeem_invite(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_inv public.invites%rowtype;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  select i.* into v_inv from public.invites i
    join public.profiles c on c.id = i.counselor_id and c.role = 'counselor'
    where i.code = upper(trim(p_code)) for update of i;
  if not found then raise exception '사용할 수 없는 상담사 초대코드입니다'; end if;
  if v_inv.reserved_user_id is not null and v_inv.reserved_user_id <> v_me then
    raise exception '사용할 수 없는 상담사 초대코드입니다';
  end if;
  if v_inv.redeemed_by = v_me then return; end if;
  if v_inv.redeemed_by is not null then raise exception '이미 사용된 초대코드입니다'; end if;
  if not exists (select 1 from public.profiles where id = v_me and role = 'client') then
    raise exception '내담자 프로필이 필요합니다';
  end if;
  insert into public.assignments (client_id, counselor_id) values (v_me, v_inv.counselor_id)
    on conflict (client_id) do update set counselor_id = excluded.counselor_id, created_at = now();
  update public.profiles p set org_id = c.org_id
    from public.profiles c where p.id = v_me and c.id = v_inv.counselor_id;
  update public.invites set reserved_user_id = v_me, redeemed_by = v_me, redeemed_at = now()
    where code = v_inv.code;
end $$;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- 기존 공개 인자를 유지한다. 클라이언트가 보내는 코드 대신 서버에 예약된 코드를 사용한다.
create or replace function public.onboard(p_nickname text, p_pet_name text, p_sensitive_consent boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_code text;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if p_sensitive_consent is distinct from true then raise exception '동의가 필요합니다'; end if;
  -- 같은 계정의 중복 온보딩 요청도 직렬화한다.
  perform 1 from auth.users where id = v_me for update;
  select code into v_code from public.invites where reserved_user_id = v_me for update;
  -- 기존에 가입을 마친 사용자의 프로필 갱신은 허용한다.
  if v_code is null and not exists (select 1 from public.profiles where id = v_me) then
    raise exception '상담사 초대코드 확인 후 가입해 주세요';
  end if;
  insert into public.profiles (id, nickname) values (v_me, p_nickname)
    on conflict (id) do update set nickname = excluded.nickname;
  insert into public.pets (client_id, name) values (v_me, p_pet_name)
    on conflict (client_id) do nothing;
  insert into public.consents (client_id, type, version)
    select v_me, t, 'v0.1' from unnest(array['service', 'sensitive_data']) t
    where not exists (select 1 from public.consents c
      where c.client_id = v_me and c.type = t and c.version = 'v0.1' and c.revoked_at is null);
  if v_code is not null then perform public.redeem_invite(v_code); end if;
end $$;
revoke all on function public.onboard(text, text, boolean) from public, anon;
grant execute on function public.onboard(text, text, boolean) to authenticated;

commit;
