import 'server-only';

import { createClient as createAdminClient } from '@supabase/supabase-js';
import { canReadCameraIncidents } from '@/lib/cameras/incidents';
import { AUDIT_BUCKET, auditDayFromName, isAuditDay, REPORT_FOLDER } from './archive';

import { parseRecordingSummary, RECORDINGS_BUCKET, RECORDINGS_CLIP_BUCKET, MAX_RECORDING_CLIP } from './recording-summary';

/** Reutiliza la comprobación de cuenta real y el bloqueo de Ver como. */
export const canReadAudit = canReadCameraIncidents;

function auditStorage(bucket: string = AUDIT_BUCKET) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createAdminClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).storage.from(bucket);
}

export async function listAuditArchive(): Promise<{ days: string[]; unavailable: boolean }> {
  const storage = auditStorage();
  if (!storage) return { days: [], unavailable: true };
  const { data, error } = await storage.list(REPORT_FOLDER, {
    limit: 90, sortBy: { column: 'name', order: 'desc' },
  });
  return error
    ? { days: [], unavailable: true }
    : { days: (data ?? []).flatMap(({ name }) => auditDayFromName(name) ?? []), unavailable: false };
}

export async function archivedAuditExists(day: string) {
  const { data, error } = await auditStorage()?.list(REPORT_FOLDER, {
    limit: 10, search: day + '.png',
  }) ?? {};
  return !error && (data ?? []).some((file) => file.name === day + '.png');
}

export async function downloadAuditReport(day: string) {
  const storage = auditStorage();
  if (!storage) return null;
  return storage.download(REPORT_FOLDER + '/' + day + '.png');
}


export async function readRecordingSummary(day: string) {
  if (!isAuditDay(day)) return null;
  const result = await auditStorage(RECORDINGS_BUCKET)?.download(day + '.json');
  if (!result?.data || result.error || result.data.size > 4096) return null;
  try {
    return parseRecordingSummary(JSON.parse(await result.data.text()), day);
  } catch {
    return null;
  }
}

export async function insertAuditReport(day: string, png: Buffer) {
  if (!isAuditDay(day)) return 'error';
  const storage = auditStorage();
  if (!storage) return 'error';
  const key = REPORT_FOLDER + '/' + day + '.png';
  const { error } = await storage.upload(key, png, { contentType: 'image/png', upsert: false });
  // Verify original bytes. Retries with the same image are safe; never overwrite another image.
  const stored = await storage.download(key);
  if (!stored.data || stored.error) return 'error';
  if (!png.equals(Buffer.from(await stored.data.arrayBuffer()))) return 'conflict';
  return error ? 'existing' : 'created';
}


export async function downloadAuditRecordingClip(day: string, id: string) {
  if (!isAuditDay(day) || !/^[a-f0-9]{16}$/.test(id)) return null;
  const summary = await readRecordingSummary(day);
  if (!summary?.scan?.cuts.some((item) => item.id === id)) return null;
  const result = await auditStorage(RECORDINGS_CLIP_BUCKET)?.download(day + '/' + id + '.mp4');
  if (!result?.data || result.error || result.data.size > MAX_RECORDING_CLIP) return null;
  return new Uint8Array(await result.data.arrayBuffer());
}
