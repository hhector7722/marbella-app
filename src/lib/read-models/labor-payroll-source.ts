/**
 * Resuelve la nómina que usa el coste laboral:
 * - Oficial, cuando existe el resumen del mes.
 * - Solo en el mes en curso sin resumen: estimación con el coste empresa
 *   y las nóminas individuales del mes natural inmediatamente anterior.
 *
 * No escribe hechos contables, no sustituye nóminas individuales actuales
 * incompletas ni presenta una estimación como una nómina oficial.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatYmdInMadrid } from '../madrid-date-bounds.ts';
import type { PayrollFactRepository } from '../payroll/payroll-fact-repository.ts';
import type { EmployeePayrollFactRow } from '../../types/payroll-facts.ts';

type MonthlySummaryRow = {
  period_ym: string;
  period_start: string;
  period_end: string;
  total_company_cost: number | string | null;
};

export type LaborPayrollSource = {
  officialFacts: EmployeePayrollFactRow[];
  calculationFacts: EmployeePayrollFactRow[];
  officialSummary: MonthlySummaryRow | null;
  estimatedCompanyCost: number | null;
  isPayrollPending: boolean;
  isPayrollEstimated: boolean;
};

export function payrollCostForPeriod(
  fact: {
    total_company_cost: number | string;
    prior_period_company_cost?: number | string | null;
  },
): number {
  return Number(fact.total_company_cost) - Number(fact.prior_period_company_cost ?? 0);
}

export function previousLaborMonthYm(periodYm: string): string {
  const [year, month] = periodYm.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error('Mes de nómina inválido');
  }
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

export async function resolveLaborPayrollSource(
  supabase: SupabaseClient,
  payrollRepo: PayrollFactRepository,
  periodYm: string,
  todayYmd: string = formatYmdInMadrid(new Date()) ?? '',
): Promise<LaborPayrollSource> {
  const [officialFacts, summaryResult] = await Promise.all([
    payrollRepo.getActiveFactsForPeriod(periodYm),
    supabase.from('payroll_monthly_totals')
      .select('period_ym,period_start,period_end,total_company_cost')
      .eq('period_ym', periodYm).maybeSingle(),
  ]);
  if (summaryResult.error) {
    throw new Error('payroll_monthly_totals: ' + summaryResult.error.message);
  }

  const officialSummary = summaryResult.data as MonthlySummaryRow | null;
  const isPayrollPending = officialSummary?.total_company_cost == null;
  if (!isPayrollPending || periodYm !== todayYmd.slice(0, 7)) {
    return {
      officialFacts, calculationFacts: officialFacts, officialSummary,
      estimatedCompanyCost: null, isPayrollPending, isPayrollEstimated: false,
    };
  }

  const previousYm = previousLaborMonthYm(periodYm);
  const [previousSummaryResult, previousFacts, overrideResult] = await Promise.all([
    supabase.from('payroll_monthly_totals')
      .select('total_company_cost')
      .eq('period_ym', previousYm).maybeSingle(),
    payrollRepo.getActiveFactsForPeriod(previousYm),
    supabase.from('labor_payroll_estimate_overrides')
      .select('user_id,monthly_company_cost').eq('period_ym', periodYm),
  ]);
  if (previousSummaryResult.error) {
    throw new Error('payroll_monthly_totals (mes anterior): ' + previousSummaryResult.error.message);
  }

  if (overrideResult.error) {
    throw new Error('labor_payroll_estimate_overrides: ' + overrideResult.error.message);
  }
  const previousCost = previousSummaryResult.data?.total_company_cost;
  const estimate = previousCost == null ? null : Number(previousCost);
  const isPayrollEstimated = estimate !== null && Number.isFinite(estimate) && estimate >= 0;
  // Solo modifica la estimación en memoria; los hechos oficiales permanecen intactos.
  const overrides = new Map((overrideResult.data ?? []).map(row =>
    [String(row.user_id), Number(row.monthly_company_cost)] as const));
  let delta = 0;
  const calculationFacts = isPayrollEstimated ? previousFacts.map(fact => {
    const cost = overrides.get(fact.user_id);
    if (cost === undefined || fact.settlement_type !== 'ordinary' ||
        !Number.isFinite(cost) || cost < 0) return fact;
    const previousOrdinaryCost = payrollCostForPeriod(fact);
    delta += cost - previousOrdinaryCost;
    return {
      ...fact,
      total_company_cost: Math.round((cost + Number(fact.prior_period_company_cost ?? 0)) * 100) / 100,
    };
  }) : officialFacts;
  return {
    officialFacts,
    calculationFacts,
    officialSummary,
    estimatedCompanyCost: isPayrollEstimated && estimate !== null
      ? Math.round((estimate + delta) * 100) / 100 : null,
    isPayrollPending,
    isPayrollEstimated,
  };
}
