-- Keep quota and duplicate protection shared across Vercel instances. No prompt or response text.
create table if not exists public.os_career_fit_usage (
  owner_key text not null,
  input_hash text not null,
  requested_at timestamptz not null default now()
);
alter table public.os_career_fit_usage enable row level security;
revoke all on public.os_career_fit_usage from public, anon, authenticated;
grant select, insert on public.os_career_fit_usage to service_role;
create index if not exists career_fit_requests on public.os_career_fit_usage(owner_key, requested_at);

create or replace function public.reserve_career_fit(p_owner text, p_hash text, p_limit int)
returns int language plpgsql security invoker set search_path = '' as $$
declare
  used int;
begin
  perform pg_advisory_xact_lock(hashtext(p_owner));
  select count(*) into used from public.os_career_fit_usage
    where owner_key=p_owner and requested_at >= date_trunc('day',now(),'UTC');
  if used >= p_limit then return -1; end if;
  if exists(select 1 from public.os_career_fit_usage where owner_key=p_owner
      and input_hash=p_hash and requested_at >= now() - interval '90 seconds') then return -2; end if;
  insert into public.os_career_fit_usage(owner_key,input_hash) values(p_owner,p_hash);
  return used+1;
end;
$$;
revoke all on function public.reserve_career_fit(text,text,int) from public, anon, authenticated;
grant execute on function public.reserve_career_fit(text,text,int) to service_role;
