import type { SupabaseClient } from '@supabase/supabase-js';
import { formatYmdInMadrid } from '../madrid-date-bounds.ts';
import { loadLatestLaborNetByDay } from '../read-models/latest-labor-closings.ts';
import { GetMonthlyLaborCostSummaryUseCase } from './get-monthly-labor-cost-summary.ts';
import { Money, Percentage } from '../payroll/value-objects.ts';
import type { LaborCostDayDTO } from '../read-models/labor-cost-dtos.ts';
import { mondayOnOrBefore } from '../hours-engine/week-dates.ts';
import type { CivilDate } from '../hours-engine/types.ts';
import { getISOWeek, getISOWeekYear } from 'date-fns';

export async function getLaborReportingPeriod(supabase: SupabaseClient, input: {
  startDate: string; endDate: string; userId?: string | null; todayYmd?: string;
}) {
  const today = input.todayYmd ?? formatYmdInMadrid(new Date());
  const endDate = input.endDate > today ? today : input.endDate;
  if (input.startDate > endDate) return null;
  const netByDay = await loadLatestLaborNetByDay(supabase, input.startDate, endDate);
  const lastClosing = [...netByDay.keys()].at(-1) ?? null;
  // A finished historical period includes rest days and all accrued costs.
  // An ongoing period cannot anticipate costs beyond its latest available closing.
  const accountingThroughDate = input.endDate >= today ? lastClosing : endDate;
  const summary = await new GetMonthlyLaborCostSummaryUseCase(supabase).execute({
    ...input, endDate, todayYmd: today, accountingThroughDate,
  });
  const netSales = [...netByDay.values()].reduce((sum, net) => sum + Math.round(net * 100), 0) / 100;
  const accountingKnown = summary.missingPayrollMonths.every(ym => summary.estimatedPayrollMonths.includes(ym));
  return { summary, netSales, accountingThroughDate, accountingKnown };
}

export type LaborPeriodReport = NonNullable<Awaited<ReturnType<typeof getLaborReportingPeriod>>>;
export type ReportingLaborCost = {
  fixed: number; overtime: number; ownerExtra: number; total: number;
  throughDate: string; mode: 'operational' | 'accounting'; estimated: boolean;
};

export function reportingLaborCost(report: LaborPeriodReport, mode: 'operational' | 'accounting'): ReportingLaborCost | null {
  const { summary } = report;
  if (mode === 'operational') {
    const day = summary.byDate[summary.startDate];
    if (summary.startDate !== summary.endDate || !day || day.operationalIncomplete || !Number.isFinite(day.totalCost)) return null;
    return { fixed: day.totalFixed, overtime: day.totalOvertime, ownerExtra: 0, total: day.totalCost,
      throughDate: summary.startDate, mode, estimated: summary.estimatedPayrollMonths.length > 0 };
  }
  if (!report.accountingKnown || !report.accountingThroughDate || !Number.isFinite(summary.totalCost)) return null;
  return { fixed: summary.totalFixed, overtime: Money.from(summary.totalOvertime).subtract(Money.from(summary.hectorMonthlyExtra)).amount,
    ownerExtra: summary.hectorMonthlyExtra, total: summary.totalCost, throughDate: report.accountingThroughDate,
    mode, estimated: summary.estimatedPayrollMonths.length > 0 };
}

export function reportingLaborRatio(report: NonNullable<Awaited<ReturnType<typeof getLaborReportingPeriod>>>, mode: 'operational' | 'accounting') {
  if (!Number.isFinite(report.netSales) || report.netSales <= 0) return null;
  const cost = reportingLaborCost(report, mode);
  if (!cost) return null;
  const laborCost = cost.total;
  const percent = mode === 'operational' ? Percentage.fromValues(Money.from(laborCost), Money.from(report.netSales)).value : laborCost / report.netSales * 100;
  return { percent, laborCost, netSales: report.netSales };
}

/** El filtro de un día en Mano de obra muestra exactamente su coste operativo.
 * Conserva el desglose de trabajadores, sin arrastrar nómina ni extra mensual.
 */
export function dailyLaborReportingSummary(
  report: NonNullable<Awaited<ReturnType<typeof getLaborReportingPeriod>>>,
  detail: LaborCostDayDTO,
) {
  const ordinaryWorkers = detail.workers.filter(w => w.fixed !== 0)
    .map(w => ({ userId: w.id, name: w.name, amount: w.fixed }));
  const overtimeWorkers = detail.workers.filter(w => w.overtime !== 0)
    .map(w => ({ userId: w.id, name: w.name, amount: w.overtime }));
  const weekStart = mondayOnOrBefore(detail.dateYmd as CivilDate);
  const weekDate = new Date(weekStart + 'T12:00:00');
  return {
    ...report.summary,
    totalFixed: detail.totalFixed,
    totalOvertime: detail.totalOvertime,
    totalCost: detail.totalCost,
    payrollBreakdown: ordinaryWorkers,
    overtimeWeeks: detail.totalOvertime !== 0 ? [{
      weekStart, weekNumber: getISOWeek(weekDate), weekYear: getISOWeekYear(weekDate),
      amount: detail.totalOvertime, employees: overtimeWorkers,
    }] : [],
    hectorMonthlyExtra: 0,
    netSales: detail.netSales,
    accountingThroughDate: report.accountingThroughDate,
    periodRatio: detail.laborPctOfSales,
    periodCostKnown: !detail.operationalIncomplete,
    operationalPeriod: true,
  };
}
