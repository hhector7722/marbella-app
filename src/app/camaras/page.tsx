import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { resolveSessionUser } from '@/lib/auth/resolve-session-user';
import { canAccessCameras, canAccessEyeToyLive } from '@/lib/cameras/access';
import { isMasterDashboardUser } from '@/lib/master-dashboard';
import { canReadCameraIncidents, isCameraIncidentOwner } from '@/lib/cameras/incidents';
import CameraIncidents from './CameraIncidents';
import CameraLive from './CameraLive';
import CameraRecordsButton from './CameraRecordsButton';
import CameraViewerPresence from './CameraViewerPresence';

export const dynamic = 'force-dynamic';

export default async function CamerasPage() {
  const supabase = await createClient();
  const user = await resolveSessionUser(supabase);

  if (!user) redirect('/login');

  const allowed = await canAccessCameras(supabase, user.id);
  if (!allowed) redirect('/dashboard');

  const canSeeIncidents = isCameraIncidentOwner(user.email) && await canReadCameraIncidents();
  // This flag is enabled only after the access-controlled same-origin EyeToy route is verified.
  const showEyeToy = process.env.VERCEL_ENV === 'production' && process.env.CAMERA_PRIVATE_LIVE_ENABLED !== 'false' && process.env.CAMERA_EYETOY_LIVE_ENABLED !== 'false' && await canAccessEyeToyLive(supabase);
  const canSeeRecords = isMasterDashboardUser(user.email);

  return (
    <div className="relative min-h-screen px-2 pb-4 pt-header-safe md:px-3">
      <CameraViewerPresence />
      <main aria-label="Cámaras en directo" className="space-y-ds-4">
        {process.env.VERCEL_ENV === 'production' && process.env.CAMERA_PRIVATE_LIVE_ENABLED !== 'false' ? <CameraLive name="Reolink" streamBase="/api/cameras/live?camera=reolink" recordsButton={canSeeRecords ? <CameraRecordsButton /> : null} /> : <p>Directo no disponible.</p>}
        {showEyeToy && <CameraLive name="EyeToy" streamBase="/api/cameras/live?camera=eyetoy" aspectRatio="4 / 3" fit="contain" />}
        {canSeeIncidents && <CameraIncidents />}
      </main>
    </div>
  );
}
