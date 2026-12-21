import { NextResponse } from 'next/server';
import { acceptsAuditUploadDay, hasAuditPngHeader, matchesAuditDigest, verifyAuditWriter, MAX_ARCHIVE_UPLOAD } from '@/lib/audit/archive-ingest';
import { insertAuditReport } from '@/lib/audit/server';

export const runtime = 'nodejs';
const reply = (status: number, result: string) => NextResponse.json({ result }, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export async function POST(request: Request) {
  const day = new URL(request.url).searchParams.get('dia') ?? '';
  if (!acceptsAuditUploadDay(day)) return reply(400, 'invalid-day');
  const digest = verifyAuditWriter(request.headers, day, process.env.AUDIT_ARCHIVE_SIGNING_PUBLIC_KEY);
  if (!digest) return reply(403, 'not-authorized');
  if (request.headers.get('content-type') !== 'image/png') return reply(415, 'png-required');
  const contentLength = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(contentLength) || contentLength < 33 || contentLength > MAX_ARCHIVE_UPLOAD) {
    return reply(413, 'invalid-size');
  }
  const reader = request.body?.getReader();
  if (!reader) return reply(400, 'invalid-body');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > contentLength) {
        await reader.cancel();
        return reply(413, 'invalid-size');
      }
      chunks.push(value);
    }
  } catch {
    return reply(400, 'invalid-body');
  }
  const png = Buffer.concat(chunks, size);
  if (size !== contentLength || !hasAuditPngHeader(png) || !matchesAuditDigest(png, digest)) return reply(400, 'invalid-png');
  const result = await insertAuditReport(day, png);
  if (result === 'error') return reply(503, 'storage-unavailable');
  if (result === 'conflict') return reply(409, 'different-report-exists');
  return reply(result === 'created' ? 201 : 200, result);
}
