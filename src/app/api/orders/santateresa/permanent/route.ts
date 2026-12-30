import {whatsappSupplierConfig,wakeWhatsappSupplierAgent} from '@/lib/orders/whatsapp-supplier-config'
import {createClient} from '@/utils/supabase/server'
import {UUID,response,queueDb} from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const fingerprint=/^[a-f0-9]{64}$/
async function wake(){
 const config=whatsappSupplierConfig()
 return config?await wakeWhatsappSupplierAgent({...config,topic:config.topic+'-st'}):false
}
async function owner(){
 if(process.env.SANTATERESA_PERMANENT_ENABLED!=='1')return null
 const id=process.env.SANTATERESA_PILOT_OWNER_ID??''
 if(!UUID.test(id))return null
 const session=await createClient()
 const {data:{user},error}=await session.auth.getUser()
 return !error&&user?.id===id?id:null
}
async function status(orderId:string,ownerId:string){
 const db=queueDb()
 const r=await db.from('santateresa_permanent_flow').select('state,manifest,provider_number,expires_at').eq('order_id',orderId).eq('requested_by',ownerId).maybeSingle()
 if(r.error)throw r.error
 if(!r.data)return response({status:'not_requested'})
 const {state,manifest,provider_number,expires_at}=r.data
 if(['ready','review_requested','preview_claimed','queued'].includes(state)&&Date.parse(expires_at)<=Date.now())return response({status:'expired'})
 return response({status:state,manifest:state==='ready'?manifest:null,provider_number})
}
export async function GET(req:Request){
 try{
 const id=await owner(),orderId=new URL(req.url).searchParams.get('orderId')??''
 if(!id||!UUID.test(orderId))return response({error:'No disponible'},403)
 return await status(orderId,id)
 }catch{return response({error:'Estado no disponible'},503)}
}
export async function POST(req:Request){
 if(req.headers.get('origin')!==new URL(req.url).origin)return response({error:'Origen no autorizado'},403)
 try{
 const id=await owner()
 if(!id)return response({error:'No disponible'},403)
 const raw=await req.text()
 if(Buffer.byteLength(raw)>512)return response({error:'Solicitud inválida'},400)
 const b=JSON.parse(raw)
 if(!UUID.test(b.orderId??''))return response({error:'Pedido inválido'},400)
 const db=queueDb()
 if(b.action==='review'){
  const r=await db.rpc('st_permanent_request',{p_order:b.orderId,p_owner:id})
  if(r.error)throw r.error
  if(r.data==='ineligible')return response({error:'Pedido no disponible'},409)
  if(['review_requested','queued'].includes(r.data)){
   if(!await wake())return response({status:r.data==='queued'?'queued':'unavailable',error:'No se pudo activar el agente de Santa Teresa'},503)
  }
  return await status(b.orderId,id)
 }
 if(b.action==='confirm'&&fingerprint.test(b.fingerprint??'')){
  const r=await db.rpc('st_permanent_enqueue',{p_order:b.orderId,p_owner:id,p_fingerprint:b.fingerprint})
  if(r.error)throw r.error
  if(['ineligible','stale'].includes(r.data))return response({status:r.data,error:'Revisión caducada o modificada'},409)
  if(r.data==='queued'&&!await wake())return response({status:'queued',error:'El pedido quedó en cola, no se ha confirmado'},503)
  return await status(b.orderId,id)
 }
 return response({error:'Solicitud inválida'},400)
 }catch{return response({error:'No se pudo verificar el estado. No repitas el envío.'},503)}
}
