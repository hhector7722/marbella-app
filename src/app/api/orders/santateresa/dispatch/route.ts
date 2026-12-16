import { createClient } from '@/utils/supabase/server'
import { UUID,response,queueDb } from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'

export async function POST(req: Request) {
  const pilot=process.env.SANTATERESA_PILOT_ORDER_ID??''
  const owner=process.env.SANTATERESA_PILOT_OWNER_ID??''
  const approved=process.env.SANTATERESA_PILOT_APPROVED_FINGERPRINT??''
  if(process.env.SANTATERESA_DIRECT_ENABLED!=='1'||!UUID.test(pilot)||!UUID.test(owner)||!/^[a-f0-9]{64}$/.test(approved))
    return response({error:'Envío directo no disponible'},503)
  const origin=req.headers.get('origin')
  if(!origin||origin!==new URL(req.url).origin)return response({error:'Origen no autorizado'},403)
  try {
    const raw=await req.text()
    if(raw.length>256)return response({error:'Solicitud inválida'},400)
    const {orderId,fingerprint}=JSON.parse(raw)
    if(fingerprint!==approved)return response({error:'Comprueba de nuevo las cantidades antes de confirmar'},409)
    if(orderId!==pilot)return response({error:'Pedido no incluido en la prueba'},404)
    const session=await createClient()
    const {data:{user},error:authError}=await session.auth.getUser()
    if(authError||user?.id!==owner)return response({error:'Acceso no autorizado'},403)
    const {data:order,error}=await session.from('purchase_orders').select('id,supplier_id,dispatched_at').eq('id',pilot).maybeSingle()
    if(error)throw error
    if(!order||String(order.supplier_id)!=='7')return response({error:'Pedido no disponible'},404)
    if(order.dispatched_at)return response({error:'Pedido ya tramitado'},409)
    const db=queueDb()
    const {data:permit,error:permitError}=await db.from('santateresa_dispatch_permits')
      .select('valid_until').eq('order_id',pilot).maybeSingle()
    if(permitError)throw permitError
    if(!permit||Date.parse(permit.valid_until)<Date.now()+2500)
      return response({error:'La ventana de envío no está activa. No se ha registrado la solicitud.'},503)
    const inserted=await db.from('santateresa_dispatch_jobs').upsert({
      order_id:pilot,requested_by:owner,approved_fingerprint:approved
    },{onConflict:'order_id',ignoreDuplicates:true})
    if(inserted.error)throw inserted.error
    const saved=await db.from('santateresa_dispatch_jobs')
      .select('status,expires_at,provider_number').eq('order_id',pilot).single()
    if(saved.error)throw saved.error
    if(saved.data.status==='queued'&&Date.parse(saved.data.expires_at)<=Date.now())
      return response({error:'La solicitud caducó sin enviarse'},409)
    return response(saved.data,202)
  } catch {return response({error:'No se pudo verificar el estado del envío. No lo repitas hasta comprobarlo.'},503)}
}

export async function GET(req: Request) {
  const pilot=process.env.SANTATERESA_PILOT_ORDER_ID??''
  const owner=process.env.SANTATERESA_PILOT_OWNER_ID??''
  if(process.env.SANTATERESA_DIRECT_ENABLED!=='1'||!UUID.test(pilot)||!UUID.test(owner))
    return response({error:'Envío directo no disponible'},503)
  if(new URL(req.url).searchParams.get('orderId')!==pilot)return response({error:'Pedido no disponible'},404)
  try {
    const session=await createClient()
    const {data:{user},error:authError}=await session.auth.getUser()
    if(authError||user?.id!==owner)return response({error:'Acceso no autorizado'},403)
    if(new URL(req.url).searchParams.get('review')==='1'){
      const manifest=JSON.parse(process.env.SANTATERESA_PILOT_REVIEW??'null')
      if(!manifest||manifest.fingerprint!==process.env.SANTATERESA_PILOT_APPROVED_FINGERPRINT||
        !/^[a-f0-9]{64}$/.test(manifest.fingerprint)||!Array.isArray(manifest.lines)||
        manifest.lines.length<1||manifest.lines.length>200)
        return response({error:'Revisión no disponible'},503)
      return response(manifest)
    }
    const {data,error}=await queueDb().from('santateresa_dispatch_jobs')
      .select('status,expires_at,provider_number').eq('order_id',pilot).eq('requested_by',owner).maybeSingle()
    if(error)throw error
    if(!data)return response({status:'not_requested'})
    if(data.status==='queued'&&Date.parse(data.expires_at)<=Date.now())return response({status:'expired'})
    return response(data)
  } catch {return response({error:'Estado no disponible'},503)}
}
