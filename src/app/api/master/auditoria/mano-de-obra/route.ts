import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { acceptsAuditDataDay, verifyAuditLaborRequest, AUDIT_SERVER_DATA_DAYS } from '@/lib/audit/data-signature';
import { getLaborReportingPeriod, reportingLaborCost, reportingLaborRatio } from '@/lib/use-cases/get-labor-reporting-period';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });

export async function GET(request: Request) {
  const params = [...new URL(request.url).searchParams];
  const day = params[0]?.[1] ?? '';
  if (params.length !== 1 || params[0][0] !== 'dia' || !acceptsAuditDataDay(day, new Date(), AUDIT_SERVER_DATA_DAYS)) return reply({ result: 'invalid-day' }, 400);
  if (!verifyAuditLaborRequest(request.headers, day, process.env.AUDIT_ARCHIVE_SIGNING_PUBLIC_KEY)) {
    return reply({ result: 'not-authorized' }, 403);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return reply({ result: 'unavailable' }, 503);
  try {
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const report = await getLaborReportingPeriod(supabase, { startDate: day, endDate: day });
    const cost = report && reportingLaborCost(report, 'operational');
    const ratio = report && reportingLaborRatio(report, 'operational');
    if (!cost || !ratio || !Number.isFinite(cost.total) || !Number.isFinite(ratio.percent)) {
      return reply({ day, labor_cost: null, labor_status: 'not-verified-current-ssot' });
    }
    return reply({ day, labor_cost: cost.total, labor_pct: ratio.percent, net_sales: ratio.netSales,
      labor_status: cost.estimated ? 'estimated-current-ssot' : 'verified-current-ssot' });
  } catch {
    return reply({ result: 'unavailable' }, 503);
  }
}
