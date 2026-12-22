create table public.whatsapp_supplier_owner_alerts (
 id uuid primary key default gen_random_uuid(), order_id uuid not null,
 attempt_key text not null, kind text not null check(kind in ('expired','failed','uncertain','blocked_review','blocked_recipient','blocked_service','blocked_unknown')),
 notification_id uuid not null unique references public.user_notifications(id),
 owner_id uuid not null references public.profiles(id),
 push_token uuid not null default gen_random_uuid(),
 push_state text not null default 'pending' check(push_state in ('pending','claimed','accepted','partial','failed','no_subscription')),
 push_claimed_at timestamptz, push_finished_at timestamptz, push_accept_count int, push_target_count int,
 created_at timestamptz not null default now(), next_push_at timestamptz not null default now(), push_requests int not null default 0,
 unique(order_id,attempt_key,kind)
);
alter table public.whatsapp_supplier_owner_alerts enable row level security;
revoke all on public.whatsapp_supplier_owner_alerts from public,anon,authenticated;
grant select,insert,update on public.whatsapp_supplier_owner_alerts to service_role;
create index wa_owner_alert_pending_idx on public.whatsapp_supplier_owner_alerts(next_push_at) where push_state='pending';

create function public.record_whatsapp_supplier_owner_alert(p_order uuid,p_actor uuid,p_key text,p_kind text)
returns boolean language plpgsql set search_path='' as $$
declare o public.purchase_orders%rowtype; owner uuid; nid uuid:=gen_random_uuid(); reason text;
begin
 if length(p_key)>160 or p_key is null then return false; end if;
 select * into o from public.purchase_orders where id=p_order and created_by=p_actor and order_number ~ '^ORD-[0-9]{6}$';
 if not found then return false; end if;
 if p_kind like 'blocked_%' and (o.dispatched_at is not null or exists(select 1 from public.whatsapp_supplier_dispatch_jobs where order_id=p_order)) then return false; end if;
 -- Only actual WhatsApp suppliers, even if a configured recipient becomes unavailable.
 if p_kind like 'blocked_%' and not exists(select 1 from public.suppliers s where s.id::text=o.supplier_id and s.id<>7 and lower(btrim(s.order_channel)) in ('whatsapp','wathsapp','whastapp')) then return false; end if;
 if p_kind in ('failed','expired','uncertain') and not exists(select 1 from public.whatsapp_supplier_dispatch_jobs j where j.order_id=p_order and j.requested_by=p_actor and j.id::text||':'||extract(epoch from j.created_at)::text||':'||extract(epoch from j.expires_at)::text=p_key and (j.state=p_kind or (p_kind='uncertain' and j.state='claimed' and j.claimed_at<now()-interval '2 minutes'))) then return false; end if;
 select p.id into owner from public.profiles p where lower(p.email)='hhector7722@gmail.com' and p.role in ('manager','admin');
 if owner is null then return false; end if;
 reason:=case p_kind
 when 'expired' then 'No enviado: caducó sin recogerse.'
 when 'failed' then 'No enviado: validación o envío bloqueado antes de la entrega.'
 when 'uncertain' then 'Envío sin confirmar: podría haberse enviado. No repetir sin comprobar.'
 when 'blocked_review' then 'No enviado: cambió el contenido del pedido.'
 when 'blocked_recipient' then 'No enviado: pedido o destinatario dejó de ser válido.'
 when 'blocked_service' then 'No enviado: servicio WhatsApp no disponible.'
 when 'blocked_unknown' then 'No se pudo confirmar la solicitud. Comprueba el estado antes de repetir.'
 else null end;
 if reason is null then return false; end if;
 -- Serialize only identical alert keys to make notification and ledger insertion atomic.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_order::text||':'||p_key||':'||p_kind,0));
 if exists(select 1 from public.whatsapp_supplier_owner_alerts where order_id=p_order and attempt_key=p_key and kind=p_kind) then return false; end if;
 insert into public.user_notifications(id,user_id,type,title,body,action_url,entity_type,entity_id,expires_at)
 values(nid,owner,'whatsapp_supplier_alert','Incidencia pedido WhatsApp',o.order_number||' · '||left(coalesce(o.supplier_name,'Proveedor'),100)||'. '||reason,
 '/orders/history?orderId='||o.id::text,'purchase_order',o.id,null);
 insert into public.whatsapp_supplier_owner_alerts(order_id,attempt_key,kind,notification_id,owner_id)
 values(o.id,p_key,p_kind,nid,owner);
 return true;
end $$;
revoke all on function public.record_whatsapp_supplier_owner_alert(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.record_whatsapp_supplier_owner_alert(uuid,uuid,text,text) to service_role;

create function public.notify_whatsapp_supplier_terminal() returns trigger language plpgsql set search_path='' as $$
begin
 if new.state in ('failed','expired','uncertain') and new.state is distinct from old.state then
   -- Same claim timeout and final uncertain key => one incident.
   perform public.record_whatsapp_supplier_owner_alert(new.order_id,new.requested_by,new.id::text||':'||extract(epoch from new.created_at)::text||':'||extract(epoch from new.expires_at)::text,new.state);
 end if;
 return new;
exception when others then
 raise warning 'supplier alert creation failed; sweep will reconcile'; return new;
end $$;
revoke all on function public.notify_whatsapp_supplier_terminal() from public,anon,authenticated;
grant execute on function public.notify_whatsapp_supplier_terminal() to service_role;
create trigger whatsapp_supplier_owner_terminal_alert after update of state on public.whatsapp_supplier_dispatch_jobs for each row execute function public.notify_whatsapp_supplier_terminal();

create table public.whatsapp_supplier_owner_alert_config (singleton boolean primary key default true check(singleton), enabled_at timestamptz not null default now());
insert into public.whatsapp_supplier_owner_alert_config default values;
alter table public.whatsapp_supplier_owner_alert_config enable row level security;
revoke all on public.whatsapp_supplier_owner_alert_config from public,anon,authenticated;
grant select on public.whatsapp_supplier_owner_alert_config to service_role;
create function public.sweep_whatsapp_supplier_owner_alerts() returns void language plpgsql set search_path='' as $$
declare j record; a record;
begin
 update public.whatsapp_supplier_dispatch_jobs set state='expired', finished_at=now() where state='queued' and expires_at<=now();
 -- Do not mutate claimed state; late success remains possible.
 for j in select id,order_id,requested_by,created_at,expires_at from public.whatsapp_supplier_dispatch_jobs where state='claimed' and claimed_at<now()-interval '2 minutes' and created_at >= (select enabled_at from public.whatsapp_supplier_owner_alert_config where singleton) loop
   perform public.record_whatsapp_supplier_owner_alert(j.order_id,j.requested_by,j.id::text||':'||extract(epoch from j.created_at)::text||':'||extract(epoch from j.expires_at)::text,'uncertain');
 end loop;
 for j in select id,order_id,requested_by,created_at,expires_at,state from public.whatsapp_supplier_dispatch_jobs where state in ('failed','expired','uncertain') and finished_at >= (select enabled_at from public.whatsapp_supplier_owner_alert_config where singleton) and not exists(select 1 from public.whatsapp_supplier_owner_alerts existing_alert where existing_alert.order_id=whatsapp_supplier_dispatch_jobs.order_id and existing_alert.attempt_key=whatsapp_supplier_dispatch_jobs.id::text||':'||extract(epoch from whatsapp_supplier_dispatch_jobs.created_at)::text||':'||extract(epoch from whatsapp_supplier_dispatch_jobs.expires_at)::text and existing_alert.kind=whatsapp_supplier_dispatch_jobs.state) loop
   perform public.record_whatsapp_supplier_owner_alert(j.order_id,j.requested_by,j.id::text||':'||extract(epoch from j.created_at)::text||':'||extract(epoch from j.expires_at)::text,j.state);
 end loop;
 -- Each scheduled call is per incident (max 3 transport attempts before claim); idle does no network.
 for a in select id,push_token from public.whatsapp_supplier_owner_alerts where push_state='pending' and next_push_at<=now() and push_requests<3 order by created_at limit 20 for update skip locked loop
   perform net.http_post(url:='https://marbella-app.vercel.app/api/webhooks/whatsapp-supplier-alert',body:=jsonb_build_object('id',a.id,'token',a.push_token),timeout_milliseconds:=10000);
   update public.whatsapp_supplier_owner_alerts set next_push_at=now()+interval '2 minutes',push_requests=push_requests+1 where id=a.id;
 end loop;
end $$;
revoke all on function public.sweep_whatsapp_supplier_owner_alerts() from public,anon,authenticated;
grant execute on function public.sweep_whatsapp_supplier_owner_alerts() to service_role;

create function public.claim_whatsapp_supplier_owner_alert(p_id uuid,p_token uuid) returns jsonb language plpgsql set search_path='' as $$
declare a public.whatsapp_supplier_owner_alerts%rowtype; data jsonb;
begin
 update public.whatsapp_supplier_owner_alerts set push_state='claimed',push_claimed_at=now()
 where id=p_id and push_token=p_token and push_state='pending' returning * into a;
 if not found then return null; end if;
 if not exists(select 1 from public.profiles where id=a.owner_id and lower(email)='hhector7722@gmail.com' and role in ('manager','admin')) then return null; end if;
 select jsonb_build_object('owner',a.owner_id,'title',n.title,'body',n.body,'url',n.action_url) into data from public.user_notifications n where n.id=a.notification_id and n.user_id=a.owner_id;
 return data;
end $$;
revoke all on function public.claim_whatsapp_supplier_owner_alert(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_whatsapp_supplier_owner_alert(uuid,uuid) to service_role;
create function public.finish_whatsapp_supplier_owner_alert(p_id uuid,p_token uuid,p_targets int,p_accepted int) returns boolean language plpgsql set search_path='' as $$
begin
 if p_targets<0 or p_accepted<0 or p_accepted>p_targets then return false; end if;
 update public.whatsapp_supplier_owner_alerts set push_state=case when p_targets=0 then 'no_subscription' when p_accepted=p_targets then 'accepted' when p_accepted>0 then 'partial' else 'failed' end,
 push_finished_at=now(),push_target_count=p_targets,push_accept_count=p_accepted
 where id=p_id and push_token=p_token and push_state='claimed';
 return found;
end $$;
revoke all on function public.finish_whatsapp_supplier_owner_alert(uuid,uuid,int,int) from public,anon,authenticated;
grant execute on function public.finish_whatsapp_supplier_owner_alert(uuid,uuid,int,int) to service_role;
