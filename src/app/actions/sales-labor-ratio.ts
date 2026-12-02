'use server';

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { formatYmdInMadrid } from '@/lib/madrid-date-bounds';
import { isMasterDashboardUser } from '@/lib/master-dashboard';
import { MASTER_VIEW_AS_COOKIE } from '@/lib/master-view-as';
import { GetMonthlyLaborCostSummaryUseCase } from '@/lib/use-cases/get-monthly-labor-cost-summary';

export type SalesLaborRatio = { percent: number; laborCost: number; netSales: number };

function civilDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + 'T12:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export async function getSalesLaborRatio(startDate: string, endDate: string): Promise<SalesLaborRatio | null> {
    const start = civilDate(startDate);
    const end = civilDate(endDate);
    if (!start || !end || end < start) return null;

    const today = formatYmdInMadrid(new Date());
    if (startDate > today) return null;
    const effectiveEnd = endDate > today ? today : endDate;

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return null;
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (profile?.role !== 'manager' && profile?.role !== 'admin') return null;
    if (isMasterDashboardUser(user.email)) {
        const viewedId = (await cookies()).get(MASTER_VIEW_AS_COOKIE)?.value.trim();
        if (viewedId && viewedId !== user.id) {
            const { data: viewedProfile } = await supabase.from('profiles').select('role').eq('id', viewedId).maybeSingle();
            if (viewedProfile?.role !== 'manager' && viewedProfile?.role !== 'admin') return null;
        }
    }

    const { data: sales, error } = await supabase.rpc('get_cash_closings_summary', {
        p_start_date: startDate, p_end_date: effectiveEnd,
    });
    const netSales = Number(sales?.totalNet);
    if (error || !Number.isFinite(netSales) || netSales <= 0) return null;

    const summary = await new GetMonthlyLaborCostSummaryUseCase(supabase).execute({
        startDate, endDate: effectiveEnd, todayYmd: today,
    });
    const day = summary.byDate[startDate];
    const missingPayroll = summary.missingPayrollMonths.some(month => !summary.estimatedPayrollMonths.includes(month));
    const isDay = startDate === endDate;
    if (isDay ? !day || day.operationalIncomplete : missingPayroll) return null;
    const laborCost = isDay ? day.totalCost : summary.totalCost;
    if (!Number.isFinite(laborCost)) return null;

    return { percent: laborCost / netSales * 100, laborCost, netSales };
}
