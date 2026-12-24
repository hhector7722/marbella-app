// Private, idempotent audit PNG archive. The caller holds only an Ed25519 key
// scoped to this endpoint; the Supabase service key never leaves the function.
const ORIGIN = 'https://feqjbwxkelpgzsdiphei.supabase.co';
const PUBLIC_SPKI = 'MCowBQYDK2VwAyEAuesdCvjkGJVAQn900VTjggITPSGoRwBXfa/xuOlscaI=';
const BUCKET = 'owner-daily-audits';
const MAX_BYTES = 4 * 1024 * 1024;
const enc = new TextEncoder();
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' });
const dayShift = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const reply = (status: number, result: string, extra = {}) => new Response(JSON.stringify({ result, ...extra }), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
});
const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const fromHex = (s: string) => Uint8Array.from(s.match(/.{2}/g) ?? [], x => parseInt(x, 16));
const toHex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

async function authorized(req: Request, day: string, now: Date): Promise<string | null> {
  const time = req.headers.get('x-audit-time') ?? '';
  const digest = req.headers.get('x-audit-sha256') ?? '';
  const signature = req.headers.get('x-audit-signature') ?? '';
  if (!/^\d{10}$/.test(time) || Math.abs(Math.floor(now.getTime() / 1000) - Number(time)) > 180 ||
      !/^[a-f0-9]{64}$/.test(digest) || !/^[a-f0-9]{128}$/.test(signature)) return null;
  try {
    const key = await crypto.subtle.importKey('spki', fromBase64(PUBLIC_SPKI), { name: 'Ed25519' }, false, ['verify']);
    const message = enc.encode(`marbella-audit-v1\n${day}\n${time}\n${digest}`);
    return await crypto.subtle.verify('Ed25519', key, fromHex(signature), message) ? digest : null;
  } catch { return null; }
}

function validPng(b: Uint8Array): boolean {
  if (b.length < 33 || b.length > MAX_BYTES) return false;
  const magic = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!magic.every((x, i) => b[i] === x) || String.fromCharCode(...b.slice(12, 16)) !== 'IHDR') return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return view.getUint32(16) === 1240 && view.getUint32(20) === 1754;
}

Deno.serve(async req => {
  if (req.method !== 'POST') return reply(405, 'method-not-allowed');
  const params = new URL(req.url).searchParams;
  const day = params.get('dia') ?? '';
  const yesterday = dayShift(dayFormat.format(new Date()), -1);
  if (params.size !== 1 || params.getAll('dia').length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      day > yesterday || day < dayShift(yesterday, -2)) return reply(400, 'invalid-day');
  const digest = await authorized(req, day, new Date());
  if (!digest) return reply(403, 'not-authorized');
  if (req.headers.get('content-type') !== 'image/png') return reply(415, 'png-required');
  const length = Number(req.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length < 33 || length > MAX_BYTES) return reply(413, 'invalid-size');
  const png = new Uint8Array(await req.arrayBuffer());
  if (png.length !== length || !validPng(png) || toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', png))) !== digest)
    return reply(400, 'invalid-png');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey || Deno.env.get('SUPABASE_URL') !== ORIGIN) return reply(503, 'storage-unavailable');
  const url = `${ORIGIN}/storage/v1/object/${BUCKET}/informes/${day}.png`;
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const readBack = async () => {
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
    if (response.status === 404) return null;
    if (response.status === 400) {
      const error = await response.json().catch(() => null);
      if (error?.statusCode === '404' && error?.error === 'not_found') return null;
    }
    if (!response.ok) throw Error('download');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw Error('size');
    return bytes;
  };
  try {
    const current = await readBack();
    if (current) {
      const currentDigest = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', current)));
      return currentDigest === digest ? reply(200, 'existing', { day, sha256: digest, bytes: png.length }) : reply(409, 'different-report-exists');
    }
    const uploaded = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
      body: png, redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!uploaded.ok) {
      const raced = await readBack();
      if (raced) {
        const raceDigest = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', raced)));
        return raceDigest === digest ? reply(200, 'existing', { day, sha256: digest, bytes: png.length }) : reply(409, 'different-report-exists');
      }
      return reply(503, 'storage-unavailable');
    }
    const saved = await readBack();
    if (!saved || saved.length !== png.length || toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', saved))) !== digest)
      return reply(503, 'storage-unverified');
    return reply(201, 'created', { day, sha256: digest, bytes: png.length });
  } catch { return reply(503, 'storage-unavailable'); }
});
