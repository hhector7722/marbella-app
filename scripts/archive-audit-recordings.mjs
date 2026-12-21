// Sends only aggregate review metadata and selected short, silent excerpts to private buckets.
import { readFile, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const day = process.argv[2] ?? '';
if (!/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
  throw new Error('Fecha inválida');
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (url !== 'https://feqjbwxkelpgzsdiphei.supabase.co' || !key) {
  throw new Error('Credenciales no configuradas para el proyecto correcto');
}
const root = join(homedir(), '.local/share/MarbellaOpsAudit');
const file = join(root, 'informes/dias', day + '.json');
const local = JSON.parse(await readFile(file, 'utf8'));
const { dia: date, indexados_localmente: indexed, analizados: analyzed, errores: errors } = local;
if (date !== day || ![indexed, analyzed, errors].every(
  (n) => Number.isSafeInteger(n) && n >= 0 && n <= 100000,
) || analyzed > indexed) throw new Error('Resumen local inválido');

const base = url + '/storage/v1/object/';
const auth = { apikey: key, Authorization: 'Bearer ' + key };
async function writeVerified(path, body, mime, upsert) {
  const put = await fetch(base + path, { method: 'POST', headers: {
    ...auth, 'Content-Type': mime, 'x-upsert': String(upsert),
  }, body, signal: AbortSignal.timeout(20000), redirect: 'error' });
  if (!put.ok && (upsert || ![400, 409].includes(put.status))) {
    throw new Error('No se guardó el objeto: HTTP ' + put.status);
  }
  const check = await fetch(base + 'authenticated/' + path, {
    headers: auth, signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!check.ok || !Buffer.from(body).equals(Buffer.from(await check.arrayBuffer()))) {
    throw new Error('No se verificó la copia guardada');
  }
}

let scan;
try {
  const path = join(root, 'informes/deteccion', day + '.json');
  const x = JSON.parse(await readFile(path, 'utf8'));
  if (x.day !== day || typeof x.reviewed_seconds !== 'number' || typeof x.window_seconds !== 'number' ||
      !Array.isArray(x.candidates)) throw new Error('Resultado local inválido');
  scan = {
    day, status: x.status, reviewed_seconds: x.reviewed_seconds, window_seconds: x.window_seconds,
    candidates: [],
  };
  const time = (v) => typeof v === 'string' && v.slice(0, 10) === day &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d[+]0[12]:00$/.test(v);
  for (const { id, franja, inicio, fin, segundos, muestra_inicio } of x.candidates.slice(0, 4)) {
    if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id) ||
        !['Apertura', 'Servicio', 'Cierre'].includes(franja) || !time(inicio) || !time(fin) ||
        !time(muestra_inicio) || !Number.isSafeInteger(segundos) ||
        segundos < (franja === 'Servicio' ? 600 : 300) ||
        segundos > x.reviewed_seconds || Date.parse(fin) - Date.parse(inicio) < segundos * 1000 ||
        muestra_inicio < inicio || muestra_inicio >= fin) continue;
    const source = join(root, 'piloto-huecos/clips', day, id + '.mp4');
    const info = await lstat(source);
    if (!info.isFile() || info.size < 12 || info.size > 2 * 1024 * 1024) continue;
    const f = await readFile(source);
    if (f.length !== info.size || f.toString('ascii', 4, 8) !== 'ftyp') continue;
    await writeVerified('owner-audit-clips/' + day + '/' + id + '.mp4', f, 'video/mp4', false);
    scan.candidates.push({ id, franja, inicio, fin, segundos, muestra_inicio });
  }
} catch (error) {
  if (error.code !== 'ENOENT' || scan) throw error;
}
const body = JSON.stringify({ date, indexed, analyzed, errors, scan });
if (Buffer.byteLength(body) > 4096) throw new Error('Resumen demasiado grande');
await writeVerified('owner-audit-recordings/' + day + '.json', body, 'application/json', true);
console.log('Resumen privado de grabaciones verificado:', day);
