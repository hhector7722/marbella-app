import type {WhatsappSupplierReview} from './whatsapp-supplier-client'
const route='/api/orders/santateresa/permanent'
type Result={status:string;providerNumber?:string;review?:WhatsappSupplierReview}
type Entry={product?:unknown;quantity?:unknown;unit?:unknown}
function parse(d: any):Result{
 if(!d||typeof d.status!=='string')return {status:'unknown'}
 if(d.status==='confirmed')return typeof d.provider_number==='string'&&/^[1-9][0-9]{0,15}$/.test(d.provider_number)?{status:'sent',providerNumber:d.provider_number}:{status:'unknown'}
 if(d.status==='ready'){
  const m=d.manifest
  if(!m||typeof m.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(m.fingerprint)||!Array.isArray(m.lines)||!m.lines.length||m.lines.length>200)return {status:'unknown'}
  if(!m.lines.every((x:Entry)=>x&&typeof x.product==='string'&&typeof x.unit==='string'&&Number.isFinite(Number(x.quantity))&&Number(x.quantity)>0))return {status:'unknown'}
  return {status:'ready',review:{status:'ready',review:m.fingerprint,supplier:'Santa Teresa',lastDigits:'',items:m.lines.map((l:Entry)=>({name:String(l.product),unit:String(l.unit),quantity:Number(l.quantity)}))}}
 }
 return {status:d.status==='stale'?'changed':d.status}
}
async function query(orderId:string,action?:'review'|'confirm',fingerprint?:string):Promise<Result>{
 try{
  const r=await fetch(action?route:route+'?'+new URLSearchParams({orderId}),action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderId,action,fingerprint}),signal:AbortSignal.timeout(10000)}:{cache:'no-store',signal:AbortSignal.timeout(10000)})
  return parse(await r.json())
 }catch{return {status:'unknown'}}
}
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
export const santaTeresaStatus=(orderId:string)=>query(orderId)
export async function santaTeresaReview(orderId:string){
 let r=await query(orderId,'review')
 for(let i=0;i<60&&['review_requested','preview_claimed'].includes(r.status);i++){await delay(3000);r=await query(orderId)}
 return r
}
export async function santaTeresaSend(orderId:string,fingerprint:string){
 let r=await query(orderId,'confirm',fingerprint)
 for(let i=0;i<40&&['queued','claimed','unknown'].includes(r.status);i++){await delay(3000);r=await query(orderId);if(r.status==='ready'||r.status==='not_requested')return {status:'unknown'}}
 return r
}
