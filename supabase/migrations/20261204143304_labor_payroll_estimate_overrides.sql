create table public.labor_payroll_estimate_overrides (
  period_ym text not null check (period_ym ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  user_id uuid not null references public.profiles(id),
  monthly_company_cost numeric(12,2) not null check (monthly_company_cost >= 0),
  primary key (period_ym, user_id)
);
alter table public.labor_payroll_estimate_overrides enable row level security;
revoke all on public.labor_payroll_estimate_overrides from public, anon, authenticated;
grant select on public.labor_payroll_estimate_overrides to authenticated;
grant select, insert, update, delete on public.labor_payroll_estimate_overrides to service_role;
create policy labor_estimate_read on public.labor_payroll_estimate_overrides for select to authenticated using (
 user_id = (select auth.uid()) or exists (select 1 from public.profiles where id=(select auth.uid()) and role in ('manager','admin','supervisor'))
);
comment on table public.labor_payroll_estimate_overrides is 'Temporary monthly ordinary employer cost for operational forecasts only; never alters official payroll or contractual hours.';
