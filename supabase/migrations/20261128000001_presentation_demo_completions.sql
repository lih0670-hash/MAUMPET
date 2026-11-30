begin;

create table if not exists public."demo maybe?" (
  completion_id uuid primary key,
  created_at timestamptz not null default now()
);

alter table public."demo maybe?" enable row level security;

create or replace function public.record_demo_completion(p_completion_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public."demo maybe?" (completion_id)
  values (p_completion_id)
  on conflict (completion_id) do nothing;
$$;

revoke execute on function public.record_demo_completion(uuid)
  from public, anon, authenticated;
grant execute on function public.record_demo_completion(uuid)
  to service_role;

commit;
