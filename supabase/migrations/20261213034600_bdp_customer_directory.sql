create table public.bdp_customer_directory (
  id boolean primary key default true check (id),
  captured_at timestamptz not null default '-infinity',
  clients jsonb not null default '[]'::jsonb
    check (jsonb_typeof(clients) = 'array' and jsonb_array_length(clients) <= 500)
);
alter table public.bdp_customer_directory enable row level security;
revoke all on public.bdp_customer_directory from public, anon, authenticated;
grant select, update on public.bdp_customer_directory to service_role;
insert into public.bdp_customer_directory (id) values (true);
