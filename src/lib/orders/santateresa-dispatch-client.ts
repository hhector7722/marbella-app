export type DispatchStatus={status:string;providerNumber?:string};
export type SantaTeresaReview={fingerprint:string;delivery:string;lines:{product:string;quantity:string;unit:string}[]};
export async function santaTeresaReview(orderId:string):Promise<SantaTeresaReview>{
  const url='/api/orders/santateresa/dispatch?'+new URLSearchParams({orderId,review:'1'});
  const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(!r.ok)throw Error('Revisión no disponible');
  return r.json();
}
export async function santaTeresaDispatch(orderId:string,checkOnly:boolean,fingerprint?:string):Promise<DispatchStatus>{
  const url='/api/orders/santateresa/dispatch';
  const statusUrl=url+'?'+new URLSearchParams({orderId});
  const get=()=>fetch(statusUrl,{cache:'no-store',signal:AbortSignal.timeout(6000)});
  try{
    let reply=checkOnly?await get():await fetch(url,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({orderId,fingerprint}),signal:AbortSignal.timeout(8000),
    });
    let result=await reply.json();
    for(let i=0;i<30&&reply.ok&&['queued','claimed'].includes(result.status);i++){
      await new Promise(resolve=>setTimeout(resolve,4000));
      reply=await get();
      result=await reply.json();
    }
    if(!reply.ok)return {status:'unknown'};
    if(result.status==='confirmed')return typeof result.provider_number==='string'&&/^[1-9][0-9]{0,15}$/.test(result.provider_number)
      ?{status:'confirmed',providerNumber:result.provider_number}:{status:'unknown'};
    return {status:typeof result.status==='string'?result.status:'unknown'};
  }catch{return {status:'unknown'};}
}
