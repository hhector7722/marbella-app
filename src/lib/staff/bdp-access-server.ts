import 'server-only'
import { createClient } from '@/utils/supabase/server'
import { isMasterDashboardUser } from '@/lib/master-dashboard'
import { formatYmdInMadrid, madridDayUtcRangeIso } from '@/lib/madrid-date-bounds'
import { bdpAccessReason, type BdpAccessReason } from './bdp-access-policy'

/** El permiso se deduce del fichaje real; nunca se concede por un estado local o un enlace. */
export async function resolveBdpAccess(supabase: Awaited<ReturnType<typeof createClient>>) {
  const auth = await supabase.auth.getUser().catch(() => null)
  const user = auth?.data.user
  const error = auth?.error
  if (error || !user) {
    const status = error?.status ?? 0
    return {
      user: null, owner: false, reason: 'unavailable' as BdpAccessReason,
      authRetryable: !auth || error?.name === 'AuthRetryableFetchError' || status === 408 || status === 429 || status >= 500,
    }
  }
  const owner = isMasterDashboardUser(user.email)
  if (owner) return { user, owner, reason: null }
  const now = new Date()
  const { startIso } = madridDayUtcRangeIso(formatYmdInMadrid(now))
  const { data, error: logError } = await supabase.from('time_logs')
    .select('clock_out')
    .eq('user_id', user.id)
    .gte('clock_in', startIso)
    .lte('clock_in', now.toISOString())
    .order('clock_in', { ascending: false })
    .limit(1)
    .maybeSingle()
  return { user, owner, reason: logError ? 'unavailable' as BdpAccessReason : bdpAccessReason(owner, data) }
}
