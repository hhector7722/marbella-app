import { resolveBdpAccess } from '@/lib/staff/bdp-access-server'
import { readPanel, writePanel } from '@/lib/staff/bdp-panel-request'
import { createClient } from '@/utils/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function access() {
  const {user,owner,reason} = await resolveBdpAccess(await createClient())
  return user && owner && !reason ? {id:user.id,kind:'staff' as const,terminal:1 as const} : null
}

export const GET = (req:Request) => readPanel(req,access)
export const POST = (req:Request) => writePanel(req,access)
