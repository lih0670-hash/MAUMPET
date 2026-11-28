-- 기본 데이터: 기관, 아이템, 미션
-- 미션 문구는 토닥토닥 상담사 검수 후 수정한다.

insert into public.organizations (id, name) values
  ('00000000-0000-0000-0000-000000000001', '토닥토닥 (테스트)')
on conflict do nothing;

insert into public.items (id,name,slot,image,price,wear_slot) values
  ('diary','일기 책상','desk','diary.svg',30,null),
  ('sneakers','사각 선글라스','accessory','sunglasses.svg',30,'eyes'),
  ('cushion','포근한 소파','sofa','cushion.svg',30,null),
  ('frame','초록 조끼','accessory','vest.svg',30,'body'),
  ('trophy','분홍 운동화','accessory','shoes.svg',30,'lower'),
  ('phone','동그란 선글라스','accessory','round-glasses.svg',30,'eyes'),
  ('season_star','새싹 모자','accessory','hat.svg',30,'hat'),
  ('shirt_stripe','줄무늬 티셔츠','accessory','shirt-stripe.svg',30,'body'),
  ('hoodie','분홍 후드티','accessory','hoodie.svg',30,'body'),
  ('boots','하늘색 부츠','accessory','boots.svg',30,'lower'),
  ('loafers','크림 로퍼','accessory','loafers.svg',30,'lower'),
  ('cap','하늘색 캡모자','accessory','cap.svg',30,'hat'),
  ('bed','포근한 침대','bed','bed.svg',30,null)
on conflict (id) do update set name=excluded.name,slot=excluded.slot,image=excluded.image,price=excluded.price,wear_slot=excluded.wear_slot;

insert into public.missions (id, kind, title, description, xp, item_id, sort, coins) values
  ('journal',   'basic',    '감정 기록하기',   '오늘 느낀 감정을 한 문장으로 적어요',          10, 'diary',       1, 5),
  ('walk',      'basic',    '10분 산책',       '밖에서 10분 걸어요',                          10, 'sneakers',    2, 5),
  ('breath',    'basic',    '1분 30초 호흡',   '천천히 들이쉬고 내쉬기를 1분 30초 해요',       10, 'cushion',     3, 5),
  ('gratitude', 'weekly',   '감사 3가지',      '이번 주 고마웠던 일 3가지를 떠올려요',          20, 'frame',       4, 10),
  ('praise',    'weekly',   '나 칭찬하기',     '이번 주 잘한 일 하나를 스스로 칭찬해요',        20, 'trophy',      5, 10),
  ('reach_out', 'weekly',   '안부 글 남기기',   '생각나는 사람에게 전하고 싶은 말을 적어요',    20, 'phone',       6, 10),
  ('assigned',  'assigned', '상담사 미션',     '상담에서 정한 과제를 일상에서 해봐요',          20, 'season_star', 7, 10)
on conflict (id) do update set kind = excluded.kind, title = excluded.title, description = excluded.description,
  xp = excluded.xp, item_id = excluded.item_id, sort = excluded.sort, coins = excluded.coins;
