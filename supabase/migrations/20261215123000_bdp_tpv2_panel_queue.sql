-- TPV2 is intentionally absent from the TPV1 job and agent tables.
create table public.bdp_tpv2_panel_state (
  id boolean primary key default true check(id),
  checked_at timestamptz not null default clock_timestamp(),
  ready boolean not null default false
);
create table public.bdp_tpv2_panel_jobs (
  id uuid primary key default gen_random_uuid(),
  kiosk_account_id uuid not null references public.bdp_kiosk_accounts(id),
  request_key uuid not null,
  client_code integer not null check(client_code between 1 and 499),
  client_name text not null check(length(client_name) between 1 and 180),
  table_number integer generated always as (500 + client_code) stored,
  pager integer check(pager between 1 and 40),
  created_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  finished_at timestamptz,
  status text not null default 'queued' check(status in ('queued','executing','confirmed','rejected','uncertain','expired')),
  unique(kiosk_account_id,request_key)
);
-- One live desktop transaction maximum. Uncertain needs explicit local review.
create unique index bdp_tpv2_panel_one_live_job on public.bdp_tpv2_panel_jobs ((true))
  where status in ('queued','executing','uncertain');
alter table public.bdp_tpv2_panel_jobs enable row level security;
alter table public.bdp_tpv2_panel_state enable row level security;
revoke all on public.bdp_tpv2_panel_jobs, public.bdp_tpv2_panel_state from public, anon, authenticated;
grant select,insert,update on public.bdp_tpv2_panel_jobs, public.bdp_tpv2_panel_state to service_role;

create function public.bdp_tpv2_panel_poll(p_ready boolean)
returns setof public.bdp_tpv2_panel_jobs
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.bdp_tpv2_panel_state(id,ready,checked_at) values(true,p_ready,clock_timestamp())
    on conflict(id) do update set ready=excluded.ready, checked_at=excluded.checked_at;
  update public.bdp_tpv2_panel_jobs set status='expired', finished_at=clock_timestamp()
    where status='queued' and created_at<clock_timestamp()-interval '25 seconds';
  update public.bdp_tpv2_panel_jobs set status='uncertain',finished_at=clock_timestamp()
    where status='executing' and claimed_at<clock_timestamp()-interval '90 seconds';
  if not p_ready then return; end if;
  return query update public.bdp_tpv2_panel_jobs set status='executing',claimed_at=clock_timestamp()
    where id=(select j.id from public.bdp_tpv2_panel_jobs j where j.status='queued'
      and j.created_at>=clock_timestamp()-interval '25 seconds'
      order by j.created_at limit 1 for update skip locked)
    returning *;
end;
$$;
revoke all on function public.bdp_tpv2_panel_poll(boolean) from public, anon, authenticated;
grant execute on function public.bdp_tpv2_panel_poll(boolean) to service_role;
