import 'server-only';

import { createClient as createAdminClient } from '@supabase/supabase-js';
import { canReadCameraIncidents } from '@/lib/cameras/incidents';
import { AUDIT_BUCKET, auditDayFromName, REPORT_FOLDER } from './archive';

/** Reutiliza la comprobación de cuenta real y el bloqueo de Ver como. */
export const canReadAudit = canReadCameraIncidents;

function auditStorage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createAdminClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).storage.from(AUDIT_BUCKET);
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
