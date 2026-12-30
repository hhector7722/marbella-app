'use client';
import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Modal} from '@/components/ui/modal';
import {OrderSendingProgress,finishOrderProgress} from './OrderSendingProgress';
type Manifest={fingerprint:string;delivery:string;lines:{product:string;quantity:string;unit:string}[]};
type Result={status:string;manifest?:Manifest;provider_number?:string;error?:string};
const path='/api/orders/santateresa/permanent';
const pending=(s:string)=>['review_requested','preview_claimed','queued','claimed'].includes(s);
const locked=(s:string)=>['queued','claimed','confirmed','uncertain','unknown'].includes(s);
async function requestState(orderId:string,action?:'review'|'confirm',fingerprint?:string):Promise<Result>{
 const reply=await fetch(action?path:path+'?'+new URLSearchParams({orderId}),action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderId,action,fingerprint}),signal:AbortSignal.timeout(10000)}:{cache:'no-store',signal:AbortSignal.timeout(10000)});
 const body=await reply.json();
 if(!reply.ok)throw Error(typeof body.error==='string'?body.error:'Estado no disponible');
 return body;
}
export function PermanentSantaTeresaDispatch({orderId,autoOpen=false}:{orderId:string;autoOpen?:boolean}){
 const busyLock=useRef(false),mounted=useRef(true);
 const [result,setResult]=useState<Result>({status:'loading'});
 const [show,setShow]=useState(false),[busy,setBusy]=useState(false),[sending,setSending]=useState(false),[done,setDone]=useState(false),[error,setError]=useState('');
 useEffect(()=>{mounted.current=true;if(autoOpen){void act('review')}else{requestState(orderId).then(r=>{if(mounted.current)setResult(r)}).catch(()=>{if(mounted.current)setResult({status:'unknown'})})}return()=>{mounted.current=false}},[orderId,autoOpen]);
 async function act(action?:'review'|'confirm'){
  if(busyLock.current)return;busyLock.current=true;setBusy(true);setError('');setDone(false);
  if(action==='review')setShow(true);
  if(action==='confirm'){setShow(false);setSending(true)}
  try{
   let r=await requestState(orderId,action,action==='confirm'?result.manifest?.fingerprint:undefined);
   if(mounted.current)setResult(r);
   for(let i=0;i<60&&pending(r.status)&&mounted.current;i++){
    await new Promise(resolve=>setTimeout(resolve,3000));
    if(!mounted.current)break;
    r=await requestState(orderId);
    if(mounted.current)setResult(r);
   }
   if(mounted.current&&r.status==='confirmed'&&r.provider_number&&action==='confirm'){setDone(true);await finishOrderProgress()}
  }catch(e){if(mounted.current){setError(e instanceof Error?e.message:'Estado no disponible');setResult({status:'unknown'})}}
  finally{busyLock.current=false;if(mounted.current){setBusy(false);setSending(false)}}
 }
 const status=result.status;
 const manifest=status==='ready'?result.manifest:undefined;
 const statusText:Record<string,string>={confirmed:'Enviado · Pedido '+(result.provider_number??''),uncertain:'Envío sin confirmar. No repetir.',queued:'En cola',claimed:'Enviando, comprueba el estado.',blocked:'No se pudieron verificar todas las referencias o cantidades.',expired:'La solicitud no se envió y ha caducado.',unknown:'Comprueba el estado antes de reenviar.'};
 return <>
 <Button type="button" variant="primary" instance="st-permanent-send" disabled={busy||status==='loading'||status==='confirmed'} onClick={()=>locked(status)?void act():void act('review')}>
 {busy?'Procesando…':locked(status)?'Comprobar estado':'Enviar a Santa Teresa'}
 </Button>
 {statusText[status]&&<p role="status">{statusText[status]}</p>}
 {error&&<p role="alert">{error}</p>}
 {sending&&<OrderSendingProgress open complete={done} instance="st-permanent-progress"/>}
 <Modal open={show} onClose={()=>setShow(false)} title="Confirmar envío" layer="derived">
 <p className="p-3 text-sm">Revisa las cantidades y unidades comerciales. Se enviará un pedido real.</p>
 {manifest?<><p className="px-3 text-xs">Entrega: {manifest.delivery}</p><ul className="mx-3 max-h-[45vh] overflow-auto divide-y rounded border p-2 text-sm">{manifest.lines.map((l,i)=><li className="flex items-center justify-between gap-2 py-1" key={i}><span>{l.product}</span><strong>{l.quantity} {l.unit}</strong></li>)}</ul></>:<p className="p-3" role="status">{error||statusText[status]||(busy?'Comprobando referencias…':'No hay una revisión válida.')}</p>}
 <div className="flex justify-center gap-2 p-3"><Button type="button" variant="secondary" instance="st-permanent-cancel" onClick={()=>setShow(false)}>Cancelar</Button><Button type="button" variant="primary" instance="st-permanent-confirm" disabled={busy||!manifest} onClick={()=>void act('confirm')}>Confirmar</Button></div>
 </Modal>
 </>;
}
