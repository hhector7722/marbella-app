// Short-lived, signed display of an already archived private audit image.
const ORIGIN = 'https://feqjbwxkelpgzsdiphei.supabase.co';
const PUBLIC_SPKI = 'MCowBQYDK2VwAyEAuesdCvjkGJVAQn900VTjggITPSGoRwBXfa/xuOlscaI=';
const enc = new TextEncoder();
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' });
const shift = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const fail = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
const unbase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const unhex = (s: string) => Uint8Array.from(s.match(/.{2}/g) ?? [], x => parseInt(x, 16));

Deno.serve(async req => {
  if (req.method !== 'GET') return fail(405);
  const params = new URL(req.url).searchParams;
  const day = params.get('dia') ?? '';
  const stamp = params.get('t') ?? '';
  const signature = params.get('s') ?? '';
  const yesterday = shift(dayFormat.format(new Date()), -1);
  if (params.size !== 3 || params.getAll('dia').length !== 1 || params.getAll('t').length !== 1 ||
      params.getAll('s').length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      day > yesterday || day < shift(yesterday, -2) || !/^\d{10}$/.test(stamp) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(stamp)) > 600 || !/^[a-f0-9]{128}$/.test(signature)) return fail(403);
  try {
    const key = await crypto.subtle.importKey('spki', unbase64(PUBLIC_SPKI), { name: 'Ed25519' }, false, ['verify']);
    const verified = await crypto.subtle.verify('Ed25519', key, unhex(signature), enc.encode(`marbella-audit-image-v1\n${day}\n${stamp}`));
    if (!verified) return fail(403);
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!serviceKey || Deno.env.get('SUPABASE_URL') !== ORIGIN) return fail(503);
    const response = await fetch(`${ORIGIN}/storage/v1/object/owner-daily-audits/informes/${day}.png`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return fail(404);
    const image = new Uint8Array(await response.arrayBuffer());
    if (image.length < 33 || image.length > 4 * 1024 * 1024 ||
        ![137, 80, 78, 71, 13, 10, 26, 10].every((x, i) => image[i] === x)) return fail(503);
    return new Response(image, { status: 200, headers: {
      'Content-Type': 'image/png', 'Content-Length': String(image.length),
      'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="marbella-auditoria-${day}.png"`,
    } });
  } catch { return fail(503); }
});
