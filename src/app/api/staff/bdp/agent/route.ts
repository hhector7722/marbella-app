import { parseCustomerPriceSnapshot } from '@/lib/staff/bdp-customer-pricing'
import { createPublicKey, verify } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { parseBdpCustomerDirectory } from '@/lib/staff/bdp-customer-directory'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const PUBLIC_KEY='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAoi+lhYK7euuB2Vi5n/MaAg4mnMc70MmN4bd8nXifBGM=\n-----END PUBLIC KEY-----'
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function respond(data:unknown,status=200){return NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}})}
function authorized(req:Request,raw:string) {
  const time=req.headers.get('x-handy-timestamp')??''
  const signature=req.headers.get('x-handy-signature')??''
  if(!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>15000||!/^[A-Za-z0-9+/=]{80,100}$/.test(signature))return false
  try{return verify(null,Buffer.from(['POST',new URL(req.url).pathname,time,raw].join('\n')),createPublicKey(PUBLIC_KEY),Buffer.from(signature,'base64'))}catch{return false}
}
export async function POST(req:Request){
  try{
    const raw=await req.text()
    if(raw.length>110000||!authorized(req,raw))return respond({error:'No autorizado'},401)
    const body=JSON.parse(raw)
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY
    if(!url||!key)throw new Error('Backend unavailable')
    const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}})
    if (body.action === 'customer-directory') {
      const clients = parseBdpCustomerDirectory(body.clients)
      const pricing=body.pricing===undefined?null:parseCustomerPriceSnapshot(body.pricing)
      const fields=Object.keys(body).sort().join(',')
      if(!clients||(fields!=='action,clients'&&(fields!=='action,clients,pricing'||!pricing)))return respond({error:'Directorio no válido'},400)
      if(pricing&&Object.keys(pricing.customers).some(code=>!clients.some(client=>client.code===Number(code)&&!client.inactive)))return respond({error:'Tarifa sin ficha activa'},400)
      const capturedAt = new Date(Number(req.headers.get('x-handy-timestamp'))).toISOString()
      const {data,error} = await db.from('bdp_customer_directory').update({clients,captured_at:capturedAt,...(pricing?{price_snapshot:pricing,prices_captured_at:capturedAt}:{})})
        .eq('id',true).lt('captured_at',capturedAt).select('id').maybeSingle()
      if (error) return respond({error:'No se pudo actualizar el directorio'},503)
      if (!data) return respond({error:'Captura no aplicada'},409)
      return respond({ok:true,count:clients.length})
    }
    if (raw.length > 8000) return respond({error:'Petición demasiado grande'},413)
    if(body.action==='poll'){
      if(typeof body.ready!=='boolean')return respond({error:'Estado inválido'},400)
      const {error}=await db.from('bdp_handy_agent_state').upsert({id:true,ready:body.ready,checked_at:new Date().toISOString(),detail:String(body.detail??'').slice(0,250)})
      if(error)throw error
      if(!body.ready)return respond({job:null})
      const result=await db.rpc('bdp_handy_claim')
      if(result.error)throw result.error
      return respond({job:result.data?.[0]??null})
    }
    if(body.action==='result'){
      if(!UUID.test(String(body.id??''))||!['confirmed','rejected','uncertain'].includes(body.status))return respond({error:'Resultado inválido'},400)
      const inspection=body.inspection
      if(inspection!==undefined&&(body.status!=='confirmed'||!inspection||typeof inspection!=='object'||!(/^[a-f0-9]{64}$/).test(inspection.fingerprint)||!Number.isFinite(inspection.total)||!Array.isArray(inspection.lines)||inspection.lines.length>30||JSON.stringify(inspection).length>6000||inspection.lines.some((x:Record<string,unknown>)=>!x||!Number.isSafeInteger(x.id)||!Number.isSafeInteger(x.plu)||typeof x.name!=='string'||!Number.isFinite(x.quantity)||!Number.isFinite(x.total)||typeof x.printed!=='boolean'||!Array.isArray(x.details)||x.details.some(y=>typeof y!=='string'))))return respond({error:'Inspección inválida'},400)
      const {data,error}=await db.from('bdp_handy_jobs').update({
        status:body.status,finished_at:new Date().toISOString(),result:{detail:String(body.detail??'').slice(0,500),...(inspection?{inspection}:{})}
      }).eq('id',body.id).eq('status','executing').select('id,status').maybeSingle()
      if(error)throw error
      if(data)return respond({ok:true})
      const existing=await db.from('bdp_handy_jobs').select('status').eq('id',body.id).maybeSingle()
      return existing.data?.status===body.status?respond({ok:true}):respond({error:'Estado incompatible'},409)
    }
    return respond({error:'Acción inválida'},400)
  }catch(e){console.error('Handy agent',e);return respond({error:'No se pudo procesar la petición'},503)}
}
