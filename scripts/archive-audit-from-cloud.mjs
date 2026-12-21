import { createHash, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const [day, filename] = process.argv.slice(2);
const keyPath = process.env.AUDIT_ARCHIVE_SIGNING_KEY_FILE;
if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !filename ||
    !keyPath) {
  throw new Error('Falta fecha, archivo PNG o la credencial restringida');
}
const png = await readFile(filename);
if (png.length < 33 || png.length > 4 * 1024 * 1024 ||
    !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
  throw new Error('PNG inválido o demasiado grande');
}
const key = await readFile(keyPath);
const timestamp = String(Math.floor(Date.now() / 1000));
const digest = createHash('sha256').update(png).digest('hex');
const signature = sign(null, Buffer.from(`marbella-audit-v1\n${day}\n${timestamp}\n${digest}`), key).toString('hex');
const response = await fetch('https://marbella-app.vercel.app/api/master/auditoria/archivar?dia=' + day, {
  method: 'POST', headers: { 'x-audit-time': timestamp, 'x-audit-sha256': digest, 'x-audit-signature': signature, 'Content-Type': 'image/png' },
  body: png, signal: AbortSignal.timeout(60000), redirect: 'error',
});
const result = await response.json().catch(() => null);
if (!((response.status === 201 && result?.result === 'created') ||
      (response.status === 200 && result?.result === 'existing'))) {
  throw new Error('No se confirmó el archivo: HTTP ' + response.status);
}
console.log('Archivo verificado para', day, '·', png.length, 'bytes');
