-- 화면 미리보기와 같은 배치 규격. 실제 DB 연결 단계에서 DB 담당자가 검토 후 적용한다.
begin;
alter table public.inventory add column placed boolean not null default false;
-- 보유품·보상 연결·경험치를 보존하면서, 아이템의 이름과 3D 표현을 가구로 확장한다.
update public.items set name = case id
  when 'diary' then '일기 책상' when 'cushion' then '포근한 소파'
  when 'trophy' then '트로피 선반' when 'phone' then '작은 티테이블'
  when 'season_star' then '별빛 창문' else name end
where id in ('diary','cushion','trophy','phone','season_star');

create function public.set_room_item(p_item text, p_placed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  if p_placed is null then raise exception '배치 여부가 필요합니다'; end if;
  update public.inventory set placed = p_placed
    where client_id = auth.uid() and item_id = p_item;
  if not found then raise exception '먼저 미션으로 이 아이템을 얻어 주세요'; end if;
end $$;
revoke all on function public.set_room_item(text,boolean) from public, anon;
grant execute on function public.set_room_item(text,boolean) to authenticated;
-- 기존 inventory RLS를 유지한다. 클라이언트는 RPC로만 본인 보유품의 배치를 바꾼다.
commit;
