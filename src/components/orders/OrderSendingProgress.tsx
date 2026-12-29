'use client';
import {useEffect,useState} from 'react';
import {Modal} from '@/components/ui/modal';
import {Button} from '@/components/ui/button';

const PENDING_FILL = 88;
const PENDING_MS = 11_000;
const COMPLETE_MS = 560;
const COMPLETION_HOLD_MS = 100;

function SendingProgressBar({complete}:{complete:boolean}){
 const [started,setStarted]=useState(false);
 useEffect(()=>{
  if(complete)return;
  // Paint zero before starting one uninterrupted browser transition.
  let startFrame=0;
  const initialFrame=window.requestAnimationFrame(()=>{
   startFrame=window.requestAnimationFrame(()=>setStarted(true));
  });
  return ()=>{
   window.cancelAnimationFrame(initialFrame);
   window.cancelAnimationFrame(startFrame);
  };
 },[complete]);
 return (
  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white ring-1 ring-black/5" role="progressbar"
   aria-label={complete?"Enviado":"Enviando"} aria-valuenow={complete?100:undefined}>
   <div className="h-full rounded-full bg-[#39D49A] motion-safe:transition-[width] motion-safe:ease-out"
    style={{width:(complete?100:started?PENDING_FILL:0)+'%',transitionDuration:(complete?COMPLETE_MS:PENDING_MS)+'ms'}} />
  </div>
 );
}

export type OrderDispatchOutcome = {title:string;message:string;sent:boolean};

export function OrderSendingProgress({open,complete,instance,outcome,onResultClose}:{open:boolean;complete:boolean;instance:string;outcome?:OrderDispatchOutcome|null;onResultClose?:()=>void}){
 const canClose=!!outcome&&!!onResultClose;
 const title=outcome?.title??(complete?'Enviado':'Enviando');

 return (
  <Modal open={open} onClose={()=>{}} title={title} layer="system" instance={instance}
   containerClassName="order-sending-modal" dismissScope="self"
   hideHeader hideCloseButton closeOnBackdrop={false} fullBleedBody>
   <div className="flex min-h-36 w-full flex-none flex-col items-center justify-center gap-5 px-8 py-6 text-white">
    <h2 className="text-center text-xl font-extrabold tracking-tight" role="status">{title}</h2>
    {open&&(!outcome||outcome.sent)&&<SendingProgressBar complete={complete} />}
    {outcome&&<p className="text-center text-sm">{outcome.message}</p>}
    {canClose&&<Button type="button" variant="primary" instance={`${instance}-accept`} onClick={onResultClose}>Aceptar</Button>}
   </div>
  </Modal>
 );
}

export async function finishOrderProgress(){
 await new Promise(resolve=>window.setTimeout(resolve,window.matchMedia('(prefers-reduced-motion: reduce)').matches?80:COMPLETE_MS+COMPLETION_HOLD_MS));
}
