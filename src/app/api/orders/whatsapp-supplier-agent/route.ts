import { createPublicKey,verify } from 'node:crypto'
import { queueDb,response,UUID } from '@/lib/orders/santateresa-preview-server'
import { whatsappSupplierConfig } from '@/lib/orders/whatsapp-supplier-config'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const path='/api/orders/whatsapp-supplier-agent'

export async function POST(req:Request) {
    const config=whatsappSupplierConfig();
    const key=process.env.WHATSAPP_ORDER_DISPATCH_AGENT_PUBLIC_KEY;
    if(!config || !key)return response({error:'No disponible'},404);
    try {
        const time=req.headers.get('x-santateresa-time')??'';
        const signature=req.headers.get('x-santateresa-signature')??'';
        if(!/^\d{13}$/.test(time) || Math.abs(Date.now()-Number(time))>15000 ||
           !/^[A-Za-z0-9+/]{86}==$/.test(signature))return response({error:'No autorizado'},401);
        const raw=await req.text();
        if(raw.length>384 || !verify(null,Buffer.from(['POST',path,time,raw].join('\n')),
            createPublicKey(key.replace(/\\n/g,'\n')),Buffer.from(signature,'base64')))return response({error:'No autorizado'},401);
        const b=JSON.parse(raw);
        if(typeof b.nonce!=='string' || !UUID.test(b.nonce))return response({error:'Solicitud inválida'},400);
        const db=queueDb();
        const {error:pruneError}=await db.from('whatsapp_supplier_agent_nonces').delete()
            .lt('seen_at',new Date(Date.now()-60_000).toISOString());
        if(pruneError)throw pruneError;
        const {error:nonceError}=await db.from('whatsapp_supplier_agent_nonces').insert({nonce:b.nonce});
        if(nonceError){
            if(nonceError.code==='23505')return response({error:'Solicitud repetida'},409);
            throw nonceError;
        }
        if(b.action==='claim'){
            const {data:job,error}=await db.rpc('claim_whatsapp_supplier_dispatch');
            if(error)throw error;
            if(job && config.recipients.get(String(job.supplier_id))!==job.recipient){
                const result=await db.rpc('finish_whatsapp_supplier_dispatch',{
                    p_id:job.id,p_token:job.claim_token,p_state:'failed',p_receipt:null,
                });
                if(result.error||result.data!==true)throw Error('Claim not settled');
                return response({job:null});
            }
            return response({job:job??null});
        }
        if(b.action==='finish' && typeof b.id==='string' && UUID.test(b.id) &&
           typeof b.token==='string' && UUID.test(b.token) && ['sent','failed','uncertain'].includes(b.status)){
            const receipt=b.provider_message_id;
            if((b.status==='sent' && (typeof receipt!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(receipt))) ||
               (b.status!=='sent' && receipt!=null))return response({error:'Justificante inválido'},400);
            const {data,error}=await db.rpc('finish_whatsapp_supplier_dispatch',{
                p_id:b.id,p_token:b.token,p_state:b.status,p_receipt:receipt??null,
            });
            if(error)throw error;
            return data===true ? response({ok:true}) : response({error:'Solicitud no vigente'},409);
        }
        return response({error:'Solicitud inválida'},400);
    } catch {return response({error:'No disponible'},503);}
}
