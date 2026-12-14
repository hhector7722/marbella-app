/**
 * Reparto OPERATIVO de la nómina oficial: jornadas fichadas y jornada ordinaria fija del propietario.
 *
 * Las horas ordinarias se valoran con la nómina individual de empresa dividida
 * entre las horas contractuales del periodo, descontando los atrasos imputables
 * a otros periodos. Las horas extra usan exclusivamente
 * el importe diario ya persistido por el Writer en weekly_snapshot_days.
 *
 * Si falta tarifa ordinaria o proyección válida de extras, esa parte se valora
 * a 0 € y no bloquea el cálculo diario; se conserva el indicador del trabajador
 * sin tarifa para mostrarlo al usuario. Sin resumen mensual oficial, el periodo
 * sigue pendiente. Nunca se inventa una tarifa ni se rehacen las extras.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ContractTermsService } from '../payroll/contract-terms-service.ts';
import { mondayOnOrBefore } from '../hours-engine/week-dates.ts';
import type { CivilDate } from '../hours-engine/types.ts';
import { formatYmdInMadrid, madridRangeUtcIso } from '../madrid-date-bounds.ts';
import { payrollCostForPeriod } from './labor-payroll-source.ts';
import type { EmployeePayrollFactRow } from '../../types/payroll-facts.ts';

type Term = {
  user_id: string;
  effective_from: string;
  effective_to: string | null;
  weekly_hours: number | string | null;
  overtime_rate_per_hour?: number | string | null;
};
type Log = { user_id: string; clock_in: string; clock_out: string | null; total_hours: number | string | null };
type ExtraHours = {
  user_id: string;
  day: string;
  week_start?: string;
  overtime_hours: number | string | null;
  overtime_cost?: number | string | null;
};
type WeekRate = {
  user_id: string;
  week_start: string;
  overtime_price_snapshot?: number | string | null;
  overtime_rate_effective?: number | string | null;
};
export type OperationalWorkerDay = {
  userId: string;
  hours: number;
  ordinaryCost: number;
  overtimeCost: number;
  costKnown: boolean;
};
export type OperationalDay = {
  fixed: number;
  overtime: number;
  total: number;
  hasWorked: boolean;
  incomplete: boolean;
  missingWorkers: number;
  workers: OperationalWorkerDay[];
};
export type OperationalMonth = Record<string, OperationalDay>;

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

// Identidad estable del propietario, cuyo contrato de 0 h conserva el tratamiento de fichajes como extras.
export const FIXED_OWNER_ID = 'baacc78a-b7da-438e-8ea4-c9f3ce6f90e6';

// Calendarios laborales oficiales de Barcelona (estatales, autonómicos y locales).
// https://guia.barcelona.cat/detall/festes-estatals-i-autonomiques-a-catalunya-i-locals-a-barcelona-al-2026_99400735671.html
// https://guia.barcelona.cat/detall/festes-estatals-i-autonomiques-a-catalunya-i-locals-a-barcelona-al-2027_99400777767.html
// Los años no publicados no se presuponen laborables.
const OWNER_HOLIDAYS: Record<string, ReadonlySet<string>> = {
  '2026': new Set(['01-01','01-06','04-03','04-06','05-01','05-25','06-24','08-15','09-11','09-24','10-12','12-08','12-25','12-26']),
  '2027': new Set(['01-01','01-06','03-26','03-29','05-01','05-17','06-24','09-11','09-24','10-12','11-01','12-06','12-08','12-25']),
};

export function ownerOrdinaryHours(day: string, terms: readonly Term[]): number {
  // Agosto no genera jornada ordinaria imputada al propietario.
  if (day.slice(5, 7) === '08') return 0;
  const holidays = OWNER_HOLIDAYS[day.slice(0, 4)];
  if (!holidays || holidays.has(day.slice(5))) return 0;
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  if (weekday < 1 || weekday > 5) return 0;
  return terms.some(t => t.user_id === FIXED_OWNER_ID &&
    String(t.effective_from).slice(0, 10) <= day &&
    String(t.effective_to ?? '9999-12-31').slice(0, 10) >= day) ? 8 : 0;
}

export function expectedContractHours(days: readonly string[], terms: readonly Term[], userId: string): number {
  if (userId === FIXED_OWNER_ID) return days.reduce((sum, day) => sum + ownerOrdinaryHours(day, terms), 0);
  let total = 0;
  const own = terms.filter(t => t.user_id === userId);
  for (const date of days) {
    const term = own.filter(t =>
      String(t.effective_from).slice(0, 10) <= date &&
      String(t.effective_to ?? '9999-12-31').slice(0, 10) >= date
    ).sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)))[0];
    const weekly = Number(term?.weekly_hours ?? 0);
    if (weekly > 0 && Number.isFinite(weekly)) total += weekly / 7;
  }
  return total;
}

export function ordinaryHourlyCosts(
  facts: readonly Pick<EmployeePayrollFactRow, 'user_id' | 'total_company_cost' | 'prior_period_company_cost'>[],
  days: readonly string[], terms: readonly Term[],
): Map<string, number> {
  const byUserCost = new Map<string, number>();
  for (const fact of facts) {
    const cost = payrollCostForPeriod(fact);
    byUserCost.set(fact.user_id, (byUserCost.get(fact.user_id) ?? 0) + cost);
  }
  const hourlyCost = new Map<string, number>();
  for (const [id, cost] of byUserCost) {
    const expected = expectedContractHours(days, terms, id);
    if (expected > 0 && Number.isFinite(cost) && cost >= 0) hourlyCost.set(id, cost / expected);
  }
  return hourlyCost;
}

export function actualHours(log: Log): number {
  const stored = log.total_hours == null ? null : Number(log.total_hours);
  if (stored !== null && Number.isFinite(stored) && stored >= 0) return Math.min(24, stored);
  if (!log.clock_out) return 0;
  const hours = (new Date(log.clock_out).getTime() - new Date(log.clock_in).getTime()) / 3_600_000;
  return Number.isFinite(hours) && hours > 0 && hours <= 24 ? hours : 0;
}

export function allocateOperationalMonth(input: {
  days: readonly string[];
  periodStart: string;
  periodEnd: string;
  facts: readonly Pick<EmployeePayrollFactRow, 'user_id' | 'total_company_cost' | 'prior_period_company_cost'>[];
  terms: readonly Term[];
  logs: readonly Log[];
  extraHours: readonly ExtraHours[];
  weeklyRates?: readonly WeekRate[];
  missingRateWeeks?: ReadonlySet<string>;
  payrollPending: boolean;
  workerFilter?: string | null;
  throughDay?: string;
}): OperationalMonth {
  const relevantDays = input.days.filter(d => d >= input.periodStart && d <= input.periodEnd);
  const hourlyCost = ordinaryHourlyCosts(input.facts, relevantDays, input.terms);

  const hoursByDay = new Map<string, Map<string, number>>();
  for (const log of input.logs) {
    if (input.workerFilter && input.workerFilter !== log.user_id) continue;
    const day = formatYmdInMadrid(log.clock_in);
    if (!day || !input.days.includes(day)) continue;
    const hours = actualHours(log);
    if (hours <= 0) continue;
    if (!hoursByDay.has(day)) hoursByDay.set(day, new Map());
    const byUser = hoursByDay.get(day)!;
    byUser.set(log.user_id, (byUser.get(log.user_id) ?? 0) + hours);
  }
  // Incorporar jornada ordinaria sin fabricar fichajes. Las horas reales del
  // propietario siguen siendo adicionales y su importe extra viene del Writer.
  if (!input.workerFilter || input.workerFilter === FIXED_OWNER_ID) {
    for (const day of relevantDays) {
      if (input.throughDay && day > input.throughDay) continue;
      const base = ownerOrdinaryHours(day, input.terms);
      if (base === 0) continue;
      if (!hoursByDay.has(day)) hoursByDay.set(day, new Map());
      const byUser = hoursByDay.get(day)!;
      byUser.set(FIXED_OWNER_ID, (byUser.get(FIXED_OWNER_ID) ?? 0) + base);
    }
  }
  // La proyección persistida del motor de horas es la única fuente del coste
  // de extras. Un coste cero es válido si la semana no tiene tarifa pendiente.
  const overtimeByDay = new Map<string, Map<string, { hours: number; cost: number; known: boolean }>>();
  for (const extra of input.extraHours) {
    if (input.workerFilter && input.workerFilter !== extra.user_id) continue;
    if (!overtimeByDay.has(extra.day)) overtimeByDay.set(extra.day, new Map());
    const byUser = overtimeByDay.get(extra.day)!;
    const previous = byUser.get(extra.user_id);
    const hours = Math.max(0, Number(extra.overtime_hours) || 0);
    const rawCost = extra.overtime_cost == null ? null : Number(extra.overtime_cost);
    const known = rawCost !== null && Number.isFinite(rawCost) && rawCost >= 0
      && !input.missingRateWeeks?.has(`${extra.user_id}:${extra.week_start ?? ''}`);
    byUser.set(extra.user_id, {
      hours: (previous?.hours ?? 0) + hours,
      cost: (previous?.cost ?? 0) + (known ? rawCost : 0),
      known: (previous?.known ?? true) && known,
    });
  }

  const weeklyRateByKey = new Map((input.weeklyRates ?? []).map(w => [`${w.user_id}:${w.week_start}`, w]));
  const overtimeRateForDay = (userId: string, day: string) => {
    const weekStart = mondayOnOrBefore(day as CivilDate);
    const week = weeklyRateByKey.get(`${userId}:${weekStart}`);
    const term = input.terms.filter(t =>
      t.user_id === userId && String(t.effective_from).slice(0, 10) <= day &&
      String(t.effective_to ?? '9999-12-31').slice(0, 10) >= day
    ).sort((a, b) => String(b.effective_from).localeCompare(String(a.effective_from)))[0];
    // El override semanal (incluso 0) tiene prioridad sobre la tarifa de contrato.
    const raw = week?.overtime_price_snapshot ?? week?.overtime_rate_effective ?? term?.overtime_rate_per_hour;
    const rate = raw == null ? 0 : Number(raw);
    return Number.isFinite(rate) && rate > 0 ? rate : 0;
  };

  const result: OperationalMonth = {};
  for (const day of input.days) {
    const workers: OperationalWorkerDay[] = [];
    let fixed = 0, overtime = 0, missingWorkers = 0, withoutPositiveRate = false;
    for (const [userId, hours] of hoursByDay.get(day) ?? []) {
      const hourly = hourlyCost.get(userId);
      const extra = overtimeByDay.get(day)?.get(userId);
      const ownerBase = userId === FIXED_OWNER_ID && relevantDays.includes(day) &&
        (!input.throughDay || day <= input.throughDay) ? ownerOrdinaryHours(day, input.terms) : 0;
      const extraH = Math.min(Math.max(0, hours - ownerBase), extra?.hours ?? 0);
      const ordinaryH = userId === FIXED_OWNER_ID ? ownerBase : Math.max(0, hours - extraH);
      const ordinaryKnown = ordinaryH < 0.001 || hourly !== undefined;
      const overtimeKnown = extraH < 0.001 || extra?.known === true;
      // Es suficiente UNA tarifa positiva: nómina ordinaria o extras vigente.
      // Un componente no valorable se imputa a 0 €, sin anular el resto del día.
      const hasPositiveRate = (hourly ?? 0) > 0 || overtimeRateForDay(userId, day) > 0 ||
        (extra?.known === true && extra.cost > 0);
      const costKnown = ordinaryKnown && overtimeKnown && hasPositiveRate;
      const ordinaryCost = ordinaryKnown && hourly !== undefined ? cents(ordinaryH * hourly) : 0;
      const overtimeCost = overtimeKnown ? cents(extra?.cost ?? 0) : 0;
      if (!costKnown) missingWorkers++;
      if (!hasPositiveRate) withoutPositiveRate = true;
      fixed += ordinaryCost;
      overtime += overtimeCost;
      workers.push({ userId, hours: cents(hours), ordinaryCost, overtimeCost, costKnown });
    }
    result[day] = {
      fixed: cents(fixed),
      overtime: cents(overtime),
      total: cents(fixed + overtime),
      hasWorked: workers.length > 0,
      incomplete: withoutPositiveRate || workers.length === 0,
      missingWorkers,
      workers,
    };
  }
  return result;
}

export async function loadOperationalMonth(
  supabase: SupabaseClient,
  periodYm: string,
  facts: readonly EmployeePayrollFactRow[],
  periodStart: string,
  periodEnd: string,
  payrollPending: boolean,
  workerFilter?: string | null,
): Promise<OperationalMonth> {
  const days = ContractTermsService.listMonthDays(periodYm);
  if (!days.length) return {};
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const bounds = madridRangeUtcIso(first, last);
  const [termsRes, logsRes, overtimeRes, weeklyRes] = await Promise.all([
    supabase.from('hours_contract_terms')
      .select('user_id,effective_from,effective_to,weekly_hours,overtime_rate_per_hour')
      .lte('effective_from', last),
    supabase.from('time_logs')
      .select('user_id,clock_in,clock_out,total_hours')
      .gte('clock_in', bounds.startIso)
      .lte('clock_in', bounds.endIso),
    supabase.from('weekly_snapshot_days')
      .select('user_id,day,week_start,overtime_hours,overtime_cost')
      .gte('day', first).lte('day', last),
    supabase.from('weekly_snapshots')
      .select('user_id,week_start,has_missing_rate,overtime_price_snapshot,overtime_rate_effective')
      .lte('week_start', last).gte('week_end', first),
  ]);
  if (termsRes.error) throw new Error('hours_contract_terms: ' + termsRes.error.message);
  if (logsRes.error) throw new Error('time_logs: ' + logsRes.error.message);
  if (overtimeRes.error) throw new Error('weekly_snapshot_days: ' + overtimeRes.error.message);
  if (weeklyRes.error) throw new Error('weekly_snapshots: ' + weeklyRes.error.message);
  const missingRateWeeks = new Set(
    (weeklyRes.data ?? [])
      .filter(row => row.has_missing_rate)
      .map(row => `${row.user_id}:${row.week_start}`),
  );
  return allocateOperationalMonth({
    days,
    periodStart,
    periodEnd,
    facts,
    terms: (termsRes.data ?? []) as Term[],
    logs: (logsRes.data ?? []) as Log[],
    extraHours: (overtimeRes.data ?? []) as ExtraHours[],
    weeklyRates: (weeklyRes.data ?? []) as WeekRate[],
    missingRateWeeks,
    payrollPending,
    workerFilter,
    throughDay: formatYmdInMadrid(new Date()) ?? undefined,
  });
}
