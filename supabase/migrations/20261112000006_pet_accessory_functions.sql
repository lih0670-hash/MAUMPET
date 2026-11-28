begin;
alter table public.inventory add column equipped boolean not null default false;
-- 보유권/구매 기록의 ID는 유지하고, 이전 바닥 소품을 착용 소품으로 전환한다.
update public.items set name='선글라스',slot='accessory',image='sunglasses.svg' where id='sneakers';
update public.inventory set placed=false,placement=null where item_id='sneakers';

create function public._check_inventory_usage() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_slot text;
begin
  select slot into v_slot from public.items where id=new.item_id;
  if v_slot='accessory' and (new.placed or new.placement is not null) then
    raise exception '착용 아이템은 방에 배치할 수 없습니다';
  end if;
  if v_slot<>'accessory' and new.equipped then raise exception '가구는 착용할 수 없습니다'; end if;
  return new;
end $$;
revoke all on function public._check_inventory_usage() from public,anon,authenticated;
create trigger check_inventory_usage before insert or update on public.inventory
  for each row execute function public._check_inventory_usage();

create function public.set_pet_accessory(p_item text,p_equipped boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_me uuid:=auth.uid();
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if p_equipped is null then raise exception '착용 여부가 필요합니다'; end if;
  perform 1 from public.pets where client_id=v_me for update;
  if not found then raise exception '먼저 펫을 만들어 주세요'; end if;
  if not exists(select 1 from public.inventory inv join public.items i on i.id=inv.item_id
    where inv.client_id=v_me and inv.item_id=p_item and i.slot='accessory') then
    raise exception '보유한 착용 아이템을 선택해 주세요';
  end if;
  if p_equipped then update public.inventory set equipped=false where client_id=v_me and equipped; end if;
  update public.inventory set equipped=p_equipped,placed=false,placement=null where client_id=v_me and item_id=p_item;
end $$;
revoke all on function public.set_pet_accessory(text,boolean) from public,anon;
grant execute on function public.set_pet_accessory(text,boolean) to authenticated;
-- 기존 inventory RLS를 유지한다. 변경은 소유권 확인 RPC로만 가능하다.
commit;
