'use client';
import {useEffect,useRef,useState} from 'react';
import {toast} from 'sonner';
import {OrderSendingProgress,finishOrderProgress} from './OrderSendingProgress';
import {Button} from '@/components/ui/button';
import {generateOrderPDF} from '@/utils/orders/pdf-generator';
import {pdfFirstPageToPngBlob} from '@/utils/orders/pdf-to-image';

const route='/api/orders/whatsapp-self-test';
const testItems=[{name:'Producto de prueba A',quantity:2,unit:'cajas',price:0,image:null},{name:'Producto de prueba B',quantity:3,unit:'unidades',price:0,image:null}];
export function WhatsAppOrderSelfTest({supplier,disabled=false}:{supplier:string;disabled?:boolean}){
 const [enabled,setEnabled]=useState(false);
 const [confirm,setConfirm]=useState(false);
 const [checking,setChecking]=useState(false);
 const [sending,setSending]=useState(false);
 const [complete,setComplete]=useState(false);
 const used=useRef(false);
 useEffect(()=>{
  let alive=true;
  void fetch(route,{cache:'no-store'}).then(async r=>{if(alive&&r.ok){const data=await r.json();if(alive)setEnabled(data.enabled===true);}}).catch(()=>{});
  return()=>{alive=false};
 },[]);
 async function send(){
  if(used.current||disabled)return;
  used.current=true;
  setChecking(true);
  setConfirm(false);
  try{
   const status=await fetch(route,{cache:'no-store',signal:AbortSignal.timeout(6000)});
   if(!status.ok)throw Error('No se pudo comprobar la prueba.');
   if((await status.json()).windowOpen!==true){
    toast.error('La ventana de prueba está cerrada. No se ha enviado nada.');
    used.current=false;
    return;
   }
   setComplete(false);
   setSending(true);
   const pdf=await generateOrderPDF({supplierName:'PRUEBA · '+supplier,orderNumber:'PRUEBA · NO TRAMITAR',items:testItems});
   const png=await pdfFirstPageToPngBlob(pdf);
   if(!png)throw Error('Sin imagen');
   const r=await fetch(route,{method:'POST',headers:{'Content-Type':'image/png'},body:png,signal:AbortSignal.timeout(10000)});
   if(!r.ok){const e=await r.json();throw Error(e.error||'No se pudo registrar la prueba');}
   const {id}=await r.json();
   if(typeof id!=='string')throw Error('Prueba no registrada');
   for(let i=0;i<30;i++){
    const s=await fetch(route+'?'+new URLSearchParams({id}),{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!s.ok)throw Error('Estado desconocido');
    const {state}=await s.json();
    if(state==='sent'){setComplete(true);await finishOrderProgress();return;}
    if(!['queued','claimed'].includes(state))break;
    await new Promise(resolve=>setTimeout(resolve,3000));
   }
   throw Error('Envío sin confirmar. Revisa tu chat antes de volver a probar.');
  }catch (error){toast.error(error instanceof Error ? error.message : 'Envío sin confirmar. Revisa tu chat antes de volver a probar.');}
  finally{setSending(false);setChecking(false);}
 }
 if(!enabled)return null;
 return <>
  <div className="mt-3">
   {!confirm ? <Button type="button" variant="secondary" instance="order-self-test-open" disabled={disabled||checking||used.current} onClick={()=>setConfirm(true)}>Probar en mi WhatsApp</Button> :
    <div role="group" aria-label="Confirmar prueba privada" className="flex flex-col gap-2">
     <p className="text-sm">La imagen de prueba irá solo a tu WhatsApp. No se guardará ningún pedido ni se avisará al proveedor.</p>
     <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" instance="order-self-test-cancel" onClick={()=>setConfirm(false)}>Cancelar</Button>
      <Button type="button" variant="primary" instance="order-self-test-confirm" disabled={disabled} onClick={()=>void send()}>Confirmar prueba</Button>
     </div>
    </div>}
  </div>
  {sending&&<OrderSendingProgress open complete={complete} instance="order-self-test-progress" />}
 </>;
}
