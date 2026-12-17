-- Only server routes may read/write this durable send-once ledger.
create table public.whatsapp_supplier_dispatch_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.purchase_orders(id),
  requested_by uuid not null,
  supplier_id text not null,
  recipient text not null check (recipient ~ '^\+[1-9][0-9]{7,14}$'),
  snapshot jsonb not null,
  state text not null default 'queued' check (state in ('queued','claimed','sent','failed','uncertain','expired')),
  claim_token uuid,
  provider_message_id text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '3 minutes',
  claimed_at timestamptz,
  finished_at timestamptz,
  check (state <> 'sent' or provider_message_id is not null)
);
create index whatsapp_supplier_dispatch_ready on public.whatsapp_supplier_dispatch_jobs(created_at) where state='queued';
create table public.whatsapp_supplier_agent_nonces (
  nonce uuid primary key,
  seen_at timestamptz not null default now()
);
alter table public.whatsapp_supplier_dispatch_jobs enable row level security;
alter table public.whatsapp_supplier_agent_nonces enable row level security;
revoke all on public.whatsapp_supplier_dispatch_jobs,public.whatsapp_supplier_agent_nonces from public,anon,authenticated;
grant select,insert,update on public.whatsapp_supplier_dispatch_jobs to service_role;
grant select,insert,delete on public.whatsapp_supplier_agent_nonces to service_role;

-- The persisted order, not a browser-provided PDF, number or caption, is the source.
create function public.whatsapp_supplier_dispatch_snapshot(p_order uuid, p_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('supplier_id',s.id::text,'supplier_name',s.name,
        'recipient', case when d.phone ~ '^[0-9]{9}$' then '+34'||d.phone else '+'||d.phone end,
        'order_number',o.order_number,'created_at',o.created_at,'items',l.items)
 from public.purchase_orders o
 join public.suppliers s on s.id::text=o.supplier_id
 cross join lateral (select regexp_replace(coalesce(s.phone,''),'[^0-9]','','g') phone) d
 cross join lateral (
   select count(*) line_count,
          count(*) filter (where c.id is not null and length(c.name) between 1 and 150
              and (c.supplier=s.name or c.supplier_2=s.name)
              and p.quantity between 0.000001 and 100000
              and p.unit ~ '^[[:alnum:] .,/()%-]{1,28}$') valid_count,
          jsonb_agg(jsonb_build_object('name',c.name,'quantity',p.quantity,'unit',p.unit)
             order by c.name,p.id) items
   from public.purchase_order_items p left join public.ingredients c on c.id=p.ingredient_id
   where p.purchase_order_id=o.id
 ) l
 where o.id=p_order and o.created_by=p_user and o.dispatched_at is null
   and o.created_at >= now()-interval '24 hours'
   and o.status='SENT' and o.order_number ~ '^ORD-[0-9]{6}$'
   and s.id <> 7 and lower(btrim(s.order_channel)) in ('whatsapp','wathsapp','whastapp')
   and s.phone ~ '^[+0-9 ()-]+$' and (d.phone ~ '^[0-9]{9}$' or d.phone ~ '^34[0-9]{9}$')
   and l.line_count between 1 and 80 and l.line_count=l.valid_count and l.line_count=o.total_items;
$$;

create function public.enqueue_whatsapp_supplier_dispatch(
  p_order uuid,p_user uuid,p_supplier text,p_recipient text,p_review text
) returns text language plpgsql security invoker set search_path='' as $$
declare s jsonb; prior text;
begin
  perform 1 from public.purchase_orders where id=p_order and created_by=p_user for update;
  if not found then return 'unavailable'; end if;
  select state into prior from public.whatsapp_supplier_dispatch_jobs where order_id=p_order and requested_by=p_user;
  if found then return prior; end if;
  s := public.whatsapp_supplier_dispatch_snapshot(p_order,p_user);
  if s is null or s->>'supplier_id' is distinct from p_supplier or s->>'recipient' is distinct from p_recipient
    or encode(sha256(convert_to(s::text,'UTF8')),'hex') is distinct from p_review then return 'changed'; end if;
  insert into public.whatsapp_supplier_dispatch_jobs(order_id,requested_by,supplier_id,recipient,snapshot)
    values (p_order,p_user,p_supplier,p_recipient,s);
  return 'queued';
end; $$;

create function public.claim_whatsapp_supplier_dispatch() returns jsonb
language plpgsql security invoker set search_path='' as $$
declare j public.whatsapp_supplier_dispatch_jobs%rowtype;
begin
  update public.whatsapp_supplier_dispatch_jobs set state='expired',finished_at=now()
    where state='queued' and expires_at<=now();
  for i in 1..16 loop
    select * into j from public.whatsapp_supplier_dispatch_jobs
      where state='queued' and expires_at>now() order by created_at for update skip locked limit 1;
    if not found then return null; end if;
    if public.whatsapp_supplier_dispatch_snapshot(j.order_id,j.requested_by) is distinct from j.snapshot then
      update public.whatsapp_supplier_dispatch_jobs set state='failed',finished_at=now() where id=j.id;
      continue;
    end if;
    update public.whatsapp_supplier_dispatch_jobs set state='claimed',claim_token=gen_random_uuid(),claimed_at=now()
      where id=j.id returning claim_token into j.claim_token;
    return j.snapshot || jsonb_build_object('id',j.id,'claim_token',j.claim_token);
  end loop;
  return null;
end; $$;

create function public.finish_whatsapp_supplier_dispatch(
  p_id uuid,p_token uuid,p_state text,p_receipt text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare j public.whatsapp_supplier_dispatch_jobs%rowtype;
begin
  if p_state is null or p_state not in ('sent','failed','uncertain') or
    (p_state='sent' and (p_receipt is null or p_receipt !~ '^[A-Za-z0-9_-]{8,100}$')) or
    (p_state<>'sent' and p_receipt is not null) then return false; end if;
  select * into j from public.whatsapp_supplier_dispatch_jobs where id=p_id and claim_token=p_token;
  if not found then return false; end if;
  -- Same ordering as enqueue: lock the order before the job.
  perform 1 from public.purchase_orders where id=j.order_id for update;
  select * into j from public.whatsapp_supplier_dispatch_jobs where id=p_id and claim_token=p_token for update;
  if not found then return false; end if;
  if j.state=p_state then return j.provider_message_id is not distinct from p_receipt; end if;
  if j.state<>'claimed' then return false; end if;
  update public.whatsapp_supplier_dispatch_jobs
    set state=p_state,provider_message_id=p_receipt,finished_at=now() where id=p_id;
  if p_state='sent' then
    update public.purchase_orders set dispatched_at=coalesce(dispatched_at,now()) where id=j.order_id;
  end if;
  return true;
end; $$;

create function public.review_whatsapp_supplier_dispatch(p_order uuid,p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when s is null then null else s||jsonb_build_object('review',encode(sha256(convert_to(s::text,'UTF8')),'hex')) end
 from (select public.whatsapp_supplier_dispatch_snapshot(p_order,p_user) s) q;
$$;

revoke all on function public.whatsapp_supplier_dispatch_snapshot(uuid,uuid),
 public.review_whatsapp_supplier_dispatch(uuid,uuid),
 public.enqueue_whatsapp_supplier_dispatch(uuid,uuid,text,text,text),
 public.claim_whatsapp_supplier_dispatch(),
 public.finish_whatsapp_supplier_dispatch(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.whatsapp_supplier_dispatch_snapshot(uuid,uuid),
 public.review_whatsapp_supplier_dispatch(uuid,uuid),
 public.enqueue_whatsapp_supplier_dispatch(uuid,uuid,text,text,text),
 public.claim_whatsapp_supplier_dispatch(),
 public.finish_whatsapp_supplier_dispatch(uuid,uuid,text,text) to service_role;
