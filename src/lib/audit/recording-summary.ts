import { isAuditDay } from './archive';

export const RECORDINGS_BUCKET = 'owner-audit-recordings';
export const RECORDINGS_CLIP_BUCKET = 'owner-audit-clips';
export const MAX_RECORDING_CLIP = 2 * 1024 * 1024;

export function parseRecordingSummary(value: unknown, day: string) {
  if (!isAuditDay(day) || !value || typeof value !== 'object') return null;
  const { date, indexed, analyzed, errors, scan } = value as Record<string, unknown>;
  if (date !== day || typeof indexed !== 'number' || typeof analyzed !== 'number' ||
      typeof errors !== 'number' || ![indexed, analyzed, errors].every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000,
      ) || analyzed > indexed) return null;
  return { indexed, analyzed, errors, scan: parseRecordingScan(scan, day) };
}

const windowNames = ['Apertura', 'Servicio', 'Cierre'] as const;
type WindowName = typeof windowNames[number];
type Candidate = { id: string; phase: WindowName; start: string; seconds: number; seek: string };

export function parseRecordingScan(value: unknown, day: string) {
  if (!value || typeof value !== 'object') return null;
  const { day: date, status, reviewed_seconds: reviewed, window_seconds: window, candidates } =
    value as Record<string, unknown>;
  if (date !== day || !['ok', 'partial', 'no-clock', 'unavailable'].includes(String(status)) ||
      typeof reviewed !== 'number' || typeof window !== 'number' ||
      !Number.isFinite(reviewed) || !Number.isFinite(window) || reviewed < 0 ||
      window < reviewed || window > 90000 || !Array.isArray(candidates) || candidates.length > 10) return null;
  const time = (stamp: unknown) =>
    typeof stamp === 'string' && stamp.slice(0, 10) === day &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d[+]0[12]:00$/.test(stamp) ? stamp.slice(11, 19) : null;
  const cuts: Candidate[] = candidates.flatMap((item): Candidate[] => {
    if (!item || typeof item !== 'object') return [];
    const { franja, inicio, fin, segundos, muestra_inicio, id } = item;
    if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) return [];
    if (!(windowNames as readonly unknown[]).includes(franja)) return [];
    const start = time(inicio), end = time(fin), seek = time(muestra_inicio);
    if (!start || !end || !seek || end <= start || seek < start || seek >= end ||
        !Number.isSafeInteger(segundos) || segundos < (franja === 'Servicio' ? 600 : 300) ||
        segundos > reviewed || Date.parse(fin) - Date.parse(inicio) < segundos * 1000) return [];
    return [{ id, phase: franja, start, seek, seconds: segundos }];
  });
  return { reviewed, window, status: String(status), cuts: reviewed > 0 ? cuts : [] };
}
