begin;
alter table public.pets drop constraint pets_stage_check;
alter table public.pets add constraint pets_stage_check check(stage between 1 and 10);
create or replace function public.stage_for(p_xp int)
returns smallint language sql immutable as $$
  select case when p_xp >= 1800 then 10 when p_xp >= 1500 then 9
    when p_xp >= 1250 then 8 when p_xp >= 1000 then 7 when p_xp >= 800 then 6
    when p_xp >= 600 then 5 when p_xp >= 450 then 4 when p_xp >= 300 then 3
    when p_xp >= 100 then 2 else 1 end::smallint;
$$;
-- 이미 모은 경험치로 단계를 다시 계산한다. XP·코인·착용·기록은 보존한다.
update public.pets set stage=public.stage_for(xp);
commit;
