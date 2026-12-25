import { createPublicKey, verify } from 'node:crypto';
import { isAuditDay } from './archive.ts';

export function acceptsAuditDataDay(day: string, now = new Date(), maxAge = 1) {
  if (!isAuditDay(day)) return false;
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);
  const age = (Date.parse(local) - Date.parse(day)) / 86_400_000;
  return Number.isInteger(age) && age >= 1 && age <= maxAge;
}

/** Same scope and signing protocol as the private daily data feed. */
export function verifyAuditDataRequest(
  headers: Headers, day: string, publicKeyBase64: string | undefined, now = Date.now(), maxAge = 1,
): boolean {
  const timestamp = headers.get('x-audit-time') ?? '';
  const signature = headers.get('x-audit-signature') ?? '';
  if (!publicKeyBase64 || !acceptsAuditDataDay(day, new Date(now), maxAge) ||
      !/^\d{10}$/.test(timestamp) || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 180 ||
      !/^[a-f0-9]{128}$/.test(signature)) return false;
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' &&
      verify(null, Buffer.from(['marbella-audit-data-v1', day, timestamp].join('\n')), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

/** Public key of the permanent Marbella audit server, already trusted by the
 * private Supabase feed. The previous key retains its one-day scope. */
export const AUDIT_SERVER_PUBLIC_SPKI = 'MCowBQYDK2VwAyEAuesdCvjkGJVAQn900VTjggITPSGoRwBXfa/xuOlscaI=';
export const AUDIT_SERVER_DATA_DAYS = 3;

export function verifyAuditLaborRequest(
  headers: Headers, day: string, legacyKey: string | undefined, now = Date.now(),
): boolean {
  return verifyAuditDataRequest(headers, day, legacyKey, now) ||
    verifyAuditDataRequest(headers, day, AUDIT_SERVER_PUBLIC_SPKI, now, AUDIT_SERVER_DATA_DAYS);
}
