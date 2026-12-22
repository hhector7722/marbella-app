import { canAccessCameras, canAccessEyeToyLive } from '@/lib/cameras/access';
import { createClient } from '@/utils/supabase/server';

export const dynamic = 'force-dynamic';
const origin = 'https://video.barlamarbella.com';
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };

function denied(status: number) {
  return new Response(null, { status, headers });
}

export async function GET(request: Request) {
  const values = new URL(request.url).searchParams.getAll('camera');
  const camera = values.length === 1 ? values[0] : null;
  if (camera !== 'reolink' && camera !== 'eyetoy') return denied(404);
  if (process.env.VERCEL_ENV !== 'production' || process.env.CAMERA_PRIVATE_LIVE_ENABLED === 'false') return denied(503);
  if (camera === 'eyetoy' && process.env.CAMERA_EYETOY_LIVE_ENABLED === 'false') return denied(404);

  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user?.email_confirmed_at || !(await canAccessCameras(supabase, user.id))) return denied(403);
    if (camera === 'eyetoy' && !(await canAccessEyeToyLive(supabase))) return denied(403);

    // Relay only the session token already verified above; never include it in a browser response.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token || session.user.id !== user.id) return denied(403);

    const upstream = await fetch(origin + '/api/camera-lease', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: { Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ camera }),
    });
    if (!upstream.ok) return denied(upstream.status === 401 || upstream.status === 403 ? 403 : 502);
    const result = await upstream.json();
    if (typeof result?.url !== 'string' || result.url.length > 1024) return denied(502);
    const url = new URL(result.url);
    const lease = url.searchParams.get('lease');
    if (url.origin !== origin || url.username || url.password || url.hash ||
        url.pathname !== '/api/camera-live' ||
        url.searchParams.get('camera') !== camera || !lease || !/^[A-Za-z0-9_-]{20,256}$/.test(lease) ||
        [...url.searchParams.keys()].length !== 2 ||
        url.searchParams.getAll('camera').length !== 1 || url.searchParams.getAll('lease').length !== 1) return denied(502);
    if (new URL(request.url).searchParams.get('format') === 'lease') {
      return Response.json({ url: url.href }, { headers });
    }
    return new Response(null, { status: 307, headers: { ...headers, Location: url.href } });
  } catch {
    return denied(502);
  }
}
