const route='/api/orders/whatsapp-supplier';

export type WhatsappSupplierReview={
 status:'ready'; review:string; supplier:string; lastDigits:string;
 items:{name:string;quantity:number;unit:string}[];
}
export type WhatsappSupplierStatus={status:string};
export type WhatsappSupplierResponse=WhatsappSupplierReview | WhatsappSupplierStatus;

export function isWhatsappSupplierReview(result:WhatsappSupplierResponse):result is WhatsappSupplierReview {
    return result.status==='ready' && 'review' in result && /^[a-f0-9]{64}$/.test(result.review) &&
        typeof result.supplier==='string' && /^\d{4}$/.test(result.lastDigits) && Array.isArray(result.items);
}

export async function whatsappSupplierStatus(orderId:string):Promise<WhatsappSupplierResponse> {
    try {
        const r=await fetch(route+'?'+new URLSearchParams({orderId}),{cache:'no-store',signal:AbortSignal.timeout(6000)});
        const data=await r.json();
        return typeof data.status==='string' ? data : {status:'unknown'};
    } catch {return {status:'unknown'};}
}

export async function whatsappSupplierSend(orderId:string,review:string):Promise<WhatsappSupplierResponse> {
    let result:WhatsappSupplierResponse={status:'unknown'};
    try {
        const r=await fetch(route,{
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({orderId,review}),signal:AbortSignal.timeout(7000),
        });
        const data=await r.json();
        if(typeof data.status==='string')result=data;
    } catch {/* A timeout does not establish whether the order was queued. Never POST again. */}
    if(!['queued','claimed','unknown'].includes(result.status))return result;
    for(let i=0;i<14;i++){
        await new Promise(resolve=>window.setTimeout(resolve,i===0?750:1700));
        result=await whatsappSupplierStatus(orderId);
        if(['ready','unavailable'].includes(result.status))return {status:'unknown'};
        if(!['queued','claimed','unknown'].includes(result.status))return result;
    }
    return result;
}
