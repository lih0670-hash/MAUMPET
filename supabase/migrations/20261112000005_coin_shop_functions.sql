-- 미션은 코인 지급, 가구는 상점 구매. 기존 보유품과 배치 좌표는 보존한다.
begin;
alter table public.missions add column coins integer not null default 5 check (coins > 0);
update public.missions set coins = case when kind = 'basic' then 5 else 10 end;
alter table public.items add column price integer not null default 30 check (price > 0);
create table public.coin_wallets (
  client_id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0)
);
alter table public.coin_wallets enable row level security;
create policy "wallet self read" on public.coin_wallets for select to authenticated using (client_id = auth.uid());
revoke all on public.coin_wallets from anon, authenticated;
grant select on public.coin_wallets to authenticated;

create or replace function public.complete_mission(p_mission_id text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid(); v_m public.missions%rowtype; v_season uuid;
  v_gain int := 0; v_coins int := 0; v_balance int; v_done boolean;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  -- 같은 사용자의 미션 완료를 직렬화하여 중복 클릭/동시 요청을 막는다.
  perform 1 from public.pets where client_id = v_me for update;
  if not found then raise exception '먼저 펫을 만들어 주세요'; end if;
  select * into v_m from public.missions where id = p_mission_id;
  if not found then raise exception '없는 미션입니다'; end if;
  select id into v_season from public.seasons where client_id = v_me and status = 'active';
  if v_m.kind = 'assigned' and not exists (
    select 1 from public.seasons where id = v_season and nullif(trim(assigned_mission),'') is not null
  ) then raise exception '상담사 미션이 없습니다'; end if;
  insert into public.coin_wallets(client_id) values(v_me) on conflict do nothing;
  select balance into v_balance from public.coin_wallets where client_id = v_me for update;
  select exists (
    select 1 from public.mission_logs l where l.client_id = v_me and l.mission_id = v_m.id
    and case v_m.kind
      when 'basic' then l.day = public.today_kst()
      when 'weekly' then date_trunc('week',l.day) = date_trunc('week',public.today_kst())
      when 'assigned' then l.season_id is not distinct from v_season end
  ) into v_done;
  if not v_done then
    insert into public.mission_logs(client_id,season_id,mission_id,day) values(v_me,v_season,v_m.id,public.today_kst());
    v_gain := public._award_xp(v_me,v_m.xp,'mission:' || v_m.id,v_m.kind = 'basic');
    v_coins := v_m.coins;
    update public.coin_wallets set balance = balance + v_coins where client_id = v_me returning balance into v_balance;
  end if;
  return (public._pet_state(v_me,v_gain,null)::jsonb || jsonb_build_object('gained_coins',v_coins,'balance',v_balance))::json;
end $$;
revoke all on function public.complete_mission(text) from public, anon;
grant execute on function public.complete_mission(text) to authenticated;

create function public.purchase_item(p_item text)
returns json language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_price int; v_balance int;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if not exists(select 1 from public.pets where client_id = v_me) then raise exception '먼저 펫을 만들어 주세요'; end if;
  select price into v_price from public.items where id = p_item;
  if not found then raise exception '구매할 수 없는 가구입니다'; end if;
  insert into public.coin_wallets(client_id) values(v_me) on conflict do nothing;
  select balance into v_balance from public.coin_wallets where client_id = v_me for update;
  if exists(select 1 from public.inventory where client_id = v_me and item_id = p_item) then
    raise exception '이미 보유한 가구입니다';
  end if;
  if v_balance < v_price then raise exception '코인이 부족합니다'; end if;
  update public.coin_wallets set balance = balance - v_price where client_id = v_me returning balance into v_balance;
  insert into public.inventory(client_id,item_id,placed) values(v_me,p_item,false);
  return json_build_object('balance',v_balance,'item_id',p_item);
end $$;
revoke all on function public.purchase_item(text) from public, anon;
grant execute on function public.purchase_item(text) to authenticated;
-- missions.item_id는 이전 데모 기록의 출처를 읽는 용도로만 보존하며 보상 지급에 사용하지 않는다.
-- 과거 기록에 코인을 소급 지급하지 않는다. 신규 완료부터 적립한다.
commit;
