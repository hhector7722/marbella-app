import { createPublicKey, verify } from 'node:crypto';
import { isAuditDay } from './archive';

export function acceptsAuditDataDay(day: string, now = new Date()) {
  if (!isAuditDay(day)) return false;
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);
  return Date.parse(local) - Date.parse(day) === 86_400_000;
}

/** Same scope and signing protocol as the private daily data feed. */
export function verifyAuditDataRequest(
  headers: Headers, day: string, publicKeyBase64: string | undefined, now = Date.now(),
): boolean {
  const timestamp = headers.get('x-audit-time') ?? '';
  const signature = headers.get('x-audit-signature') ?? '';
  if (!publicKeyBase64 || !acceptsAuditDataDay(day, new Date(now)) ||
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
