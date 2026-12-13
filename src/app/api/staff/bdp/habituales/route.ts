import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient as adminClient } from '@supabase/supabase-js'
import { bdpCustomerTable, bdpDirectoryFresh, canPrepareDirectoryCustomer, parseBdpCustomerDirectory } from '@/lib/staff/bdp-customer-directory'
import { readBdpClientTableObservations } from '@/lib/staff/bdp-client-panel-observations'
import { resolveBdpAccess } from '@/lib/staff/bdp-access-server'
import { createClient } from '@/utils/supabase/server'
import { habitualDesktopReady, habitualProductionEnabled, habitualRequestKey, parseHabitualPreparation } from '@/lib/staff/bdp-habitual-pilot'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const fields = 'id,status,table_number,result,items'
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const active = () => habitualProductionEnabled(process.env.BDP_HABITUALES_PILOT, process.env.VERCEL_ENV)

async function access() {
  const { user, owner, reason } = await resolveBdpAccess(await createClient())
  if (!user || !owner || reason) return null
  return user
}

function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw Error('Bdp not configured')
  return adminClient(url, key, {auth: {autoRefreshToken: false, persistSession: false}})
}

type Job = { id: string; status: string; table_number: number; items: unknown; result: {detail?: unknown} | null }
function pilotJob(row: Job | null) {
  if (!row || !Array.isArray(row.items) || row.items.length !== 1 || row.items[0]?.operation !== 'prepare-habitual') return null
  const item=row.items[0]
  if ((item.native !== 5 || bdpCustomerTable(item.clientCode) !== row.table_number) &&
      (item.native !== 4 || row.table_number !== 150)) return null
  return { status: row.status, detail: typeof row.result?.detail === 'string' ? row.result.detail : undefined }
}

export async function GET(req: Request) {
  try {
    const user = await access()
    if (!user) return reply({error:'No autorizado'},403)
    if (!active()) return reply({enabled:false, ready:false})
    const db = database()
    const { searchParams } = new URL(req.url)
    const key = searchParams.get('requestKey')
    if (key !== null) {
      if (!habitualRequestKey(key)) return reply({ error:'Solicitud no válida' },400)
      const result = await db.from('bdp_handy_jobs').select(fields).eq('request_key',key).eq('created_by',user.id).maybeSingle()
      if (result.error) throw result.error
      const job = pilotJob(result.data as Job | null)
      return job ? reply({job}) : reply({error:'Solicitud no encontrada'},404)
    }
    const [result, directory, sala] = await Promise.all([
      db.from('bdp_handy_agent_state').select('ready,checked_at,detail').eq('id',true).maybeSingle(),
      db.from('bdp_customer_directory').select('captured_at,clients').eq('id',true).maybeSingle(),
      db.from('estado_sala').select('radiografia_completa,ultima_actualizacion').eq('id',1).maybeSingle(),
    ])
    if (result.error || directory.error) throw Error('BDP unavailable')
    return reply({enabled:true,ready:habitualDesktopReady(result.data,Date.now()),
      capturedAt:directory.data?.captured_at,clients:parseBdpCustomerDirectory(directory.data?.clients),
      tables:sala.error || !sala.data?.ultima_actualizacion ? null : readBdpClientTableObservations(sala.data.radiografia_completa)})
  } catch {
    return reply({error:'No se pudo consultar TPV1'},503)
  }
}

export async function POST(req: Request) {
  try {
    const user = await access()
    if (!user) return reply({error:'No autorizado'},403)
    if (!active()) return reply({error:'Piloto no habilitado', notQueued:true},503)
    const parsed = parseHabitualPreparation(await req.json().catch(() => null))
    if (!parsed) return reply({error:'Cliente o avisador no válido'},400)
    const db = database()
    const table = bdpCustomerTable(parsed.code)
    if (table === null) return reply({error:'Este cliente no tiene mesa fija'},400)
    const requestHash = createHash('sha256').update(JSON.stringify([parsed.code,parsed.pager])).digest('hex')
    const lookup = () => db.from('bdp_handy_jobs').select(fields).eq('request_key',parsed.requestKey).eq('created_by',user.id).maybeSingle()
    const repeat = (row: Job | null) => {
      const job = pilotJob(row)
      return job && Array.isArray(row?.items) && row.items[0]?.requestHash === requestHash ? job : null
    }
    const existing = await lookup()
    if (existing.error) throw existing.error
    if (existing.data) {
      const job = repeat(existing.data as Job)
      return job ? reply({job}) : reply({error:'La solicitud ya está en uso'},409)
    }
    const [state, directory] = await Promise.all([
      db.from('bdp_handy_agent_state').select('ready,checked_at,detail').eq('id',true).maybeSingle(),
      db.from('bdp_customer_directory').select('captured_at,clients').eq('id',true).maybeSingle(),
    ])
    if (directory.error) return reply({error:'Directorio BDP no disponible',notQueued:true},503)
    const clients = parseBdpCustomerDirectory(directory.data?.clients)
    if (!clients || !bdpDirectoryFresh(directory.data?.captured_at,Date.now()))
      return reply({error:'El directorio de BDP necesita actualizarse',notQueued:true},503)
    const client = clients.find(entry => entry.code === parsed.code && canPrepareDirectoryCustomer(entry))
    if (!client) return reply({error:'La ficha no está activa o no tiene mesa fija en BDP.'},409)
    const payload={native:5,operation:'prepare-habitual',clientCode:client.code,clientName:client.name,pager:parsed.pager}
    if (state.error) throw state.error
    if (!habitualDesktopReady(state.data,Date.now())) return reply({error:'TPV1 no tiene habilitada esta conexión', notQueued:true},503)
    const result = await db.from('bdp_handy_jobs').insert({
      table_number:table, request_key:parsed.requestKey, created_by:user.id, items:[{...payload,requestHash}],
    }).select(fields).single()
    if (result.error?.code === '23505') {
      const concurrent = await lookup()
      const job = repeat(concurrent.data as Job | null)
      return job ? reply({job}) : reply({error:'Hay otra operación pendiente en TPV1'},409)
    }
    if (result.error || !result.data) throw Error('Prepared job not inserted')
    return reply({job:pilotJob(result.data as Job)},202)
  } catch {
    return reply({error:'No se pudo registrar la solicitud en TPV1'},503)
  }
}
