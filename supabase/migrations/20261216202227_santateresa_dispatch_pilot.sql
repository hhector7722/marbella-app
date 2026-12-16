-- Isolated one-shot Santa Teresa pilot. No automatic retry of any claimed order.
create table public.santateresa_dispatch_jobs (
  order_id uuid primary key references public.purchase_orders(id),
  requested_by uuid not null,
  approved_fingerprint text not null check (approved_fingerprint ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default (now()+interval '2 minutes'),
  status text not null default 'queued' check (status in ('queued','claimed','confirmed','uncertain')),
  claim_token uuid,
  provider_number text unique check (provider_number ~ '^[1-9][0-9]{0,15}$'),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((status='queued' and claim_token is null and finished_at is null and provider_number is null)
      or (status='claimed' and claim_token is not null and finished_at is null and provider_number is null)
      or (status='confirmed' and claim_token is not null and finished_at is not null and provider_number is not null)
      or (status='uncertain' and claim_token is not null and finished_at is not null and provider_number is null))
);
alter table public.santateresa_dispatch_jobs enable row level security;
revoke all on public.santateresa_dispatch_jobs from public, anon, authenticated;
grant select,insert,update on public.santateresa_dispatch_jobs to service_role;

create function public.santateresa_claim_dispatch(p_order uuid)
returns table(order_id uuid,claim_token uuid,approved_fingerprint text)
language sql security invoker set search_path=''
as $$
  update public.santateresa_dispatch_jobs j
  set status='claimed', claim_token=gen_random_uuid()
  where j.order_id=p_order and j.status='queued' and j.expires_at>now()
    and exists (select 1 from public.purchase_orders o where o.id=j.order_id
      and o.supplier_id::text='7' and o.dispatched_at is null)
  returning j.order_id,j.claim_token,j.approved_fingerprint;
$$;
revoke all on function public.santateresa_claim_dispatch(uuid) from public,anon,authenticated;
grant execute on function public.santateresa_claim_dispatch(uuid) to service_role;

create function public.santateresa_finish_dispatch(p_order uuid,p_claim uuid,p_number text)
returns boolean language plpgsql security invoker set search_path=''
as $$
begin
  update public.santateresa_dispatch_jobs
  set status=case when p_number is null then 'uncertain' else 'confirmed' end,
      provider_number=p_number,finished_at=now()
  where order_id=p_order and claim_token=p_claim and status='claimed';
  if not found then return false; end if;
  if p_number is not null then
    update public.purchase_orders set dispatched_at=now()
    where id=p_order and supplier_id::text='7' and dispatched_at is null;
    if not found then raise exception 'order no longer eligible'; end if;
  end if;
  return true;
end;
$$;
revoke all on function public.santateresa_finish_dispatch(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.santateresa_finish_dispatch(uuid,uuid,text) to service_role;

create table public.santateresa_dispatch_permits (
  order_id uuid primary key references public.purchase_orders(id),
  valid_until timestamptz not null
);
alter table public.santateresa_dispatch_permits enable row level security;
revoke all on public.santateresa_dispatch_permits from public,anon,authenticated;
grant select,insert,update on public.santateresa_dispatch_permits to service_role;
