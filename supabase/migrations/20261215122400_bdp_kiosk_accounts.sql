create table public.bdp_kiosk_accounts (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9-]{2,31}$'),
  terminal smallint not null check (terminal in (1, 2)),
  password_hash text not null check (password_hash ~ '^[0-9a-f]{32}:[0-9a-f]{64}$'),
  active boolean not null default true,
  session_hash text unique check (session_hash ~ '^[0-9a-f]{64}$'),
  session_expires_at timestamptz,
  created_at timestamptz not null default now(),
  check ((session_hash is null) = (session_expires_at is null))
);
alter table public.bdp_kiosk_accounts enable row level security;
revoke all on public.bdp_kiosk_accounts from public, anon, authenticated;
grant select, insert, update on public.bdp_kiosk_accounts to service_role;
alter table public.bdp_handy_jobs add column kiosk_account_id uuid references public.bdp_kiosk_accounts(id);
alter table public.bdp_handy_jobs alter column created_by drop not null;
alter table public.bdp_handy_jobs add constraint bdp_handy_jobs_one_actor
  check (num_nonnulls(created_by, kiosk_account_id) = 1);
