'use client';
import {useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Modal} from '@/components/ui/modal';
import {santaTeresaDispatch,santaTeresaReview,type DispatchStatus,type SantaTeresaReview} from '@/lib/orders/santateresa-dispatch-client';

export function SavedSantaTeresaDispatch({orderId}:{orderId:string}){
 const busyLock=useRef(false);
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false);
 const [review,setReview]=useState<SantaTeresaReview|null>(null);
 const [reviewFailed,setReviewFailed]=useState(false);
 const [result,setResult]=useState<DispatchStatus|null>(null);
 async function submit(checkOnly:boolean){
  if(busyLock.current)return;
  busyLock.current=true;
  setConfirm(false);
  setBusy(true);
  try{setResult(await santaTeresaDispatch(orderId,checkOnly,review?.fingerprint));}
  finally{setBusy(false);busyLock.current=false;}
 }
 async function openReview(){
  setReview(null);
  setReviewFailed(false);
  setConfirm(true);
  try{setReview(await santaTeresaReview(orderId));}
  catch{setReviewFailed(true);}
 }
 const checkOnly=!!result&&result.status!=='not_requested';
 return <>
  <Button type="button" variant="primary" instance="saved-santa-teresa-send" disabled={busy||result?.status==='confirmed'}
    onClick={()=>checkOnly?void submit(true):void openReview()}>
   {busy?'Enviando…':checkOnly?'Comprobar estado':'Enviar'}
  </Button>
  {busy&&<div role="status">Enviando…<div className="mt-2 h-2 rounded-full bg-blue-500 motion-safe:animate-pulse" role="progressbar" aria-label="Envío pendiente de confirmación"/></div>}
  {!busy&&checkOnly&&<p role="status">{result.status==='confirmed'?'Completado · Pedido '+result.providerNumber:
    result.status==='expired'?'La solicitud caducó sin enviarse.':'Envío sin confirmar. Comprueba el estado antes de intentar otro envío.'}</p>}
  <Modal open={confirm} onClose={()=>setConfirm(false)} title="¿Enviar a Santa Teresa?" layer="derived">
   <p className="p-3">Se registrará un pedido real en el portal de Santa Teresa. Revisa antes las cantidades.</p>
   {review ? <>
     <p className="px-3 text-xs">Entrega: {review.delivery}</p>
     <ul className="mx-3 max-h-[45vh] overflow-auto divide-y rounded border p-2 text-sm">
       {review.lines.map((line,i)=><li className="flex items-center justify-between gap-2 py-1" key={i}>
           <span>{line.product}</span><strong className="whitespace-nowrap">{line.quantity} {line.unit}</strong>
       </li>)}
     </ul>
   </> : <p className="p-3 text-sm" role="status">{reviewFailed?'No se pudo cargar la revisión.':'Cargando cantidades…'}</p>}
   <div className="flex justify-end gap-2 p-3">
    <Button type="button" variant="secondary" instance="saved-santa-teresa-cancel" onClick={()=>setConfirm(false)}>Cancelar</Button>
    <Button type="button" variant="primary" instance="saved-santa-teresa-confirm" disabled={!review} onClick={()=>void submit(false)}>Confirmar envío</Button>
   </div>
  </Modal>
 </>;
}
