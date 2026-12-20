import { readFile, stat } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { AUDIT_BUCKET, isAuditDay, MAX_REPORT_BYTES, REPORT_FOLDER } from '../src/lib/audit/archive.ts';

const [day, filename, ...extra] = process.argv.slice(2);
if (!isAuditDay(day) || !filename || extra.length) {
  throw new Error('Uso: node scripts/archive-daily-audit.ts AAAA-MM-DD /ruta/al/informe.png');
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key || new URL(url).protocol !== 'https:') throw new Error('Configura el cliente autenticado de Supabase.');
const info = await stat(filename);
if (!info.isFile() || info.size < 8 || info.size > MAX_REPORT_BYTES) throw new Error('Tamaño de informe inválido.');
const image = await readFile(filename);
if (image.length !== info.size || !image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
  throw new Error('El informe no es un PNG válido.');
}
const storage = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
}).storage.from(AUDIT_BUCKET);
const { error } = await storage.upload(`${REPORT_FOLDER}/${day}.png`, image, {
  contentType: 'image/png', upsert: true, cacheControl: '0',
});
if (error) throw new Error('No se pudo guardar el informe en el archivo privado.');
console.log(`Informe archivado: ${day} (${image.length} bytes)`);
