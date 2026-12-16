'use client';
import {useEffect,useRef,useState} from 'react';
import {Modal} from '@/components/ui/modal';
import {Button} from '@/components/ui/button';
import {generateOrderPDF} from '@/utils/orders/pdf-generator';
import {pdfFirstPageToPngBlob} from '@/utils/orders/pdf-to-image';

const route='/api/orders/whatsapp-self-test';
const testItems=[{name:'Producto de prueba A',quantity:2,unit:'cajas',price:0,image:null},{name:'Producto de prueba B',quantity:3,unit:'unidades',price:0,image:null}];
export function WhatsAppOrderSelfTest({supplier}:{supplier:string}){
 const [enabled,setEnabled]=useState(false);
 const [confirm,setConfirm]=useState(false);
 const [stage,setStage]=useState<'idle'|'sending'|'sent'|'failed'>('idle');
 const [fill,setFill]=useState(0);
 const used=useRef(false);
 useEffect(()=>{
  let alive=true;
  void fetch(route,{cache:'no-store'}).then(async r=>{if(alive&&r.ok){const data=await r.json();if(alive)setEnabled(data.enabled===true);}}).catch(()=>{});
  return()=>{alive=false};
 },[]);
 useEffect(()=>{
  if(stage!=='sending')return;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start=performance.now();
  const advance=()=>setFill(reduced?35:Math.min(89,89*(1-Math.exp(-(performance.now()-start)/4300))));
  advance();
  if(reduced)return;
  const timer=window.setInterval(advance,120);
  return()=>window.clearInterval(timer);
 },[stage]);
 async function send(){
  if(used.current)return;
  used.current=true;
  setConfirm(false);
  setFill(0);
  setStage('sending');
  try{
   const pdf=await generateOrderPDF({supplierName:'PRUEBA · '+supplier,orderNumber:'PRUEBA · NO TRAMITAR',items:testItems});
   const png=await pdfFirstPageToPngBlob(pdf);
   if(!png)throw Error('Sin imagen');
   const r=await fetch(route,{method:'POST',headers:{'Content-Type':'image/png'},body:png,signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error('No se pudo registrar la prueba');
   const {id}=await r.json();
   if(typeof id!=='string')throw Error('Prueba no registrada');
   for(let i=0;i<30;i++){
    const s=await fetch(route+'?'+new URLSearchParams({id}),{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!s.ok)throw Error('Estado desconocido');
    const {state}=await s.json();
    if(state==='sent'){setStage('sent');return;}
    if(!['queued','claimed'].includes(state))break;
    await new Promise(resolve=>setTimeout(resolve,3000));
   }
   setStage('failed');
  }catch{setStage('failed');}
 }
 if(!enabled)return null;
 return <>
  <Button type="button" variant="secondary" instance="order-self-test-open" disabled={used.current} onClick={()=>setConfirm(true)}>Probar en mi WhatsApp</Button>
  <Modal open={confirm} onClose={()=>setConfirm(false)} title="¿Enviar una prueba a tu WhatsApp?" layer="derived" dismissScope="self">
   <p className="p-3">Recibirás una imagen con el formato de pedido y dos productos ficticios. El proveedor no recibirá nada y no se guardará ningún pedido.</p>
   <div className="flex justify-end gap-2 p-3">
    <Button type="button" variant="secondary" instance="order-self-test-cancel" onClick={()=>setConfirm(false)}>Cancelar</Button>
    <Button type="button" variant="primary" instance="order-self-test-confirm" onClick={()=>void send()}>Confirmar prueba</Button>
   </div>
  </Modal>
  <Modal open={stage!=='idle'} onClose={()=>{if(stage!=='sending')setStage('idle')}} title="Progreso del envío de prueba"
    instance="order-self-test-progress" layer="system" dismissScope="self" hideCloseButton hideHeader closeOnBackdrop={false} fullBleedBody>
   <div className="ventas-kpi-primary flex flex-col items-center gap-5 px-7 py-8 text-center text-white" data-kpi-tone="sales">
    <div role="status" aria-live="polite">
     <h2 className="text-xl font-extrabold">{stage==='sending'?'Cargando…':stage==='sent'?'Completado':'Envío sin confirmar'}</h2>
     <p className="mt-1 text-sm text-white/90">{stage==='sending'?'Enviando a tu propio WhatsApp':stage==='sent'?'Mira el chat contigo mismo':'Revisa tu chat antes de repetir la prueba.'}</p>
    </div>
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white" role="progressbar" aria-label="Progreso de la prueba" aria-valuenow={stage==='sent'?100:undefined}>
     <div className="h-full rounded-full bg-[#39D49A] motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out" style={{width:(stage==='sent'?100:fill)+'%'}}/>
    </div>
    {stage!=='sending'&&<Button type="button" variant="secondary" instance="order-self-test-close" onClick={()=>setStage('idle')}>Cerrar</Button>}
   </div>
  </Modal>
 </>;
}
