alter table public.bdp_tpv2_panel_state add column enabled boolean not null default false;
create or replace function public.bdp_tpv2_panel_poll(p_ready boolean)
returns setof public.bdp_tpv2_panel_jobs
language plpgsql security invoker set search_path = '' as $$
declare active boolean;
begin
  insert into public.bdp_tpv2_panel_state(id,ready,checked_at) values(true,false,clock_timestamp())
    on conflict(id) do update set ready=(public.bdp_tpv2_panel_state.enabled and p_ready), checked_at=excluded.checked_at
    returning enabled into active;
  update public.bdp_tpv2_panel_jobs set status='expired', finished_at=clock_timestamp()
    where status='queued' and (not active or created_at<clock_timestamp()-interval '25 seconds');
  update public.bdp_tpv2_panel_jobs set status='uncertain',finished_at=clock_timestamp()
    where status='executing' and claimed_at<clock_timestamp()-interval '90 seconds';
  if not p_ready or not active then return; end if;
  return query update public.bdp_tpv2_panel_jobs set status='executing',claimed_at=clock_timestamp()
    where id=(select j.id from public.bdp_tpv2_panel_jobs j where j.status='queued'
      and j.created_at>=clock_timestamp()-interval '25 seconds'
      order by j.created_at limit 1 for update skip locked)
    returning *;
end;
$$;
