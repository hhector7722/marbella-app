'use server';

import { createClient } from '@/utils/supabase/server';
import { GetDailyLaborCostUseCase } from '@/lib/use-cases/get-daily-labor-cost';
import { dailyLaborReportingSummary, getLaborReportingPeriod, reportingLaborRatio } from '@/lib/use-cases/get-labor-reporting-period';

export async function getLaborCostPeriodSsot(input: {
  startDate: string;
  endDate: string;
  userId?: string | null;
}) {
  const supabase = await createClient();
  const report = await getLaborReportingPeriod(supabase, {
    startDate: input.startDate,
    endDate: input.endDate,
    userId: input.userId ?? null,
  });
  if (!report) return null;
  if (input.startDate === input.endDate) {
    const detail = await new GetDailyLaborCostUseCase(supabase).execute(input.startDate, { userId: input.userId });
    return dailyLaborReportingSummary(report, detail);
  }
  return { ...report.summary, netSales: report.netSales, accountingThroughDate: report.accountingThroughDate,
    periodRatio: reportingLaborRatio(report, 'accounting')?.percent ?? null,
    periodCostKnown: report.accountingKnown && report.accountingThroughDate !== null,
    operationalPeriod: false };
}

export async function getLaborCostDayDetailSsot(input: {
  dateYmd: string;
  userId?: string | null;
  includeAllContracted?: boolean;
}) {
  const supabase = await createClient();
  const useCase = new GetDailyLaborCostUseCase(supabase);
  return useCase.execute(input.dateYmd, {
    userId: input.userId ?? null,
    includeAllContracted: input.includeAllContracted ?? false,
  });
}
