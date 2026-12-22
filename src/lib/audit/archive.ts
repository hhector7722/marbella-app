export const AUDIT_BUCKET = 'owner-daily-audits';
export const REPORT_FOLDER = 'informes';
export const MAX_REPORT_BYTES = 8 * 1024 * 1024;

export function isAuditDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return value >= '2000-01-01' && Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

export function auditDayFromName(name: string) {
  if (!name.endsWith('.png')) return null;
  const day = name.slice(0, -4);
  return isAuditDay(day) ? day : null;
}

export function auditTab(value: unknown) {
  return value === 'grabaciones' ? 'grabaciones' : 'diaria';
}

export function privateAuditViewer(raw?: string, day?: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const cgnat = /^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(url.hostname);
    const privateAddress = cgnat && +cgnat[1] >= 64 && +cgnat[1] <= 127;
    const tailnetHost = url.hostname.endsWith('.ts.net');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        (!privateAddress && !tailnetHost)) return null;
    if (isAuditDay(day)) {
      url.searchParams.set('mode', 'full');
      url.searchParams.set('day', day);
    }
    return url.href;
  } catch {
    return null;
  }
}

/** Días civiles de lunes a hoy, sin incluir fechas futuras. Recibe hoy en Madrid. */
export function auditWeekDays(today: string): string[] {
  if (!isAuditDay(today)) return [];
  const date = new Date(today + 'T12:00:00Z');
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return Array.from({ length: offset + 1 }, (_, index) => {
    const day = new Date(date);
    day.setUTCDate(day.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
}
