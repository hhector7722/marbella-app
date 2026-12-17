'use client';
import {useEffect,useRef,useState} from 'react';
import {Modal} from '@/components/ui/modal';
import {toast} from 'sonner';
import {OrderSendingProgress,finishOrderProgress} from './OrderSendingProgress';
import {Button} from '@/components/ui/button';
import {generateOrderPDF} from '@/utils/orders/pdf-generator';
import {pdfFirstPageToPngBlob} from '@/utils/orders/pdf-to-image';

const route='/api/orders/whatsapp-self-test';
const testItems=[{name:'Producto de prueba A',quantity:2,unit:'cajas',price:0,image:null},{name:'Producto de prueba B',quantity:3,unit:'unidades',price:0,image:null}];
export function WhatsAppOrderSelfTest({supplier}:{supplier:string}){
 const [enabled,setEnabled]=useState(false);
 const [confirm,setConfirm]=useState(false);
 const [sending,setSending]=useState(false);
 const [complete,setComplete]=useState(false);
 const used=useRef(false);
 useEffect(()=>{
  let alive=true;
  void fetch(route,{cache:'no-store'}).then(async r=>{if(alive&&r.ok){const data=await r.json();if(alive)setEnabled(data.enabled===true);}}).catch(()=>{});
  return()=>{alive=false};
 },[]);
 async function send(){
  if(used.current)return;
  used.current=true;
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
  finally{setSending(false);}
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
  {sending&&<OrderSendingProgress open complete={complete} instance="order-self-test-progress" />}
 </>;
}
