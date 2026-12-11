lock table public.tip_distribution_history in access exclusive mode;
alter table public.tip_distribution_history add column distribution_number bigint;
with numbered as (
  select id, row_number() over (order by confirmed_at, id) as n
  from public.tip_distribution_history
)
update public.tip_distribution_history h set distribution_number = n.n
from numbered n where h.id = n.id;
alter table public.tip_distribution_history alter column distribution_number set not null;
alter table public.tip_distribution_history alter column distribution_number add generated always as identity;
do $$
declare next_number bigint;
begin
  select coalesce(max(distribution_number),0)+1 into next_number from public.tip_distribution_history;
  execute format('alter table public.tip_distribution_history alter column distribution_number restart with %s', next_number);
end $$;
alter table public.tip_distribution_history add constraint tip_distribution_history_number_unique unique (distribution_number);
alter table public.tip_distribution_history add constraint tip_distribution_history_number_positive check (distribution_number > 0);
create function private.prevent_tip_distribution_number_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.distribution_number is distinct from old.distribution_number then
    raise exception 'Distribution number is immutable';
  end if;
  return new;
end $$;
create trigger tip_distribution_number_immutable before update of distribution_number
on public.tip_distribution_history for each row execute function private.prevent_tip_distribution_number_change();
