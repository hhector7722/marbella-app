create table public.whatsapp_order_self_tests (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 png_base64 text check (png_base64 is null or length(png_base64) between 40 and 1133336),
 state text not null default 'queued' check (state in ('queued','claimed','sent','failed')),
 claim_token uuid,
 expires_at timestamptz not null default now()+interval '3 minutes',
 created_at timestamptz not null default now()
);
create unique index whatsapp_order_self_test_one_active on public.whatsapp_order_self_tests(owner_id)
 where state in ('queued','claimed');
alter table public.whatsapp_order_self_tests enable row level security;
revoke all on public.whatsapp_order_self_tests from public,anon,authenticated;
grant select,insert,update,delete on public.whatsapp_order_self_tests to service_role;
create function public.claim_whatsapp_order_self_test(p_owner uuid)
returns table(id uuid,claim_token uuid,png_base64 text)
language sql security invoker set search_path=''
as $$
 with next as (
   select j.id,j.png_base64 from public.whatsapp_order_self_tests j
   where j.owner_id=p_owner and j.state='queued' and j.expires_at>now() and j.png_base64 is not null
   order by j.created_at for update skip locked limit 1
 )
 update public.whatsapp_order_self_tests j set state='claimed',claim_token=gen_random_uuid(),png_base64=null
 from next n where j.id=n.id returning j.id,j.claim_token,n.png_base64;
$$;
revoke all on function public.claim_whatsapp_order_self_test(uuid) from public,anon,authenticated;
grant execute on function public.claim_whatsapp_order_self_test(uuid) to service_role;

create table public.whatsapp_order_self_permits (
 owner_id uuid primary key,
 valid_until timestamptz not null
);
alter table public.whatsapp_order_self_permits enable row level security;
revoke all on public.whatsapp_order_self_permits from public,anon,authenticated;
grant select,insert,update on public.whatsapp_order_self_permits to service_role;
