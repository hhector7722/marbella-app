import { isAuditDay, MAX_REPORT_BYTES } from '@/lib/audit/archive';
import { canReadAudit, downloadAuditReport } from '@/lib/audit/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: Request) {
  if (!(await canReadAudit())) return new Response(null, { status: 403, headers });
  const params = new URL(request.url).searchParams;
  const day = params.get('dia');
  if (params.getAll('dia').length !== 1 || !isAuditDay(day)) {
    return new Response(null, { status: 400, headers });
  }
  const report = await downloadAuditReport(day);
  if (!report || report.error || !report.data) {
    return new Response(null, { status: 404, headers });
  }
  const { data } = report;
  if (data.size < 8 || data.size > MAX_REPORT_BYTES) return new Response(null, { status: 502, headers });
  const magic = new Uint8Array(await data.slice(0, 8).arrayBuffer());
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => value === magic[index])) {
    return new Response(null, { status: 502, headers });
  }
  const disposition = params.get('descargar') === '1' ? 'attachment' : 'inline';
  return new Response(data.stream(), {
    headers: {
      ...headers, 'Content-Type': 'image/png',
      'Content-Disposition': `${disposition}; filename="Auditoria-Marbella-${day}.png"`,
    },
  });
}
