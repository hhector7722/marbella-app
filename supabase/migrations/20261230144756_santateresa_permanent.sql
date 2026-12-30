-- Durable direct-provider workflow. Disabled at application layer until verified.
create table public.santateresa_permanent_flow (
 order_id uuid primary key references public.purchase_orders(id),
 requested_by uuid not null,
 snapshot jsonb not null,
 state text not null check (state in ('review_requested','preview_claimed','ready','blocked','queued','claimed','confirmed','uncertain','expired')),
 claim_token uuid,
 manifest jsonb,
 approved_fingerprint text check (approved_fingerprint ~ '^[a-f0-9]{64}$'),
 provider_number text unique check (provider_number ~ '^[1-9][0-9]{0,15}$'),
 expires_at timestamptz not null,
 updated_at timestamptz not null default now()
);
create table public.santateresa_agent_heartbeat (
 singleton boolean primary key default true check(singleton),
 checked_at timestamptz not null
);
create table public.santateresa_permanent_nonces(
 nonce uuid primary key, seen_at timestamptz not null default now()
);
alter table public.santateresa_permanent_flow enable row level security;
alter table public.santateresa_agent_heartbeat enable row level security;
alter table public.santateresa_permanent_nonces enable row level security;
revoke all on public.santateresa_permanent_flow,public.santateresa_agent_heartbeat,public.santateresa_permanent_nonces from public,anon,authenticated;
grant select,insert,update on public.santateresa_permanent_flow,public.santateresa_agent_heartbeat to service_role;
grant select,insert,delete on public.santateresa_permanent_nonces to service_role;

create function public.st_permanent_snapshot(p_order uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',o.id,'supplier_id',o.supplier_id,'alreadyDispatched',false,
 'note',coalesce(o.notes,''),'items',coalesce((
 select jsonb_agg(jsonb_build_object('ingredient_id',i.ingredient_id,'ingredient_name',i.ingredient_name,
 'quantity',i.quantity,'unit',i.unit,'note',coalesce(i.notes,'')) order by i.ingredient_id,i.id)
 from public.purchase_order_items i where i.purchase_order_id=o.id),'[]'::jsonb))
 from public.purchase_orders o
 where o.id=p_order and o.supplier_id::text='7' and o.dispatched_at is null
 and not exists(select 1 from public.santateresa_dispatch_jobs j where j.order_id=o.id)
 and not exists(select 1 from public.whatsapp_supplier_dispatch_jobs j where j.order_id=o.id);
$$;
create function public.st_permanent_request(p_order uuid,p_owner uuid) returns text
language plpgsql security invoker set search_path='' as $$
declare s jsonb; f public.santateresa_permanent_flow%rowtype;
begin
 perform 1 from public.purchase_orders where id=p_order for update;
 s:=public.st_permanent_snapshot(p_order);
 if s is null or jsonb_array_length(s->'items') not between 1 and 200 then return 'ineligible'; end if;
 select * into f from public.santateresa_permanent_flow where order_id=p_order for update;
 if found then
  if f.requested_by<>p_owner then return 'ineligible'; end if;
  if f.state in ('claimed','confirmed','uncertain') or (f.state='queued' and f.expires_at>now()) then return f.state; end if;
  if f.snapshot=s and f.state in ('review_requested','preview_claimed','ready') and f.expires_at>now() then return f.state; end if;
  if f.state='preview_claimed' and f.expires_at>now() then return f.state; end if;
  update public.santateresa_permanent_flow set snapshot=s,state='review_requested',claim_token=null,manifest=null,
   approved_fingerprint=null,provider_number=null,expires_at=now()+interval '3 minutes',updated_at=now()
   where order_id=p_order;
 else
  insert into public.santateresa_permanent_flow(order_id,requested_by,snapshot,state,expires_at)
  values(p_order,p_owner,s,'review_requested',now()+interval '3 minutes');
 end if;
 return 'review_requested';
end; $$;
create function public.st_permanent_enqueue(p_order uuid,p_owner uuid,p_fingerprint text) returns text
language plpgsql security invoker set search_path='' as $$
declare f public.santateresa_permanent_flow%rowtype;
begin
 perform 1 from public.purchase_orders where id=p_order for update;
 select * into f from public.santateresa_permanent_flow where order_id=p_order and requested_by=p_owner for update;
 if not found then return 'ineligible'; end if;
 if f.state in ('queued','claimed','confirmed','uncertain') then return f.state; end if;
 if f.state<>'ready' or f.expires_at<=now() or f.manifest->>'fingerprint' is distinct from p_fingerprint
  or f.snapshot is distinct from public.st_permanent_snapshot(p_order) then return 'stale'; end if;
 update public.santateresa_permanent_flow set state='queued',claim_token=null,approved_fingerprint=p_fingerprint,
 expires_at=now()+interval '2 minutes',updated_at=now() where order_id=p_order;
 return 'queued';
end; $$;
create function public.st_permanent_poll() returns jsonb
language plpgsql security invoker set search_path='' as $$
declare f public.santateresa_permanent_flow%rowtype; tok uuid; kind text;
begin
 insert into public.santateresa_agent_heartbeat(singleton,checked_at) values(true,now()) on conflict(singleton) do update set checked_at=excluded.checked_at;
 update public.santateresa_permanent_flow set state='expired',updated_at=now() where state in ('review_requested','preview_claimed','ready','queued') and expires_at<=now();
 select * into f from public.santateresa_permanent_flow where state in ('queued','review_requested') and expires_at>now()
 order by case when state='queued' then 0 else 1 end,updated_at for update skip locked limit 1;
 if not found then return null; end if;
 if f.snapshot is distinct from public.st_permanent_snapshot(f.order_id) then
  update public.santateresa_permanent_flow set state='blocked',updated_at=now() where order_id=f.order_id;
  return null;
 end if;
 tok:=gen_random_uuid();kind:=case when f.state='queued' then 'dispatch' else 'preview' end;
 update public.santateresa_permanent_flow set claim_token=tok,state=case when kind='dispatch' then 'claimed' else 'preview_claimed' end,
 expires_at=case when kind='preview' then now()+interval '4 minutes' else expires_at end,updated_at=now()
 where order_id=f.order_id;
 return jsonb_build_object('order_id',f.order_id,'claim_token',tok,'kind',kind,'snapshot',f.snapshot,'approved_fingerprint',f.approved_fingerprint);
end; $$;
create function public.st_permanent_preview_result(p_order uuid,p_claim uuid,p_manifest jsonb) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 update public.santateresa_permanent_flow set state=case when p_manifest is null then 'blocked' else 'ready' end,
 manifest=p_manifest,expires_at=now()+interval '10 minutes',updated_at=now()
 where order_id=p_order and claim_token=p_claim and state='preview_claimed' and expires_at>now();
 if not found then return false; end if;
 insert into public.santateresa_agent_heartbeat(singleton,checked_at) values(true,now()) on conflict(singleton) do update set checked_at=excluded.checked_at;
 return true;
end; $$;
create function public.st_permanent_finish(p_order uuid,p_claim uuid,p_number text) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.purchase_orders where id=p_order for update;
 update public.santateresa_permanent_flow set state=case when p_number is null then 'uncertain' else 'confirmed' end,
 provider_number=p_number,updated_at=now() where order_id=p_order and claim_token=p_claim and state='claimed';
 if not found then return false; end if;
 if p_number is not null then
 update public.purchase_orders set dispatched_at=now() where id=p_order and supplier_id::text='7' and dispatched_at is null;
 if not found then raise exception 'order no longer eligible'; end if;
 end if;
 return true;
end; $$;
revoke all on function public.st_permanent_snapshot(uuid),public.st_permanent_request(uuid,uuid),public.st_permanent_enqueue(uuid,uuid,text),public.st_permanent_poll(),public.st_permanent_preview_result(uuid,uuid,jsonb),public.st_permanent_finish(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.st_permanent_snapshot(uuid),public.st_permanent_request(uuid,uuid),public.st_permanent_enqueue(uuid,uuid,text),public.st_permanent_poll(),public.st_permanent_preview_result(uuid,uuid,jsonb),public.st_permanent_finish(uuid,uuid,text) to service_role;
