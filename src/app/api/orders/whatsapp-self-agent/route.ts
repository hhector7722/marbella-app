import { createPublicKey,verify } from 'node:crypto'
import { UUID,response,queueDb } from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const path='/api/orders/whatsapp-self-agent'
export async function POST(req:Request){
 const owner=process.env.WHATSAPP_ORDER_SELF_TEST_OWNER_ID??''
 const key=process.env.SANTATERESA_AGENT_PUBLIC_KEY
 if(process.env.WHATSAPP_ORDER_SELF_TEST_ENABLED!=='1'||!UUID.test(owner)||!key)return response({error:'No disponible'},404)
 try {
  const time=req.headers.get('x-santateresa-time')??''
  const signature=req.headers.get('x-santateresa-signature')??''
  const raw=await req.text()
  if(raw.length>384||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>15000||
   !/^[A-Za-z0-9+/]{86}==$/.test(signature)||!verify(null,Buffer.from(['POST',path,time,raw].join('\n')),
   createPublicKey(key.replace(/\\n/g,'\n')),Buffer.from(signature,'base64')))return response({error:'No autorizado'},401)
  const b=JSON.parse(raw)
  const db=queueDb()
  if(b.action==='claim'){
   const seconds=Number(b.leaseSeconds)
   if(!Number.isSafeInteger(seconds)||seconds<1||seconds>15)return response({error:'Ventana inválida'},400)
   const {error:permitError}=await db.from('whatsapp_order_self_permits').upsert({owner_id:owner,valid_until:new Date(Date.now()+seconds*1000).toISOString()},{onConflict:'owner_id'})
   if(permitError)throw permitError

   const {data,error}=await db.rpc('claim_whatsapp_order_self_test',{p_owner:owner})
   if(error)throw error
   return response({job:data?.[0]??null})
  }
  if(b.action==='finish'&&UUID.test(String(b.id))&&UUID.test(String(b.token))&&['sent','failed'].includes(b.status)){
   const {data,error}=await db.from('whatsapp_order_self_tests')
    .update({state:b.status,png_base64:null}).eq('id',b.id).eq('claim_token',b.token)
    .eq('owner_id',owner).eq('state','claimed').select('id').maybeSingle()
   if(error)throw error
   return data?response({ok:true}):response({error:'Prueba no vigente'},409)
  }
  if(b.action==='cleanup'){
   const {error}=await db.from('whatsapp_order_self_tests').delete().eq('owner_id',owner).lt('expires_at',new Date().toISOString())
   if(error)throw error
   return response({ok:true})
  }
  return response({error:'Solicitud inválida'},400)
 }catch{return response({error:'Prueba no disponible'},503)}
}
