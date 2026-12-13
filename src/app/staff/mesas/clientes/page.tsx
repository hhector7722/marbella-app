import { redirect } from 'next/navigation'
import { BdpHabitualesPantalla } from '@/components/staff/BdpHabitualesPreview'
import { resolveBdpAccess } from '@/lib/staff/bdp-access-server'
import { habitualProductionEnabled } from '@/lib/staff/bdp-habitual-pilot'
import { createClient } from '@/utils/supabase/server'

export const dynamic = 'force-dynamic'

export default async function ClientesBdpPreviewPage() {
  const access = await resolveBdpAccess(await createClient())
  if (!access.user) redirect('/login')
  // La interfaz de prueba es deliberadamente privada y no concede acceso BDP.
  if (!access.owner) redirect('/staff/mesas')
  return <BdpHabitualesPantalla piloto={habitualProductionEnabled(process.env.BDP_HABITUALES_PILOT, process.env.VERCEL_ENV)} />
}
