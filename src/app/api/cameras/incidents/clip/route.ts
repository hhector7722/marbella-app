import {
  cameraIncidentStorage, canReadCameraIncidents, isIncidentId, isIncidentWeek, privateCameraHeaders,
} from '@/lib/cameras/incidents';

export async function GET(request: Request) {
  const headers = new Headers(privateCameraHeaders);
  if (!(await canReadCameraIncidents())) return new Response(null, { status: 403, headers });

  const params = new URL(request.url).searchParams;
  const week = params.get('week') ?? '';
  const id = params.get('id') ?? '';
  if (!isIncidentWeek(week) || !isIncidentId(id)) {
    return new Response(null, { status: 400, headers });
  }

  const { data, error } = await cameraIncidentStorage().createSignedUrl(`${week}/${id}.mp4`, 60);
  if (error) return new Response(null, { status: 404, headers });

  const range = request.headers.get('range');
  const upstream = await fetch(data.signedUrl, {
    headers: range ? { Range: range } : undefined,
    cache: 'no-store',
    signal: request.signal,
  }).catch(() => null);

  if (!upstream || (!upstream.ok && upstream.status !== 416)) {
    return new Response(null, { status: 502, headers });
  }

  headers.set('Content-Type', 'video/mp4');
  headers.set('X-Content-Type-Options', 'nosniff');
  for (const name of ['accept-ranges', 'content-length', 'content-range']) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }

  return new Response(upstream.body, { status: upstream.status, headers });
}
