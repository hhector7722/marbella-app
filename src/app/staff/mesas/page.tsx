import { BdpSessionRetry } from './BdpSessionRetry'
import { resolveSessionUser } from '@/lib/auth/resolve-session-user'
import { bdpEntryAfterFailedAuth } from '@/lib/staff/bdp-access-policy'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { StaffFloorplanEditor } from '@/components/staff/StaffFloorplanEditor'
import { habitualProductionEnabled } from '@/lib/staff/bdp-habitual-pilot'
import { resolveBdpAccess } from '@/lib/staff/bdp-access-server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import type { FloorplanRecord } from '@/lib/staff/floorplan'

export const dynamic = 'force-dynamic'

export default async function StaffMesasPage() {
  const supabase = await createClient()
  const access = await resolveBdpAccess(supabase)
  if (!access.user) {
    // The cookie is only a navigation hint. It never allows rendering the floorplan.
    if (bdpEntryAfterFailedAuth(Boolean(await resolveSessionUser()), access.authRetryable) === 'retry') {
      return <BdpSessionRetry automatic={access.authRetryable}/>
    }
    redirect('/login')
  }
  // Los trabajadores reciben solo el plano publicado; las RLS de edición no cambian.
  const reader = access.owner ? supabase : createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
  const { data: floorplan, error: layoutError } = await reader
    .from('staff_floorplans')
    .select('id, draft, published, revision, updated_at')
    .eq('id', 'principal')
    .maybeSingle()

  if (layoutError || !floorplan || (!access.owner && !floorplan.published)) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold">Plano de mesas</h1>
          <p className="mt-2 text-sm text-slate-600">
            No se ha podido cargar la configuración del plano. No se enviará ninguna operación a BDP.
          </p>
          <a href="/staff/dashboard" className="mt-4 inline-block text-sm font-semibold text-[#1f627f]">Volver a inicio</a>
        </div>
      </main>
    )
  }

  const canEdit = access.owner
  const record = canEdit ? floorplan : { ...floorplan, draft: floorplan.published }
  return (
    <StaffFloorplanEditor
      key={floorplan.revision}
      record={record as unknown as FloorplanRecord}
      canEdit={canEdit}
      canOperate={access.reason===null}
      canOpenClientes={access.owner && habitualProductionEnabled(process.env.BDP_HABITUALES_PILOT, process.env.VERCEL_ENV)}
      storageScope={canEdit ? null : access.user.id}
    />
  )
}
