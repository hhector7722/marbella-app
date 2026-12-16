'use client';
import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Modal} from '@/components/ui/modal';
import {santaTeresaDispatch,santaTeresaReview,type DispatchStatus,type SantaTeresaReview} from '@/lib/orders/santateresa-dispatch-client';

export function SavedSantaTeresaDispatch({orderId}:{orderId:string}){
 const busyLock=useRef(false);
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false);
 const [progressOpen,setProgressOpen]=useState(false);
 const [fill,setFill]=useState(0);
 const [review,setReview]=useState<SantaTeresaReview|null>(null);
 const [reviewFailed,setReviewFailed]=useState(false);
 const [result,setResult]=useState<DispatchStatus|null>(null);
 const confirmed=result?.status==='confirmed' && Boolean(result.providerNumber);
 useEffect(()=>{
  if(!busy)return;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start=performance.now();
  const advance=()=>setFill(reduced?35:Math.min(89,89*(1-Math.exp(-(performance.now()-start)/4300))));
  advance();
  if(reduced)return;
  const timer=window.setInterval(advance,120);
  return ()=>window.clearInterval(timer);
 },[busy]);
 async function submit(checkOnly:boolean){
  if(busyLock.current)return;
  busyLock.current=true;
  setConfirm(false);
  setFill(0);
  setResult(null);
  setProgressOpen(true);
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
  <Modal open={progressOpen} onClose={()=>{if(!busy)setProgressOpen(false);}}
    title="Progreso del envío" layer="system" instance="saved-santa-teresa-progress"
    dismissScope="self" hideHeader hideCloseButton closeOnBackdrop={false} fullBleedBody>
   <div data-kpi-tone="sales" className="ventas-kpi-primary flex flex-col items-center gap-5 px-7 py-8 text-center text-white">
    <div role="status" aria-live="polite">
     <h2 className="text-xl font-extrabold">{busy?'Cargando…':confirmed?'Completado':'Envío sin confirmar'}</h2>
     <p className="mt-1 text-sm text-white/90">{busy?'Enviando a Santa Teresa':confirmed?'Pedido de Santa Teresa n.º '+result.providerNumber:
       result?.status==='expired'?'La solicitud caducó sin enviarse.':'Comprueba el estado antes de intentar otro envío.'}</p>
    </div>
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white" role="progressbar"
     aria-label={confirmed?'Envío confirmado':'Progreso del envío'} aria-valuenow={confirmed?100:undefined}>
     <div className="h-full rounded-full bg-[#39D49A] motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out"
      style={{width:(confirmed?100:fill)+'%'}} />
    </div>
    {!busy&&<Button type="button" variant="secondary" instance="saved-santa-teresa-progress-close"
     onClick={()=>setProgressOpen(false)}>Cerrar</Button>}
   </div>
  </Modal>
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
