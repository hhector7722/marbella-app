alter table public.tip_distribution_lines add column if not exists paid_amount numeric;

comment on column public.tip_distribution_lines.paid_amount is 'Importe total marcado como pagado; NULL indica pendiente. Si cambia el total, requiere nueva confirmación de pago.';

create or replace function public.set_tip_distribution_line_paid(p_line_id uuid, p_paid boolean, p_expected_amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_total numeric; v_distribution_id uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id=auth.uid() and role in ('manager','admin')
  ) then raise exception 'PERMISSION_DENIED'; end if;
  if p_paid is null or p_expected_amount is null then raise exception 'Invalid payment status'; end if;
  select distribution_id into v_distribution_id from public.tip_distribution_lines where id=p_line_id;
  if not found then raise exception 'Distribution line not found'; end if;
  perform 1 from public.tip_distribution_history where id=v_distribution_id for update;
  select total_amount into v_total from public.tip_distribution_lines where id=p_line_id for update;
  if not found or v_total is distinct from p_expected_amount then raise exception 'Distribution amount changed'; end if;
  if p_paid and v_total <= 0 then raise exception 'No amount to pay'; end if;
  update public.tip_distribution_lines
  set paid_amount = case when p_paid then v_total else null end
  where id=p_line_id;
end;
$$;
revoke all on function public.set_tip_distribution_line_paid(uuid,boolean,numeric) from public, anon, authenticated;
grant execute on function public.set_tip_distribution_line_paid(uuid,boolean,numeric) to authenticated;
