import { createHmac,randomUUID } from 'node:crypto';

export const E164 = /^\+[1-9]\d{7,14}$/;
const WAKE_TOPIC = /^marbella-wa-wake-[a-f0-9]{32}$/;
export function configuredRecipients(raw=process.env.WHATSAPP_ORDER_DISPATCH_RECIPIENTS) {
    try {
        const input: unknown = JSON.parse(raw??'null');
        if (!input || typeof input!=='object' || Array.isArray(input)) return new Map<string,string>();
        return new Map(Object.entries(input).filter((entry): entry is [string,string] =>
            /^[1-9]\d{0,14}$/.test(entry[0]) && entry[0]!=='7' && typeof entry[1]==='string' && E164.test(entry[1])));
    } catch { return new Map<string,string>(); }
}

export function whatsappSupplierConfig() {
    if (process.env.WHATSAPP_ORDER_DISPATCH_ENABLED!=='1' || !process.env.WHATSAPP_ORDER_DISPATCH_AGENT_PUBLIC_KEY) return null;
    const secret=process.env.WHATSAPP_ORDER_DISPATCH_WAKE_SECRET??'';
    const topic=process.env.WHATSAPP_ORDER_DISPATCH_WAKE_TOPIC??'';
    const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
    const recipients=configuredRecipients();
    if (secret.length<32 || !WAKE_TOPIC.test(topic) || !serviceKey || !recipients.size) return null;
    try {
        const project=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'');
        if (project.protocol!=='https:' || !/^[a-z0-9]+\.supabase\.co$/.test(project.hostname) ||
            project.port || project.username || project.password) return null;
        return {wake:new URL('/realtime/v1/api/broadcast',project),secret,topic,serviceKey,recipients};
    } catch { return null; }
}

export async function wakeWhatsappSupplierAgent(config: NonNullable<ReturnType<typeof whatsappSupplierConfig>>) {
    const time=Date.now().toString();
    const nonce=randomUUID();
    // The topic receives only an opaque signed wake. Orders, photos and
    // destinations travel exclusively through the authenticated agent route.
    const signature=createHmac('sha256',config.secret).update([config.topic,time,nonce].join('\n')).digest('hex');
    const headers:Record<string,string>={apikey:config.serviceKey,'content-type':'application/json'};
    if(config.serviceKey.startsWith('eyJ'))headers.authorization='Bearer '+config.serviceKey;
    try {
        const r=await fetch(config.wake,{
            method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3500),headers,
            body:JSON.stringify({messages:[{topic:config.topic,event:'wake',payload:{time,nonce,signature},private:false}]}),
        });
        return r.ok;
    } catch { return false; }
}
