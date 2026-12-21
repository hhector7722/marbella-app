-- Deploy the queue-aware API before applying this migration.
-- Multiple distinct tables may wait; only one operation can write to TPV1.
set local lock_timeout = '2s';

alter table public.bdp_handy_agent_state
 add column multi_order_queue boolean not null default true;

create unique index bdp_handy_one_active_per_table
 on public.bdp_handy_jobs (table_number)
 where status in ('queued','executing','uncertain');
create unique index bdp_handy_one_executor
 on public.bdp_handy_jobs ((true))
 where status in ('executing','uncertain');
create index bdp_handy_pending_fifo
 on public.bdp_handy_jobs (created_at,id)
 where status='queued';
drop index public.bdp_handy_single_active;

create function public.bdp_handy_guard_queue_insert() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new.status <> 'queued' then return new; end if;
 perform pg_advisory_xact_lock(182771261);
 -- Expire only never-claimed orders. Do not retry or discard uncertain writes.
 update public.bdp_handy_jobs set status='expired', finished_at=now()
 where status='queued' and created_at < now()-interval '60 seconds';
 if exists(select 1 from public.bdp_handy_jobs where status='uncertain') then
   raise unique_violation using message='BDP pending reconciliation',constraint='bdp_handy_pending_reconciliation';
 end if;
 -- Preserve exclusive admission of existing management/inspection operations.
 if (new.items->0->>'operation' is not null or
     not coalesce((select multi_order_queue from public.bdp_handy_agent_state where id=true),false))
    and exists(select 1 from public.bdp_handy_jobs where status in ('queued','executing')) then
   raise unique_violation using message='BDP executor busy',constraint='bdp_handy_legacy_admission';
 end if;
 return new;
end $$;

revoke all on function public.bdp_handy_guard_queue_insert() from public,anon,authenticated;
create trigger bdp_handy_guard_queue_insert before insert on public.bdp_handy_jobs
 for each row execute function public.bdp_handy_guard_queue_insert();

create or replace function public.bdp_handy_claim() returns setof public.bdp_handy_jobs
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 perform pg_advisory_xact_lock(182771261);
 update public.bdp_handy_jobs set status='expired', finished_at=now()
 where status='queued' and created_at < now()-interval '60 seconds';
 if exists(select 1 from public.bdp_handy_jobs where status in ('executing','uncertain')) then return; end if;
 return query update public.bdp_handy_jobs j set status='executing',claimed_at=now()
 where j.id=(select id from public.bdp_handy_jobs where status='queued' order by created_at,id limit 1 for update skip locked)
 and j.status='queued' returning j.*;
end $$;

comment on table public.bdp_handy_jobs is
 'Private multi-device order queue: one pending job per table, one TPV1 operation in flight, no retry after an uncertain result.';
