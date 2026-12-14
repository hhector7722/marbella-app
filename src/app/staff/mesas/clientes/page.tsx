import { BdpSessionRetry } from '../BdpSessionRetry'
import { resolveSessionUser } from '@/lib/auth/resolve-session-user'
import { bdpEntryAfterFailedAuth } from '@/lib/staff/bdp-access-policy'
import { redirect } from 'next/navigation'
import { BdpHabitualesPantalla } from '@/components/staff/BdpHabitualesPreview'
import { resolveBdpAccess } from '@/lib/staff/bdp-access-server'
import { habitualProductionEnabled } from '@/lib/staff/bdp-habitual-pilot'
import { createClient } from '@/utils/supabase/server'

export const dynamic = 'force-dynamic'

export default async function ClientesBdpPreviewPage() {
  const access = await resolveBdpAccess(await createClient())
  if (!access.user) {
    // The cookie is only a navigation hint. It never allows rendering the floorplan.
    if (bdpEntryAfterFailedAuth(Boolean(await resolveSessionUser()), access.authRetryable) === 'retry') {
      return <BdpSessionRetry automatic={access.authRetryable}/>
    }
    redirect('/login')
  }
  // La interfaz de prueba es deliberadamente privada y no concede acceso BDP.
  if (!access.owner) redirect('/staff/mesas')
  return <BdpHabitualesPantalla piloto={habitualProductionEnabled(process.env.BDP_HABITUALES_PILOT, process.env.VERCEL_ENV)} />
}
