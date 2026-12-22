import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { acceptsAuditDataDay, verifyAuditDataRequest } from './data-signature.ts';

test('daily data signature grants only the previous Madrid civil day and expires', () => {
  const now = Date.parse('2026-12-22T00:01:00+01:00');
  const day = '2026-12-21';
  const timestamp = String(Math.floor(now / 1000));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const signature = sign(null, Buffer.from(['marbella-audit-data-v1', day, timestamp].join('\n')), privateKey).toString('hex');
  const headers = new Headers({ 'x-audit-time': timestamp, 'x-audit-signature': signature });
  assert.equal(acceptsAuditDataDay(day, new Date(now)), true);
  assert.equal(acceptsAuditDataDay('2026-12-20', new Date(now)), false);
  assert.equal(verifyAuditDataRequest(headers, day, spki, now), true);
  assert.equal(verifyAuditDataRequest(headers, '2026-12-20', spki, now), false);
  assert.equal(verifyAuditDataRequest(headers, day, spki, now + 181_000), false);
  assert.equal(verifyAuditDataRequest(new Headers(), day, spki, now), false);
  assert.equal(verifyAuditDataRequest(headers, day, undefined, now), false);
});
