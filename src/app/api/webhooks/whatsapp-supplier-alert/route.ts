import { queueDb,response,UUID } from '@/lib/orders/santateresa-preview-server'
import webpush from 'web-push'
export const runtime='nodejs'
export const dynamic='force-dynamic'

export async function POST(req:Request){
    try{
        const raw=await req.text();
        if(raw.length>140)return response({ok:false},400);
        const {id,token}=JSON.parse(raw);
        if(typeof id!=='string'||!UUID.test(id)||typeof token!=='string'||!UUID.test(token))
            return response({ok:false},400);
        const publicKey=process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
        const privateKey=process.env.VAPID_PRIVATE_KEY;
        if(!publicKey||!privateKey)return response({ok:false},503);
        webpush.setVapidDetails(process.env.VAPID_SUBJECT||'mailto:info@barmarbella.com',publicKey,privateKey);
        const db=queueDb();
        // One-time opaque capability: DB derives recipient and immutable payload. No caller-supplied recipient/message.
        const {data:alert,error}=await db.rpc('claim_whatsapp_supplier_owner_alert',{p_id:id,p_token:token});
        if(error)throw error;
        if(!alert)return response({ok:false},404);
        const {data:subscriptions,error:subError}=await db.from('push_subscriptions')
            .select('id,subscription').eq('user_id',alert.owner);
        if(subError)throw subError;
        const subs=subscriptions??[];
        const payload=JSON.stringify({title:alert.title,body:alert.body,url:alert.url,tag:'supplier-alert-'+id});
        const outcomes=await Promise.allSettled(subs.map(sub=>webpush.sendNotification(
            sub.subscription as webpush.PushSubscription,payload,{TTL:3600,timeout:10000}
        )));
        const accepted=outcomes.filter(result=>result.status==='fulfilled').length;
        const finished=await db.rpc('finish_whatsapp_supplier_owner_alert',{p_id:id,p_token:token,p_targets:subs.length,p_accepted:accepted});
        if(finished.error||finished.data!==true)throw Error('Owner alert not settled');
        // Not a device-display receipt. No automatic replay after a claimed push request.
        return response({ok:true,targetCount:subs.length,acceptedCount:accepted});
    }catch{return response({ok:false},503);}
}
