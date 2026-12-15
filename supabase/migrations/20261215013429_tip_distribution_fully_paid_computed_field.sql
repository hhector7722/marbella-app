create or replace function public.tip_distribution_fully_paid(h public.tip_distribution_history)
returns boolean
language sql stable security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.tip_distribution_lines l
    where l.distribution_id = h.id and l.total_amount > 0
  ) and not exists (
    select 1 from public.tip_distribution_lines l
    where l.distribution_id = h.id and l.total_amount > 0
      and l.paid_amount is distinct from l.total_amount
  );
$$;
revoke all on function public.tip_distribution_fully_paid(public.tip_distribution_history) from public, anon;
grant execute on function public.tip_distribution_fully_paid(public.tip_distribution_history) to authenticated, service_role;
comment on function public.tip_distribution_fully_paid(public.tip_distribution_history) is 'Computed field: a confirmed distribution with at least one positive payout, and every positive payout marked paid for its current amount.';