import { NextResponse } from 'next/server'
import { kioskSession, sameKioskOrigin } from '@/lib/staff/bdp-kiosk-auth'
import { readPanel, writePanel } from '@/lib/staff/bdp-panel-request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function access() {
  const session = await kioskSession()
  return session ? {...session,kind:'kiosk' as const} : null
}

export const GET = (req:Request) => readPanel(req,access)
export function POST(req:Request) {
  if (!sameKioskOrigin(req)) return NextResponse.json({error:'No autorizado'},{status:403,headers:{'Cache-Control':'no-store'}})
  return writePanel(req,access)
}
