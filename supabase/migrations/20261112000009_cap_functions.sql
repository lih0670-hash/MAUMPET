-- 모자 슬롯을 공유하는 캡모자. 착용 교체·소유권·가격 검증은 기존 RPC를 사용한다.
begin;
insert into public.items(id,name,slot,image,price,wear_slot)
values('cap','하늘색 캡모자','accessory','cap.svg',30,'hat')
on conflict(id) do nothing;
commit;
