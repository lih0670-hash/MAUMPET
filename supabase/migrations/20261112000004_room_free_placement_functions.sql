-- 자유 배치 좌표. 보상 및 소유권은 기존 미션 함수를 그대로 사용한다.
begin;
alter table public.inventory add column placement jsonb;

create function public.set_room_placement(p_item text, p_placement jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_slot text; v_surface text;
  v_x numeric; v_y numeric; v_z numeric; v_r numeric;
  v_w numeric; v_d numeric; v_swap numeric; v_min numeric; v_max numeric;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  select i.slot into v_slot from public.inventory inv join public.items i on i.id = inv.item_id
    where inv.client_id = auth.uid() and inv.item_id = p_item for update of inv;
  if not found then raise exception '먼저 미션으로 이 아이템을 얻어 주세요'; end if;
  if p_placement is null or jsonb_typeof(p_placement) <> 'object'
    or not (p_placement ?& array['surface','x','y','z','rotation']) then
    raise exception '올바른 배치 좌표가 필요합니다';
  end if;
  if jsonb_typeof(p_placement->'surface') <> 'string'
    or jsonb_typeof(p_placement->'x') <> 'number' or jsonb_typeof(p_placement->'y') <> 'number'
    or jsonb_typeof(p_placement->'z') <> 'number' or jsonb_typeof(p_placement->'rotation') <> 'number' then
    raise exception '올바른 배치 좌표가 필요합니다';
  end if;
  v_surface := p_placement->>'surface'; v_x := (p_placement->>'x')::numeric;
  v_y := (p_placement->>'y')::numeric; v_z := (p_placement->>'z')::numeric;
  v_r := (p_placement->>'rotation')::numeric;
  if v_slot in ('wall','shelf','window') then
    v_w := case v_slot when 'window' then .75 when 'shelf' then .48 else .34 end;
    v_min := case v_slot when 'window' then -.85 when 'shelf' then .65 else .5 end;
    v_max := case v_slot when 'window' then .25 when 'shelf' then 2.25 else 2.55 end;
    if v_y < v_min or v_y > v_max then raise exception '벽 안에 배치해 주세요'; end if;
    if v_surface = 'left' then
      if v_r <> 90 or v_x <> (case when v_slot = 'shelf' then -2.86 else -2.935 end)
        or v_z < -2.3 + v_w or v_z > 2.45 - v_w then raise exception '벽 안에 배치해 주세요'; end if;
    elsif v_surface = 'back' then
      if v_r <> 0 or v_z <> (case when v_slot = 'shelf' then -2.42 else -2.5 end)
        or v_x < -2.85 + v_w or v_x > 2.9 - v_w then raise exception '벽 안에 배치해 주세요'; end if;
    else raise exception '벽 안에 배치해 주세요'; end if;
  else
    v_w := case v_slot when 'sofa' then .85 when 'table' then .5 when 'floor' then .3 else .64 end;
    v_d := case v_slot when 'sofa' then .49 when 'table' then .38 when 'floor' then .32 else .48 end;
    if v_r not in (0,90,180,270) then raise exception '방향은 90도 단위입니다'; end if;
    if v_r in (90,270) then v_swap := v_w; v_w := v_d; v_d := v_swap; end if;
    if v_surface <> 'floor' or v_y <> (case when v_slot = 'floor' then .11 else 0 end)
      or v_x < -2.9 + v_w or v_x > 2.9 - v_w or v_z < -2.4 + v_d or v_z > 2.45 - v_d then
      raise exception '방 안에 배치해 주세요';
    end if;
  end if;
  update public.inventory set placed = true,
    placement = jsonb_build_object('surface',v_surface,'x',v_x,'y',v_y,'z',v_z,'rotation',v_r)
    where client_id = auth.uid() and item_id = p_item;
end $$;
revoke all on function public.set_room_placement(text,jsonb) from public, anon;
grant execute on function public.set_room_placement(text,jsonb) to authenticated;
-- inventory RLS 및 기존 set_room_item을 유지한다. 보관 시에도 마지막 좌표를 기억한다.
commit;
