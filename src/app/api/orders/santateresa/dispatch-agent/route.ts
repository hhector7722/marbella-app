import { createPublicKey,verify } from 'node:crypto'
import { UUID,response,queueDb } from '@/lib/orders/santateresa-preview-server'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const path='/api/orders/santateresa/dispatch-agent'
export async function POST(req: Request) {
  const pilot=process.env.SANTATERESA_PILOT_ORDER_ID??''
  const key=process.env.SANTATERESA_AGENT_PUBLIC_KEY
  if(process.env.SANTATERESA_DIRECT_ENABLED!=='1'||!UUID.test(pilot)||!key)return response({error:'No disponible'},404)
  const time=req.headers.get('x-santateresa-time')??''
  const signature=req.headers.get('x-santateresa-signature')??''
  if(!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>15000||
    !/^[A-Za-z0-9+/]{86}==$/.test(signature))return response({error:'No autorizado'},401)
  try {
    const raw=await req.text()
    if(Buffer.byteLength(raw)>512|| !verify(null,Buffer.from(['POST',path,time,raw].join('\n')),
      createPublicKey(key.replace(/\\n/g,'\n')),Buffer.from(signature,'base64')))
      return response({error:'No autorizado'},401)
    const b=JSON.parse(raw)
    if(b.orderId!==pilot)return response({error:'Pedido no disponible'},404)
    const db=queueDb()
    if(b.action==='claim'){
      const secs=Number(b.leaseSeconds)
      if(!Number.isSafeInteger(secs)||secs<1||secs>15)return response({error:'Ventana inválida'},400)
      const lease=await db.from('santateresa_dispatch_permits').upsert({
        order_id:pilot,valid_until:new Date(Date.now()+secs*1000).toISOString()
      },{onConflict:'order_id'})
      if(lease.error)throw lease.error

      const {data,error}=await db.rpc('santateresa_claim_dispatch',{p_order:pilot})
      if(error)throw error
      const job=data?.[0]
      if(!job)return response({job:null})
      const {data:items,error:readError}=await db.from('purchase_order_items').select('ingredient_id,quantity,unit').eq('purchase_order_id',pilot).order('ingredient_id')
      if(readError||!items?.length)throw readError??new Error('Pedido vacío')
      return response({job:{...job,items}})
    }
    if(b.action==='finish'&&UUID.test(String(b.claimToken))&&
      (b.providerNumber===null||(typeof b.providerNumber==='string'&&/^[1-9][0-9]{0,15}$/.test(b.providerNumber)))) {
      const {data,error}=await db.rpc('santateresa_finish_dispatch',{p_order:pilot,p_claim:b.claimToken,p_number:b.providerNumber})
      if(error)throw error
      return data===true?response({ok:true}):response({error:'Estado incompatible'},409)
    }
    return response({error:'Solicitud inválida'},400)
  } catch {return response({error:'No se pudo completar la solicitud'},503)}
}
