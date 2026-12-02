import { cookies } from 'next/headers';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { MASTER_VIEW_AS_COOKIE } from '@/lib/master-view-as';
import { createClient } from '@/utils/supabase/server';

const INCIDENT_OWNER_EMAIL = 'hhector7722@gmail.com';

export function isCameraIncidentOwner(email?: string | null) {
  return email?.trim().toLowerCase() === INCIDENT_OWNER_EMAIL;
}

export async function canReadCameraIncidents() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user || !isCameraIncidentOwner(user.email)) return false;

  const viewAs = (await cookies()).get(MASTER_VIEW_AS_COOKIE)?.value.trim();
  return !viewAs || viewAs === user.id;
}

export function cameraIncidentStorage() {
  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
  return admin.storage.from('camera-incidents');
}

export const privateCameraHeaders = { 'Cache-Control': 'private, no-store' };

export function isIncidentWeek(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const monday = new Date(value + 'T12:00:00Z');
  return Number.isFinite(monday.getTime()) &&
    monday.toISOString().slice(0, 10) === value && monday.getUTCDay() === 1;
}

export function isIncidentId(value: string) {
  return /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}
