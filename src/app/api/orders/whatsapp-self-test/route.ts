import { createClient } from '@/utils/supabase/server'
import { UUID,response,queueDb } from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
async function owner(){
 const id=process.env.WHATSAPP_ORDER_SELF_TEST_OWNER_ID??''
 if(process.env.WHATSAPP_ORDER_SELF_TEST_ENABLED!=='1'||!UUID.test(id))return null
 const db=await createClient()
 const {data:{user},error}=await db.auth.getUser()
 return !error&&user?.id===id?id:null
}
export async function GET(req:Request){
 try{
  const id=await owner()
  if(!id)return response({error:'Acceso no autorizado'},403)
  const jobId=new URL(req.url).searchParams.get('id')
  if(!jobId){
   const {data:permit,error}=await queueDb().from('whatsapp_order_self_permits').select('valid_until').eq('owner_id',id).maybeSingle()
   if(error)throw error
   return response({enabled:true,windowOpen:!!permit&&Date.parse(permit.valid_until)>=Date.now()+2500})
  }
  if(!UUID.test(jobId))return response({error:'Prueba no válida'},400)
  const {data,error}=await queueDb().from('whatsapp_order_self_tests').select('state,expires_at').eq('id',jobId).eq('owner_id',id).maybeSingle()
  if(error)throw error
  if(!data)return response({state:'unknown'})
  const expired=Date.parse(data.expires_at)<=Date.now()
  if(expired&&data.state==='queued'){
   await queueDb().from('whatsapp_order_self_tests').delete().eq('id',jobId).eq('state','queued').eq('owner_id',id)
   return response({state:'expired'})
  }
  if(data.state==='sent'||data.state==='failed'){
   await queueDb().from('whatsapp_order_self_tests').delete().eq('id',jobId).eq('owner_id',id).eq('state',data.state)
   return response({state:data.state})
  }
  return response({state:expired&&data.state==='claimed'?'unknown':data.state})
 }catch{return response({error:'No se pudo consultar la prueba'},503)}
}
export async function POST(req:Request){
 if(req.headers.get('origin')!==new URL(req.url).origin)return response({error:'No autorizado'},403)
 try{
  const id=await owner()
  if(!id)return response({error:'Acceso no autorizado'},403)
  const len=Number(req.headers.get('content-length'))
  if(!Number.isSafeInteger(len)||len<32||len>850000||req.headers.get('content-type')!=='image/png')return response({error:'Imagen no válida'},400)
  const image=Buffer.from(await req.arrayBuffer())
  if(image.length!==len||image.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')return response({error:'Imagen no válida'},400)
  const db=queueDb()
  const {data:permit,error:permitError}=await db.from('whatsapp_order_self_permits').select('valid_until').eq('owner_id',id).maybeSingle()
  if(permitError)throw permitError
  if(!permit||Date.parse(permit.valid_until)<Date.now()+2500)
   return response({error:'No está abierta la ventana de prueba'},503)
  const cleaned=await db.from('whatsapp_order_self_tests').delete().eq('state','queued').eq('owner_id',id).lt('expires_at',new Date().toISOString())
  if(cleaned.error)throw cleaned.error
  const {data,error}=await db.from('whatsapp_order_self_tests').insert({owner_id:id,png_base64:image.toString('base64')}).select('id').single()
  if(error?.code==='23505')return response({error:'Ya hay una prueba pendiente'},409)
  if(error)throw error
  return response({id:data.id},202)
 }catch{return response({error:'No se pudo preparar la prueba'},503)}
}
