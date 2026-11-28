-- 관리자 SQL Editor에서만 실행. 실제 내담자가 아닌 발표 전용 계정에만 사용한다.
-- 준비: migrations/*.sql (파일명 순) → seed.sql → 앱에서 데모 계정 가입·온보딩.
-- 관리자가 해당 auth.users.raw_app_meta_data에 {"maumpet_demo": true}를 추가한다.
-- 자세한 표시 방법과 영향 범위: README.md의 "발표용 데모 데이터".
-- 아래 UUID 한 곳을 전용 데모 내담자의 Authentication > Users > User UID로 바꾼다.
-- 이 계정의 모든 시즌/리포트/체크/미션/인벤토리/XP를 가짜 데이터로 대체한다.
-- 계정·닉네임·펫 이름·동의 이력·상담사 연결은 유지한다. 공유 리포트는 만들지 않는다.
-- 기준일은 한국 시간 오늘. 발표 전날/당일 다시 실행해도 중복이 쌓이지 않는다.
-- 오늘 기록은 비워 두며 다음 상담일은 내일로 설정한다(리포트 시연 가능).
-- 실패 시 전체 롤백. 성공 결과: check_ins=18, mission_logs=36, inventory=7, xp=560, stage=3.
begin;
select public._seed_demo_client(
  p_client := '00000000-0000-0000-0000-000000000000'::uuid,
  p_as_of := public.today_kst()
) as demo_result;
commit;
