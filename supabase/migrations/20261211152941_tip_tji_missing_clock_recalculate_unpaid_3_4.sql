-- Count a date once if either clock-in or clock-out is marked not registered.
do $$
declare def text; patched text;
begin
 select pg_get_functiondef('public.get_tip_pool_preview(date,date)'::regprocedure) into def;
 if position('BOOL_OR(tl.clock_out_show_no_registrada) AS had_olvido' in def)=0
 or position('AND (tl.event_type IS NULL OR tl.event_type <> ''no_registered'')' in def)=0 then
   raise exception 'Unexpected tip preview definition; review before changing';
 end if;
 patched := replace(def,'BOOL_OR(tl.clock_out_show_no_registrada) AS had_olvido','BOOL_OR(COALESCE(tl.event_type = ''no_registered'', false) OR COALESCE(tl.clock_out_show_no_registrada, false)) AS had_olvido');
 patched := replace(patched,'AND (tl.event_type IS NULL OR tl.event_type <> ''no_registered'')','AND (tl.event_type IS NULL OR tl.event_type IN (''regular'', ''no_registered''))');
 execute patched;
end $$;

-- Historical recalculation authorized only for distributions #3 and #4, not yet paid.
-- Use historical recorded hours, original pools and exclusions. Validate the original calculation first.
lock table public.tip_distribution_history, public.tip_distribution_lines, private.tip_history_base in share row exclusive mode;
create table if not exists private.tip_history_tji_recalculations (
 distribution_id uuid primary key references public.tip_distribution_history(id),
 recalculated_at timestamptz not null default now(),
 previous_lines jsonb not null,
 previous_base jsonb not null
);
revoke all on private.tip_history_tji_recalculations from public, anon, authenticated;
create temporary table tip_tji_recalc_work on commit drop as
with target as (
 select l.*, h.distribution_number n,h.period_start,h.period_end,h.weekday_total,h.weekend_total,b.weekday old_base_wd,b.weekend old_base_we
 from public.tip_distribution_lines l join public.tip_distribution_history h on h.id=l.distribution_id join private.tip_history_base b on b.line_id=l.id
 where (h.distribution_number=3 and h.period_start=date '2026-06-18' and h.period_end=date '2026-09-23')
 or (h.distribution_number=4 and h.period_start=date '2026-09-24' and h.period_end=date '2026-12-11')
), days as (
 select t.id,(tl.clock_in at time zone 'Europe/Madrid')::date d, bool_or(coalesce(tl.event_type='no_registered',false) or coalesce(tl.clock_out_show_no_registrada,false)) missing
 from target t join public.time_logs tl on tl.user_id=t.user_id and (tl.clock_in at time zone 'Europe/Madrid')::date between t.period_start and t.period_end
 where tl.event_type is null or tl.event_type in ('regular','no_registered') group by 1,2
), counts as (
 select id,count(*)::int days,count(*) filter(where missing)::int misses from days group by 1
), metrics as (
 select t.*,coalesce(c.days,0) new_days,coalesce(c.misses,0) new_misses,
 case when t.user_id='baacc78a-b7da-438e-8ea4-c9f3ce6f90e6' then 0::numeric else coalesce(100.0*c.misses/nullif(c.days,0),0) end new_tji
 from target t left join counts c on c.id=t.id
), variants as (
 select m.*, v.version,case when v.version='old' then m.penalizacion_pct
 when m.new_days<3 or m.new_tji<=10 then 0 when m.new_tji<=20 then 10 when m.new_tji<=30 then 20 when m.new_tji<=40 then 30 when m.new_tji<=50 then 40 when m.new_tji<=60 then 50 when m.new_tji<=70 then 75 else 100 end pen
 from metrics m cross join (values('old'),('new')) v(version)
), segments as (
 select v.*,s.segment,s.hours,s.pool, sum(s.hours) over(partition by n,version,s.segment) total_hours
 from variants v cross join lateral (values('wd',v.weekday_hours,v.weekday_total),('we',v.weekend_hours,v.weekend_total)) s(segment,hours,pool)
), base as (
 select *,case when total_hours>0 then pool*hours/total_hours*100 else 0 end exact_cents from segments
), base_rank as (
 select *,floor(exact_cents) base_cents,row_number() over(partition by n,version,segment order by exact_cents-floor(exact_cents) desc,user_id) base_rank,
 round(pool*100)-sum(floor(exact_cents)) over(partition by n,version,segment) remaining
 from base
), pre as (
 select *, (base_cents+case when base_rank<=remaining then 1 else 0 end)/100 as theoretical from base_rank
), penalties as (
 select *,theoretical*pen/100 as penalty, theoretical*(100-pen)/100 as kept,
 sum(theoretical*pen/100) over(partition by n,version,segment) forfeited,
 coalesce(sum(hours) filter(where pen=0 and hours>0) over(partition by n,version,segment),0) weight_eligible
 from pre
), redist as (
 select *,case when weight_eligible>0 and pen=0 and hours>0 then forfeited*hours/weight_eligible*100 when weight_eligible=0 and total_hours>0 and hours>0 then forfeited*hours/total_hours*100 else 0 end redist_exact
 from penalties
), redist_rank as (
 select *,floor(redist_exact) redist_cents, row_number() over(partition by n,version,segment order by (hours>0) desc,redist_exact-floor(redist_exact) desc,user_id) redist_rank,
 round(forfeited*100)-sum(floor(redist_exact)) over(partition by n,version,segment) redist_remaining
 from redist
), after_tji as (
 select *,kept+(redist_cents+case when hours>0 and redist_rank<=redist_remaining then 1 else 0 end)/100 as base_after_tji
 from redist_rank
), pairs as (
 select id,n,version,user_id,pen,new_days,new_misses,new_tji,is_sanctioned,weekday_hours,weekend_hours,total_amount,old_base_wd,old_base_we,
 max(base_after_tji) filter(where segment='wd') wd,max(base_after_tji) filter(where segment='we') we
 from after_tji group by id,n,version,user_id,pen,new_days,new_misses,new_tji,is_sanctioned,weekday_hours,weekend_hours,total_amount,old_base_wd,old_base_we
), sanctioned as (
 select *,round(coalesce(sum(wd+we) filter(where is_sanctioned) over(partition by n,version),0)*100) pool_cents,
 count(*) filter(where not is_sanctioned and weekday_hours+weekend_hours>0) over(partition by n,version) eligible_count,
 row_number() over(partition by n,version,(not is_sanctioned and weekday_hours+weekend_hours>0) order by user_id) elig_rank
 from pairs
), bonus as (
 select *,case when not is_sanctioned and weekday_hours+weekend_hours>0 and eligible_count>0 then (floor(pool_cents/eligible_count)+case when elig_rank<=mod(pool_cents,eligible_count) then 1 else 0 end)/100 else 0 end extra
 from sanctioned
), result as (
 select *,case when is_sanctioned then 0 else round((wd+we+extra)*2)/2 end proposed_total,
 case when is_sanctioned then 0 when wd+we>0 then round(extra*wd/(wd+we),2) else extra end bonus_wd
 from bonus
) select * from result;
do $$
declare line_count integer;
begin
 select count(*) into line_count from pg_temp.tip_tji_recalc_work where version='old';
 if line_count=0 then return; end if;
 if line_count<>51 or (select count(*) from pg_temp.tip_tji_recalc_work where version='new')<>51 then raise exception 'Unexpected historical line count'; end if;
 if exists(select 1 from pg_temp.tip_tji_recalc_work where version='old' and (wd is distinct from old_base_wd or we is distinct from old_base_we or proposed_total is distinct from total_amount)) then raise exception 'Historical baseline mismatch'; end if;
 if (select sum(proposed_total) from pg_temp.tip_tji_recalc_work where version='new' and n=3) is distinct from 118::numeric or (select sum(proposed_total) from pg_temp.tip_tji_recalc_work where version='new' and n=4) is distinct from 125::numeric then raise exception 'Recalculation differs from reviewed totals'; end if;
 if exists(select 1 from pg_temp.tip_tji_recalc_work where new_misses>new_days or proposed_total<0 or (is_sanctioned and proposed_total<>0)) then raise exception 'Invalid recalculated amount or metrics'; end if;
end $$;
insert into private.tip_history_tji_recalculations(distribution_id,previous_lines,previous_base)
select l.distribution_id,jsonb_agg(to_jsonb(l) order by l.id),jsonb_agg(to_jsonb(b) order by l.id)
from public.tip_distribution_lines l join private.tip_history_base b on b.line_id=l.id join pg_temp.tip_tji_recalc_work r on r.id=l.id and r.version='new'
group by l.distribution_id;
update private.tip_history_base b set weekday=r.wd,weekend=r.we
from pg_temp.tip_tji_recalc_work r where r.version='new' and b.line_id=r.id;
update public.tip_distribution_lines l set
 jornadas_totales=r.new_days,jornadas_con_olvido=r.new_misses,tji_pct=r.new_tji,penalizacion_pct=r.pen,
 weekday_amount=case when r.is_sanctioned then 0 else r.wd end,
 weekend_amount=case when r.is_sanctioned then 0 else r.we end,
 weekday_bonus=r.bonus_wd,weekend_bonus=r.extra-r.bonus_wd,total_amount=r.proposed_total,paid_amount=null
from pg_temp.tip_tji_recalc_work r where r.version='new' and l.id=r.id;
