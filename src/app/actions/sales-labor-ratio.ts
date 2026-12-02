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

    const { data: closings, error } = await supabase.from('cash_closings')
        .select('closing_date, net_sales')
        .gte('closing_date', startDate)
        .lte('closing_date', effectiveEnd)
        .order('closing_date', { ascending: true })
        .order('closed_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false });
    if (error || !closings?.length) return null;

    // Si una jornada se volvió a cerrar, el cierre más reciente sustituye al anterior.
    const netByDay = new Map<string, number>();
    for (const closing of closings) {
        if (!netByDay.has(closing.closing_date)) {
            netByDay.set(closing.closing_date, Number(closing.net_sales ?? 0));
        }
    }
    const netSales = [...netByDay.values()].reduce((sum, net) => sum + net, 0);
    if (!Number.isFinite(netSales) || netSales <= 0) return null;

    const summary = await new GetMonthlyLaborCostSummaryUseCase(supabase).execute({
        startDate: closings[0].closing_date,
        endDate: closings[closings.length - 1].closing_date,
        todayYmd: today,
    });
    let laborCostCents = 0;
    for (const date of netByDay.keys()) {
        const day = summary.byDate[date];
        if (!day || day.operationalIncomplete || !Number.isFinite(day.totalCost)) return null;
        laborCostCents += Math.round(day.totalCost * 100);
    }
    const laborCost = laborCostCents / 100;

    return { percent: laborCost / netSales * 100, laborCost, netSales };
}
