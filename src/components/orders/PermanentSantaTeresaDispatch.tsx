'use client';
import './order-summary-sales.css';
import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Modal} from '@/components/ui/modal';
import {LoadingSpinner} from '@/components/ui/LoadingSpinner';
import {ConfirmModal} from '@/components/ui/ConfirmModal';
import {OrderSendingProgress,type OrderDispatchOutcome} from './OrderSendingProgress';
import {santaTeresaReview,santaTeresaSend,santaTeresaStatus} from '@/lib/orders/santateresa-permanent-client';
import type {WhatsappSupplierReview} from '@/lib/orders/whatsapp-supplier-client';

export function PermanentSantaTeresaDispatch({orderId}:{orderId:string}){
 const lock=useRef(false),mounted=useRef(true);
 const [status,setStatus]=useState('loading'),[review,setReview]=useState<WhatsappSupplierReview|null>(null);
 const [preparing,setPreparing]=useState(false),[sending,setSending]=useState(false);
 const [outcome,setOutcome]=useState<OrderDispatchOutcome|null>(null);
 useEffect(()=>{mounted.current=true;santaTeresaStatus(orderId).then(r=>{if(mounted.current)setStatus(r.status)});return()=>{mounted.current=false}},[orderId]);
 function present(s:string,number?:string){
  const outcomes:Record<string,OrderDispatchOutcome>={
   sent:{title:'Enviado',message:'Pedido registrado en Santa Teresa.'+(number?' Nº '+number:''),sent:true},
   review_requested:{title:'Revisión pendiente',message:'El pedido todavía no se ha enviado.',sent:false},
   preview_claimed:{title:'Revisión pendiente',message:'El pedido todavía no se ha enviado.',sent:false},
   queued:{title:'En espera',message:'El pedido está en cola. Comprueba el estado antes de enviarlo por otro medio.',sent:false},
   claimed:{title:'Pendiente de confirmación',message:'Comprueba el estado; no repitas el envío.',sent:false},
   blocked:{title:'No enviado',message:'No se pudieron verificar todas las referencias o cantidades.',sent:false},
   expired:{title:'No enviado',message:'La solicitud caducó sin enviarse.',sent:false},
   changed:{title:'Pedido modificado',message:'Vuelve a revisar las cantidades antes de confirmar.',sent:false},
   unavailable:{title:'No enviado',message:'No se pudo activar el agente de Santa Teresa.',sent:false},
   uncertain:{title:'Envío sin confirmar',message:'No se reenviará automáticamente.',sent:false},
   unknown:{title:'Estado no disponible',message:'Comprueba el estado antes de enviar por otro medio.',sent:false}
  };
  setOutcome(outcomes[s]??outcomes.unknown);
 }
 const checkOnly=['queued','claimed','uncertain','unknown','sent'].includes(status);
 async function prepare(){
  if(lock.current)return;lock.current=true;setPreparing(true);setOutcome(null);setReview(null);
  try{
   const r=checkOnly?await santaTeresaStatus(orderId):await santaTeresaReview(orderId);
   if(!mounted.current)return;
   setStatus(r.status);
   if(r.status==='ready'&&r.review)setReview(r.review);
   else if(r.status!=='not_requested')present(r.status,r.providerNumber);
  }finally{if(mounted.current)setPreparing(false);lock.current=false;}
 }
 async function confirm(){
  if(lock.current||!review)return;lock.current=true;const fingerprint=review.review;setReview(null);setOutcome(null);setSending(true);
  try{
   const r=await santaTeresaSend(orderId,fingerprint);
   if(mounted.current){setStatus(r.status);present(r.status,r.providerNumber);}
  }finally{if(mounted.current)setSending(false);lock.current=false;}
 }
 return <>
  <Button type="button" variant="primary" instance="st-permanent-send" disabled={preparing||sending||!!review||!!outcome||status==='loading'||status==='sent'} onClick={()=>void prepare()}>
   {status==='sent'?'Enviado':checkOnly?'Comprobar estado':'Enviar'}
  </Button>
  <Modal open={preparing} onClose={()=>{}} title="Preparando pedido" variant="compact" layer="system" scheme="dark" instance="st-history-preparing" containerClassName="order-sending-modal" hideHeader hideCloseButton closeOnBackdrop={false} fullBleedBody>
   <div className="flex min-h-36 w-full flex-col items-center justify-center gap-5 px-8 py-6 text-white" role="status" aria-live="polite">
    <LoadingSpinner size="xl" className="text-white"/><p className="text-center text-lg font-semibold">Preparando pedido…</p>
   </div>
  </Modal>
  <ConfirmModal open={!!review&&!preparing&&!sending} onClose={()=>setReview(null)} title="Confirmar envío" confirmLabel="Confirmar" cancelLabel="Cancelar" hideHeader hideCloseButton buttonsAlign="center" confirmVariant="primary" instance="st-history-confirm" confirming={sending} scheme="dark" onConfirm={()=>void confirm()}>
   {review&&<div className="space-y-3 text-sm text-ds-texto-invertido"><p className="py-2 text-left text-base font-semibold">Confirmar envío</p><ul className="max-h-[40vh] overflow-y-auto divide-y divide-white/20">{review.items.map((row,i)=><li key={i} className="flex items-start justify-between gap-3 py-2"><span>{row.name}</span><strong className="shrink-0">{row.quantity} {row.unit}</strong></li>)}</ul></div>}
  </ConfirmModal>
  {(sending||outcome)&&<OrderSendingProgress open complete={outcome?.sent===true} instance="st-history-progress" outcome={outcome} onResultClose={sending?undefined:()=>setOutcome(null)}/>}
 </>;
}
