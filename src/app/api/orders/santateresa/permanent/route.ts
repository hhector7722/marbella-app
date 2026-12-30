import {createHmac,randomUUID} from 'node:crypto'
import {createClient} from '@/utils/supabase/server'
import {UUID,response,queueDb} from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const fingerprint=/^[a-f0-9]{64}$/
async function wake(){
 const base=process.env.WHATSAPP_ORDER_DISPATCH_WAKE_TOPIC??'',secret=process.env.WHATSAPP_ORDER_DISPATCH_WAKE_SECRET??'',serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY
 if(!/^marbella-wa-wake-[a-f0-9]{32}$/.test(base)||secret.length<32||!serviceKey)return false
 try{
  const project=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'')
  if(project.protocol!=='https:'||!(/^[a-z0-9]+\\.supabase\\.co$/).test(project.hostname)||project.port||project.username||project.password)return false
  const topic=base+'-st',time=String(Date.now()),nonce=randomUUID()
  const signature=createHmac('sha256',secret).update([topic,time,nonce].join('\\n')).digest('hex')
  const headers:Record<string,string>={apikey:serviceKey,'content-type':'application/json'}
  if(serviceKey.startsWith('eyJ'))headers.authorization='Bearer '+serviceKey
  const r=await fetch(new URL('/realtime/v1/api/broadcast',project),{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3500),headers,body:JSON.stringify({messages:[{topic,event:'wake',payload:{time,nonce,signature},private:false}]})})
  return r.ok
 }catch{return false}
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
  if(r.data==='review_requested')await wake()
  return await status(b.orderId,id)
 }
 if(b.action==='confirm'&&fingerprint.test(b.fingerprint??'')){
  const r=await db.rpc('st_permanent_enqueue',{p_order:b.orderId,p_owner:id,p_fingerprint:b.fingerprint})
  if(r.error)throw r.error
  if(['ineligible','stale'].includes(r.data))return response({status:r.data,error:'Revisión caducada o modificada'},409)
  if(r.data==='queued')await wake()
  return await status(b.orderId,id)
 }
 return response({error:'Solicitud inválida'},400)
 }catch{return response({error:'No se pudo verificar el estado. No repitas el envío.'},503)}
}
