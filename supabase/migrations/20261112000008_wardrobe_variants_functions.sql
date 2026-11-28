-- 옷 3종/신발 3종과 안경·모자 동시 착용. 기존 보유·착용·코인을 보존한다.
begin;
alter table public.items drop constraint items_wear_slot_check;
update public.items set wear_slot=case when id='season_star' then 'hat' else 'eyes' end where wear_slot='head';
alter table public.items add constraint items_wear_slot_check check (wear_slot in ('eyes','hat','body','lower'));
insert into public.items(id,name,slot,image,price,wear_slot) values
  ('shirt_stripe','줄무늬 티셔츠','accessory','shirt-stripe.svg',30,'body'),
  ('hoodie','분홍 후드티','accessory','hoodie.svg',30,'body'),
  ('boots','하늘색 부츠','accessory','boots.svg',30,'lower'),
  ('loafers','크림 로퍼','accessory','loafers.svg',30,'lower')
on conflict(id) do nothing;
-- 기존 set_pet_accessory는 wear_slot이 같은 항목만 교체하므로 함수/RLS 변경이 필요 없다.
commit;
