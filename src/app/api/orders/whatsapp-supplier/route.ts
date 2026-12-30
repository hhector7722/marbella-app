import { createClient } from '@/utils/supabase/server'
import { queueDb,response,UUID } from '@/lib/orders/santateresa-preview-server'
import { whatsappSupplierConfig,wakeWhatsappSupplierAgent } from '@/lib/orders/whatsapp-supplier-config'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const REVIEW=/^[a-f0-9]{64}$/

async function ownOrder(id:string) {
    const session=await createClient();
    const {data:{user},error:authError}=await session.auth.getUser();
    if (!user || authError) return null;
    const {data,error}=await session.from('purchase_orders').select('id,created_by')
        .eq('id',id).eq('created_by',user.id).maybeSingle();
    if (error || !data) return null;
    return user.id;
}

async function currentReview(orderId:string,user:string) {
    const {data,error}=await queueDb().rpc('review_whatsapp_supplier_dispatch',{p_order:orderId,p_user:user});
    if (error) throw error;
    if (!data || !REVIEW.test(String(data.review)) || !Array.isArray(data.items)) return null;
    return data as {review:string;supplier_id:string;supplier_name:string;recipient:string;items:{name:string;quantity:number;unit:string}[]};
}

export async function GET(req:Request) {
    const config=whatsappSupplierConfig();
    if(!config)return response({status:'unavailable'},404);
    const id=new URL(req.url).searchParams.get('orderId')??'';
    if(!UUID.test(id))return response({status:'unavailable'},400);
    try {
        const user=await ownOrder(id);
        if(!user)return response({status:'unavailable'},404);
        const {data,error}=await queueDb().from('whatsapp_supplier_dispatch_jobs').select('state,expires_at,claimed_at')
            .eq('order_id',id).eq('requested_by',user).maybeSingle();
        if(error)throw error;
        if(data){
            const status=data.state==='queued' && Date.parse(data.expires_at)<=Date.now() ? 'expired'
                : data.state==='claimed' && Date.parse(data.claimed_at)+120000<Date.now() ? 'uncertain'
                : data.state;
            return response({status});
        }
        const review=await currentReview(id,user);
        if(!review || (process.env.SANTATERESA_PERMANENT_ENABLED==='1'&&String(review.supplier_id)==='7') || config.recipients.get(review.supplier_id)!==review.recipient)return response({status:'unavailable'},404);
        // Return only a masked destination, never expose the agent's approved directory.
        return response({status:'ready',review:review.review,supplier:review.supplier_name,lastDigits:review.recipient.slice(-4),items:review.items});
    } catch {return response({status:'unknown'},503);}
}

type AlertKind='blocked_review'|'blocked_recipient'|'blocked_service'|'blocked_unknown';
async function recordAttemptAlert(orderId:string,user:string,_review:string,kind:AlertKind) {
    try {
        const {error}=await queueDb().rpc('record_whatsapp_supplier_owner_alert',{
            p_order:orderId,p_actor:user,p_key:'prequeue',p_kind:kind,
        });
        if(error)console.error('[whatsapp-supplier] Could not record owner alert');
    }catch{console.error('[whatsapp-supplier] Could not record owner alert');}
}

export async function POST(req:Request) {
    if(req.headers.get('origin')!==new URL(req.url).origin)return response({status:'unavailable'},403);
    let attempt:{orderId:string;user:string;review:string}|null=null;
    try {
        const raw=await req.text();
        if(raw.length>256)return response({status:'unavailable'},400);
        const {orderId,review}=JSON.parse(raw);
        if(typeof orderId!=='string'||!UUID.test(orderId)||typeof review!=='string'||!REVIEW.test(review))
            return response({status:'unavailable'},400);
        const user=await ownOrder(orderId);
        if(!user)return response({status:'unavailable'},404);
        attempt={orderId,user,review};
        const config=whatsappSupplierConfig();
        if(!config){await recordAttemptAlert(orderId,user,review,'blocked_service');return response({status:'unavailable'},404);}
        // An existing job is handled by the terminal/expiry monitor, not another pre-queue incident.
        const {data:existing,error:existingError}=await queueDb().from('whatsapp_supplier_dispatch_jobs')
            .select('state').eq('order_id',orderId).eq('requested_by',user).maybeSingle();
        if(existingError)throw existingError;
        if(existing){
            if(existing.state==='queued'){
                attempt=null;
                const awake=await wakeWhatsappSupplierAgent(config);
                return response({status:'queued',wakeAccepted:awake},202);
            }
            return response({status:existing.state});
        }
        const prepared=await currentReview(orderId,user);
        if(prepared&&process.env.SANTATERESA_PERMANENT_ENABLED==='1'&&String(prepared.supplier_id)==='7')return response({status:'unavailable'},409);
        if(!prepared || config.recipients.get(prepared.supplier_id)!==prepared.recipient){
            await recordAttemptAlert(orderId,user,review,'blocked_recipient');return response({status:'unavailable'},404);
        }
        if(prepared.review!==review){await recordAttemptAlert(orderId,user,review,'blocked_review');return response({status:'changed'},409);}
        const {data:status,error}=await queueDb().rpc('enqueue_whatsapp_supplier_dispatch',{
            p_order:orderId,p_user:user,p_supplier:prepared.supplier_id,p_recipient:prepared.recipient,p_review:review,
        });
        if(error)throw error;
        if(status==='queued'){
            attempt=null; // Expiry monitor owns actual queued jobs.
            const awake=await wakeWhatsappSupplierAgent(config);
            return response({status:'queued',wakeAccepted:awake},202);
        }
        if(status==='changed')await recordAttemptAlert(orderId,user,review,'blocked_review');
        if(status==='unavailable')await recordAttemptAlert(orderId,user,review,'blocked_recipient');
        return response({status},status==='changed' ? 409 : 200);
    } catch {
        if(attempt)await recordAttemptAlert(attempt.orderId,attempt.user,attempt.review,'blocked_unknown');
        return response({status:'unknown'},503);
    }
}
