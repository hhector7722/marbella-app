'use server';

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { formatYmdInMadrid } from '@/lib/madrid-date-bounds';
import { isMasterDashboardUser } from '@/lib/master-dashboard';
import { MASTER_VIEW_AS_COOKIE } from '@/lib/master-view-as';
import { getLaborReportingPeriod, reportingLaborRatio } from '@/lib/use-cases/get-labor-reporting-period';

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

    const report = await getLaborReportingPeriod(supabase, { startDate, endDate, todayYmd: today });
    return report ? reportingLaborRatio(report, startDate === endDate ? 'operational' : 'accounting') : null;
}
