import {createPublicKey,verify} from 'node:crypto'
import {UUID,response,queueDb} from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const path='/api/orders/santateresa/permanent-agent'
const validManifest=(m:any)=>m&&/^[a-f0-9]{64}$/.test(m.fingerprint??'')&&/^\d{4}-\d{2}-\d{2}$/.test(m.delivery??'')&&Array.isArray(m.lines)&&m.lines.length>=1&&m.lines.length<=200&&m.lines.every((l:any)=>l&&typeof l.product==='string'&&l.product.length<=200&&/^\d+(?:\.\d+)?$/.test(l.quantity??'')&&Number(l.quantity)>0&&typeof l.unit==='string'&&l.unit.length<=30)
export async function POST(req:Request){
 const key=process.env.SANTATERESA_AGENT_PUBLIC_KEY
 if(process.env.SANTATERESA_PERMANENT_ENABLED!=='1'||!key)return response({error:'No disponible'},404)
 const time=req.headers.get('x-santateresa-time')??'',signature=req.headers.get('x-santateresa-signature')??''
 if(!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>15000||!/^[A-Za-z0-9+/]{86}==$/.test(signature))return response({error:'No autorizado'},401)
 try{
  const raw=await req.text()
  if(Buffer.byteLength(raw)>65536||!verify(null,Buffer.from(['POST',path,time,raw].join('\n')),createPublicKey(key.replace(/\\n/g,'\n')),Buffer.from(signature,'base64')))return response({error:'No autorizado'},401)
  const b=JSON.parse(raw)
  if(!UUID.test(b.nonce??''))return response({error:'Solicitud inválida'},400)
  const db=queueDb()
  const nonce=await db.from('santateresa_permanent_nonces').insert({nonce:b.nonce})
  if(nonce.error)return response({error:'Solicitud repetida o no verificada'},409)
  await db.from('santateresa_permanent_nonces').delete().lt('seen_at',new Date(Date.now()-120000).toISOString())
  if(b.action==='poll'){
   const r=await db.rpc('st_permanent_poll')
   if(r.error)throw r.error
   return response({job:r.data})
  }
  if(!UUID.test(b.orderId??'')||!UUID.test(b.claimToken??''))return response({error:'Solicitud inválida'},400)
  if(b.action==='preview-result'&&(b.status==='blocked'||(b.status==='ready'&&validManifest(b.manifest)))){
   const r=await db.rpc('st_permanent_preview_result',{p_order:b.orderId,p_claim:b.claimToken,p_manifest:b.status==='ready'?b.manifest:null})
   if(r.error)throw r.error
   return r.data===true?response({ok:true}):response({error:'Estado incompatible'},409)
  }
  if(b.action==='finish'&&(b.providerNumber===null||(typeof b.providerNumber==='string'&&/^[1-9][0-9]{0,15}$/.test(b.providerNumber)))){
   const r=await db.rpc('st_permanent_finish',{p_order:b.orderId,p_claim:b.claimToken,p_number:b.providerNumber})
   if(r.error)throw r.error
   return r.data===true?response({ok:true}):response({error:'Estado incompatible'},409)
  }
  return response({error:'Solicitud inválida'},400)
 }catch{return response({error:'No se pudo verificar la operación'},503)}
}
