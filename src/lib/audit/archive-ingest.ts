import { createHash, createPublicKey, verify } from 'node:crypto';
import { isAuditDay } from './archive';

export const MAX_ARCHIVE_UPLOAD = 4 * 1024 * 1024;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

const signedMessage = (day: string, timestamp: string, digest: string) =>
  Buffer.from(`marbella-audit-v1\n${day}\n${timestamp}\n${digest}`, 'utf8');

export function verifyAuditWriter(
  headers: Headers, day: string, publicKeyBase64: string | undefined, now = Date.now(),
) {
  const timestamp = headers.get('x-audit-time') ?? '';
  const digest = headers.get('x-audit-sha256') ?? '';
  const signature = headers.get('x-audit-signature') ?? '';
  if (!publicKeyBase64 || !/^\d{10}$/.test(timestamp) ||
      Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300 ||
      !/^[a-f0-9]{64}$/.test(digest) || !/^[a-f0-9]{128}$/.test(signature)) return null;
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519') return null;
    return verify(null, signedMessage(day, timestamp, digest), key, Buffer.from(signature, 'hex'))
      ? digest : null;
  } catch {
    return null;
  }
}

export function matchesAuditDigest(bytes: Uint8Array, digest: string) {
  return createHash('sha256').update(bytes).digest('hex') === digest;
}

export function acceptsAuditUploadDay(day: string, now = new Date()) {
  if (!isAuditDay(day)) return false;
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);
  const ageDays = (Date.parse(local) - Date.parse(day)) / 86_400_000;
  return ageDays >= 1 && ageDays <= 3;
}

export function hasAuditPngHeader(bytes: Uint8Array) {
  return bytes.length >= 33 && signature.every((v, i) => bytes[i] === v)
    && bytes[12] === 73 && bytes[13] === 72 && bytes[14] === 68 && bytes[15] === 82;
}
