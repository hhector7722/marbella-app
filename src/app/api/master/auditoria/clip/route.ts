import { canReadAudit, downloadAuditRecordingClip } from '@/lib/audit/server';
import { isAuditDay } from '@/lib/audit/archive';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: Request) {
  if (!(await canReadAudit())) return new Response(null, { status: 403, headers });
  const params = new URL(request.url).searchParams;
  const day = params.get('dia'), id = params.get('id');
  if (!isAuditDay(day) || !id || !/^[a-f0-9]{16}$/.test(id)) {
    return new Response(null, { status: 404, headers });
  }
  const bytes = await downloadAuditRecordingClip(day, id);
  if (!bytes?.length) return new Response(null, { status: 404, headers });
  const videoHeaders = {
    ...headers, 'Content-Type': 'video/mp4', 'Content-Disposition': 'inline',
    'Accept-Ranges': 'bytes',
  };
  const rawRange = request.headers.get('range');
  if (rawRange) {
    const range = /^bytes=(\d{0,10})-(\d{0,10})$/.exec(rawRange);
    const start = range?.[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range?.[2]));
    const end = range?.[1] && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (!range || start > end || start >= bytes.length || (!range[1] && !range[2])) {
      return new Response(null, { status: 416, headers: { ...videoHeaders, 'Content-Range': 'bytes */' + bytes.length } });
    }
    const chunk = bytes.slice(start, end + 1);
    return new Response(chunk, { status: 206, headers: {
      ...videoHeaders, 'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
      'Content-Length': String(chunk.length),
    } });
  }
  return new Response(bytes, { headers: { ...videoHeaders, 'Content-Length': String(bytes.length) } });
}
