-- Explicit API privileges for new Supabase projects without automatic table grants.
-- These grants do not change any row policy; writes to rewards remain RPC-only.
begin;
grant usage on schema public to anon, authenticated, service_role;
grant select on public.organizations, public.profiles, public.invites, public.assignments,
  public.seasons, public.check_ins, public.items, public.missions, public.mission_logs,
  public.pets, public.inventory, public.xp_ledger, public.reports, public.consents,
  public.coin_wallets to authenticated;
grant update (assigned_mission, counselor_note) on public.seasons to authenticated;
grant select on public.profiles, public.assignments, public.seasons, public.check_ins,
  public.missions, public.mission_logs to service_role;
grant select, insert, update on public.reports to service_role;
commit;
