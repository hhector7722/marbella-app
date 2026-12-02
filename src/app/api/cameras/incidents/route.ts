import {
  cameraIncidentStorage, canReadCameraIncidents, isIncidentId, isIncidentWeek, privateCameraHeaders,
} from '@/lib/cameras/incidents';

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: privateCameraHeaders });
}

export async function GET(request: Request) {
  if (!(await canReadCameraIncidents())) return json({}, 403);

  const params = new URL(request.url).searchParams;
  const week = params.get('week');
  const storage = cameraIncidentStorage();

  if (week === null) {
    const page = Number(params.get('page') ?? '0');
    if (!Number.isSafeInteger(page) || page < 0 || page > 1000) return json({}, 400);
    const pageSize = 12;
    const { data, error } = await storage.list('', {
      limit: pageSize,
      offset: page * pageSize,
      sortBy: { column: 'name', order: 'desc' },
    });
    if (error) return json({}, 503);
    return json({
      weeks: data.filter((entry) => entry.id === null && isIncidentWeek(entry.name)).map((entry) => entry.name),
      hasMore: data.length === pageSize,
    });
  }

  if (!isIncidentWeek(week)) return json({}, 400);

  const { data, error } = await storage.download(`${week}/incidents.json`);
  if (error) return json({}, 503);

  const raw: unknown = await data.text().then(JSON.parse).catch(() => null);
  if (!Array.isArray(raw)) return json({}, 503);

  const incidents = raw
    .filter((entry) => entry && typeof entry.id === 'string' && isIncidentId(entry.id) &&
      typeof entry.title === 'string' && entry.title.trim() &&
      entry.title.trim().toLowerCase() !== 'no registrado' &&
      typeof entry.occurredAt === 'string' && Number.isFinite(Date.parse(entry.occurredAt)))
    .map(({ id, title, occurredAt, hasClip }) => ({ id, title, occurredAt, hasClip: hasClip === true }))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

  return json({ incidents });
}
