-- 두 가구 + 다섯 착용 소품. 내부 ID와 보유권은 유지한다.
begin;
alter table public.items add column wear_slot text check (wear_slot in ('head','body','lower'));
-- 이전 장식의 위치만 비우고 신규 착용품으로 전환한다.
update public.inventory set placed=false,placement=null,equipped=false where item_id in ('frame','trophy','phone','season_star');
update public.items set name='사각 선글라스',slot='accessory',image='sunglasses.svg',wear_slot='head' where id='sneakers';
update public.items set name='초록 조끼',slot='accessory',image='vest.svg',wear_slot='body' where id='frame';
update public.items set name='분홍 운동화',slot='accessory',image='shoes.svg',wear_slot='lower' where id='trophy';
update public.items set name='동그란 선글라스',slot='accessory',image='round-glasses.svg',wear_slot='head' where id='phone';
update public.items set name='새싹 모자',slot='accessory',image='hat.svg',wear_slot='head' where id='season_star';
alter table public.items add constraint items_wear_slot_matches check ((slot='accessory') = (wear_slot is not null));
create or replace function public.set_pet_accessory(p_item text,p_equipped boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_me uuid:=auth.uid(); v_wear text;
begin
  if v_me is null then raise exception '로그인이 필요합니다'; end if;
  if p_equipped is null then raise exception '착용 여부가 필요합니다'; end if;
  perform 1 from public.pets where client_id=v_me for update;
  if not found then raise exception '먼저 펫을 만들어 주세요'; end if;
  if not exists(select 1 from public.inventory inv join public.items i on i.id=inv.item_id
    where inv.client_id=v_me and inv.item_id=p_item and i.slot='accessory') then
    raise exception '보유한 착용 아이템을 선택해 주세요';
  end if;
  select wear_slot into v_wear from public.items where id=p_item;
  if p_equipped then
    update public.inventory inv set equipped=false from public.items i
      where inv.client_id=v_me and inv.equipped and inv.item_id=i.id and i.wear_slot=v_wear;
  end if;
  update public.inventory set equipped=p_equipped,placed=false,placement=null where client_id=v_me and item_id=p_item;
end $$;
revoke all on function public.set_pet_accessory(text,boolean) from public,anon;
grant execute on function public.set_pet_accessory(text,boolean) to authenticated;
commit;
