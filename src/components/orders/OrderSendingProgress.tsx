'use client';
import {useEffect,useState} from 'react';
import {Modal} from '@/components/ui/modal';

export function OrderSendingProgress({open,complete,instance}:{open:boolean;complete:boolean;instance:string}){
 const [fill,setFill]=useState(0);
 useEffect(()=>{
  if(!open||complete)return;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start=performance.now();
  const advance=()=>setFill(reduced?35:Math.min(89,89*(1-Math.exp(-(performance.now()-start)/4300))));
  advance();
  if(reduced)return;
  const timer=window.setInterval(advance,100);
  return ()=>window.clearInterval(timer);
 },[open,complete]);
 return (
  <Modal open={open} onClose={()=>{}} title="Enviando" layer="system" instance={instance}
   dismissScope="self" hideHeader hideCloseButton closeOnBackdrop={false} fullBleedBody>
   <div data-kpi-tone="sales" className="ventas-kpi-primary flex h-36 w-full flex-none flex-col items-center justify-center gap-5 rounded-2xl border border-white/15 px-8 text-white ring-1 ring-inset ring-white/15">
    <h2 className="text-center text-xl font-extrabold tracking-tight">Enviando</h2>
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white ring-1 ring-black/5" role="progressbar"
     aria-label="Enviando" aria-valuenow={complete?100:undefined}>
     <div className="h-full rounded-full bg-[#39D49A] motion-safe:transition-[width] motion-safe:duration-[340ms] motion-safe:ease-out"
      style={{width:(complete?100:fill)+'%'}} />
    </div>
   </div>
  </Modal>
 );
}

export async function finishOrderProgress(){
 await new Promise(resolve=>window.setTimeout(resolve,window.matchMedia('(prefers-reduced-motion: reduce)').matches?80:380));
}
