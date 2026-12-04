'use client'
import {useEffect,useRef,useState} from 'react'
import {ReceiptText,Trash2,RefreshCw,Minus,ImageIcon} from 'lucide-react'
import {Modal} from '@/components/ui/modal'
import {Button} from '@/components/ui/button'
import type { MobileCatalogProduct } from '@/lib/staff/bdp-mobile-catalog'
import { CartaMenuProductPhoto } from '@/components/carta/CartaMenuProductPhoto'
import styles from './BdpOrderView.module.css'

type Line={id:number;plu:number;name:string;quantity:number;total:number;printed:boolean;details:string[]}
export type BdpAccountInspection={fingerprint:string;total:number;lines:Line[]}
type Operation='inspect'|'cancel-line'|'cancel-all'|'cancel-product'|'change-quantity'|'transfer-line'|'print-account'
type Request={requestKey:string;tableNumber:number;operation:Operation;fingerprint?:string;lineId?:number;lineIds?:number[];reason?:'Error'|'Proba';delta?:1|-1;printChange?:boolean;destination?:number;destinationFingerprint?:string}
type Job={status:'queued'|'executing'|'confirmed'|'rejected'|'expired'|'uncertain';table_number:number;result?:{detail?:string;inspection?:BdpAccountInspection}}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})

export function BdpTableManager({tableNumber,storageScope,disabled,inspectReady,ready,cancelLinePilotReady,extendedReady,cancelProductReady,agentBusy,products,onInspection,onBusyChange}:{tableNumber:number;storageScope:string|null;disabled:boolean;inspectReady:boolean;ready:boolean;cancelLinePilotReady:boolean;extendedReady:boolean;cancelProductReady:boolean;agentBusy:boolean;products:ReadonlyMap<number,MobileCatalogProduct>;onInspection:(value:BdpAccountInspection|null)=>void;onBusyChange:(value:boolean)=>void}){
 const storageKey='marbella-bdp-management-'+(storageScope?storageScope+'-':'')+tableNumber
 const [open,setOpen]=useState(false)
 const [view,setView]=useState<BdpAccountInspection|null>(null)
 const [pending,setPending]=useState<Request|null>(null)
 const [job,setJob]=useState<Job|null>(null)
 const [error,setError]=useState('')
 const [sending,setSending]=useState(false)
 const [reason,setReason]=useState<'Error'|'Proba'>('Error')
 const [printChange,setPrintChange]=useState(true)
 const [transferLine,setTransferLine]=useState<Line|null>(null)
 const [destination,setDestination]=useState('')
 const [destinationView,setDestinationView]=useState<{table:number;view:BdpAccountInspection}|null>(null)
 const needsInitialInspection=useRef(true)
 const restored=useRef(false)
 const inflight=useRef(false)
 const handled=useRef<string|null>(null)
 const pendingRef=useRef<Request|null>(null)
 const received=(next:Request)=>{pendingRef.current=next;setPending(next)}
 const clear=()=>{try{localStorage.removeItem(storageKey)}catch{};pendingRef.current=null;setPending(null)}
 const recover=()=>{
   try{const value=JSON.parse(localStorage.getItem(storageKey)??'null') as Request|null;if(value?.requestKey&&(value.tableNumber===tableNumber||value.operation==='inspect')){received(value);return true}}catch{}
   return false
 }
 const submit=async(next:Request)=>{
   if(inflight.current)return
   if(next.operation!=='inspect'&&!ready&&!cancelLinePilotReady){setError('Las modificaciones de cuenta no están disponibles.');return}
   const recovering=pendingRef.current?.requestKey===next.requestKey
   inflight.current=true;setSending(true);setError('')
   try{
     localStorage.setItem(storageKey,JSON.stringify(next));received(next)
     const res=await fetch('/api/staff/bdp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)})
     const data=await res.json()
     if(!res.ok){
       if(res.status===400||res.status===401||(!recovering&&(data.code==='BDP_CLOCK_REQUIRED'||(next.operation==='inspect'&&res.status===409)))){clear()}
       throw Error(data.error??'No se pudo registrar la operación')
     }
     setJob(data.job)
   }catch(e){setError(e instanceof Error?e.message:'No se pudo comprobar el estado de la operación.')}
   finally{inflight.current=false;setSending(false)}
 }
 const testLine = view?.lines.length === 1 ? view.lines[0] : null
 const pilotCanCancel = cancelLinePilotReady && testLine?.plu === 1 && testLine.quantity === 1 && testLine.printed && testLine.details.length === 0 && testLine.total === 1.6 && view?.total === 1.6
 const cancellationReason = ready ? reason : 'Proba'
 const canCancelLine = (line?:Line) => ready || (pilotCanCancel && line?.id === testLine?.id)
 const start=(operation:Operation,line?:Line,delta?:1|-1,lineIds?:number[])=>{
   if((operation==='inspect'?(!inspectReady||agentBusy):operation==='cancel-line'?!canCancelLine(line):!ready)||inflight.current||pendingRef.current)return
   if(operation!=='inspect'){
      if(!view||!view.lines.length)return
      if(operation==='cancel-product'&&!cancelProductReady)return
      if(['change-quantity','transfer-line','print-account'].includes(operation)&&!extendedReady)return
      if(operation==='transfer-line'&&(!destinationView||!line||destinationView.table!==Number(destination)||!view.lines.some(x=>x.id===line.id&&JSON.stringify(x)===JSON.stringify(line)))){setError('La línea ha cambiado. Selecciona de nuevo el producto.');setTransferLine(null);setDestinationView(null);return}
      const msg=operation==='cancel-all'?'¿Anular TODOS los productos de la mesa '+tableNumber+' por '+reason+'? BDP registrará las anulaciones.':operation==='cancel-product'?'¿Eliminar todas las unidades de '+line?.name+' por '+cancellationReason+'?':operation==='cancel-line'?'¿Anular '+line?.quantity+' × '+line?.name+' por '+cancellationReason+'?':operation==='change-quantity'?'¿Cambiar '+line?.name+' a '+((line?.quantity??0)+(delta??0))+' unidades?':operation==='transfer-line'?'¿Traspasar '+line?.quantity+' × '+line?.name+' a la mesa '+destination+'?':'¿Solicitar el comprobante de la mesa '+tableNumber+' a BDP?'
      if(!window.confirm(msg))return
   }
   setJob(null)
   const next:Request={requestKey:crypto.randomUUID(),tableNumber,operation,...(operation!=='inspect'?{fingerprint:view!.fingerprint}:{}),...(operation==='cancel-all'||operation==='cancel-line'||operation==='cancel-product'?{reason:cancellationReason}:{}),...(line?{lineId:line.id}:{}),...(lineIds?{lineIds}:{}),...(operation==='change-quantity'?{delta,printChange}:{}),...(operation==='transfer-line'?{destination:Number(destination),destinationFingerprint:destinationView!.view.fingerprint}:{})}
   void submit(next)
 }
 const inspectDestination=()=>{
   const number=Number(destination)
   if(!extendedReady||inflight.current||pendingRef.current||!Number.isSafeInteger(number)||number<1||number>9999||number===tableNumber){setError('Introduce otra mesa válida');return}
   setJob(null);setDestinationView(null)
   void submit({requestKey:crypto.randomUUID(),tableNumber:number,operation:'inspect'})
 }
 const show=()=>{
   if(disabled)return
   setOpen(true);setTransferLine(null);setDestinationView(null);setDestination('')
   if(!view&&!pendingRef.current)needsInitialInspection.current=true
 }
 useEffect(()=>{
   if(!restored.current){restored.current=true;if(recover()){needsInitialInspection.current=false;return}}
   if(disabled||agentBusy||!inspectReady||!needsInitialInspection.current||inflight.current||pendingRef.current)return
   needsInitialInspection.current=false
   start('inspect')
 })
 useEffect(()=>{
   if(!pending)return
   let stopped=false,running=false
   const poll=async()=>{
     if(running)return
     running=true
     try{
       const res=await fetch('/api/staff/bdp?requestKey='+encodeURIComponent(pending.requestKey),{cache:'no-store'})
       const data=await res.json()
       if(!res.ok)throw Error(data.error??'No se pudo consultar la operación')
       if(!stopped)setJob(data.job??null)
     }catch(e){if(!stopped)setError(e instanceof Error?e.message:'No se pudo consultar la operación')}
     finally{running=false}
   }
   void poll();const timer=setInterval(()=>void poll(),1500)
   return()=>{stopped=true;clearInterval(timer)}
 },[pending])
 useEffect(()=>{
   if(!pending||!job||handled.current===pending.requestKey)return
   if(job.table_number!==pending.tableNumber){setError('La operación corresponde a otra mesa');return}
   if(job.status==='confirmed'){
      handled.current=pending.requestKey
      if(!job.result?.inspection){setError('BDP no devolvió el estado de la mesa. Consulta de nuevo.');setView(null)}else if(pending.operation==='inspect'&&pending.tableNumber!==tableNumber){setDestinationView({table:pending.tableNumber,view:job.result.inspection});setDestination(String(pending.tableNumber));setError('')}else{setView(job.result.inspection);setError('');setTransferLine(null);setDestinationView(null);setDestination('')}
      clear()
   }else if(job.status==='rejected'||job.status==='expired'){
      handled.current=pending.requestKey;setError(job.result?.detail??'Operación no ejecutada');setView(null);clear()
   }else if(job.status==='uncertain'){setError(job.result?.detail??'Resultado incierto: comprobar BDP. No repetir.')}
 // The effect only processes a newly observed terminal job once.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[pending,job,tableNumber])
 const productGroups: {line:Line; ids:number[]; quantity:number; total:number}[]=[]
 const equivalentProducts=new Map<string,(typeof productGroups)[number]>()
 for(const line of view?.lines??[]) {
   const key=line.quantity===1 ? JSON.stringify([line.plu,line.name,line.total,line.printed,line.details]) : null
   const group=key===null?undefined:equivalentProducts.get(key)
   if(group){group.ids.push(line.id);group.quantity+=line.quantity;group.total+=line.total}
   else {
     const next={line,ids:[line.id],quantity:line.quantity,total:line.total}
     productGroups.push(next)
     if(key!==null)equivalentProducts.set(key,next)
   }
 }
 const working=!!pending||sending
 useEffect(()=>onInspection(view),[view,onInspection])
 useEffect(()=>onBusyChange(working),[working,onBusyChange])
 return <>
   <button type="button" className={styles.orderNoteButton} disabled={disabled} aria-label="Consultar y gestionar cuenta de BDP" title="Cuenta BDP" onClick={show}><ReceiptText size={16}/></button>
   <Modal
     open={open}
     onClose={()=>setOpen(false)}
     title={'Mesa '+tableNumber}
     scheme="dark"
     variant="amplify"
     instance="bdp-table-management"
     headerTrailing={<button type="button" className={styles.manageHeaderRefresh} title="Actualizar cuenta" aria-label="Actualizar cuenta" disabled={working||agentBusy||!inspectReady} onClick={()=>start('inspect')}><RefreshCw size={17}/></button>}
     footer={view&&<div className={styles.manageFooter}>
       <div><span>Total</span><strong>{money(view.total)}</strong></div>
       {view.lines.length>0&&ready&&<button type="button" className={styles.manageCancelAccount} disabled={working} onClick={()=>start('cancel-all')}>Anular cuenta</button>}
     </div>}
   >
     <div className={styles.manageBody}>
       {working&&<div role="status">{job?.status==='uncertain'?'Resultado incierto: revisar en TPV':job?.status==='executing'?'En TPV1…':job?.status==='queued'?'En cola…':'Consultando BDP…'}</div>}
       {error&&<p role="alert" className={styles.manageError}>{error}</p>}
       {working&&!job&&!sending&&pending&&<Button type="button" variant="secondary" instance="bdp-management-retry" onClick={()=>void submit(pending)}>Recuperar petición</Button>}
       {!working&&!inspectReady&&<p>BDP no disponible.</p>}
       {view&&view.lines.length>0&&<>
         {ready&&<label className={styles.manageReason}>Motivo <select value={reason} onChange={e=>setReason(e.target.value as 'Error'|'Proba')} disabled={working}><option>Error</option><option>Proba</option></select></label>}
         {extendedReady&&<><Button type="button" variant="secondary" instance="bdp-print-account" disabled={working} onClick={()=>start('print-account')}><ReceiptText size={14}/> Comprobante</Button><label className={styles.manageReason}><input type="checkbox" checked={printChange} onChange={e=>setPrintChange(e.target.checked)} disabled={working}/> Avisar a impresoras</label></>}
         <div className={styles.manageLines}>
           {productGroups.map(({line,ids,quantity,total})=>{
             const product=products.get(line.plu)
             const separateUnits=ids.length>1
             const canDecrease=separateUnits?canCancelLine(line):extendedReady&&line.details.length===0
             const canRemove=separateUnits?cancelProductReady:canCancelLine(line)
             return <div key={line.id} className={styles.manageLine} data-element="bdp-account-line" data-multiple={quantity>1} data-design-exception="surface:acabado satinado compartido con las tarjetas del modal de horario">
               <span className={styles.managePhoto} aria-hidden="true">{product?.photo_url?<CartaMenuProductPhoto src={product.photo_url} alt="" articuloId={product.id} scale={product.carta_photo_scale} squareLayout/>:<ImageIcon size={17}/>}</span>
               <div className={styles.manageProduct}><strong>{quantity}× {line.name}</strong>{line.details.map((detail,index)=><span key={index}>{detail}</span>)}</div>
               <div className={styles.managePrices}>{quantity>1&&<span className={styles.manageUnitPrice} aria-label={'Precio unitario '+money(total/quantity)}>{money(total/quantity)}</span>}<span className={styles.managePrice} aria-label={'Total de línea '+money(total)}>{money(total)}</span></div>
               <div className={styles.manageActions}>
                 {quantity>1&&<button type="button" disabled={working||!canDecrease} title={canDecrease?'Restar una unidad':'TPV1 no admite restar esta unidad'} aria-label={'Restar una unidad de '+line.name} onClick={()=>separateUnits?start('cancel-line',line):start('change-quantity',line,-1)}><Minus size={17}/></button>}
                 <button type="button" data-action="delete" disabled={working||!canRemove} title={quantity>1?'Eliminar todas las unidades':'Eliminar producto'} aria-label={(quantity>1?'Eliminar todas las unidades de ':'Eliminar ')+line.name} onClick={()=>separateUnits?start('cancel-product',line,undefined,ids):start('cancel-line',line)}><Trash2 size={17}/></button>
                 {extendedReady&&<button type="button" disabled={working} aria-label={'Traspasar '+line.name} onClick={()=>{setTransferLine(line);setDestination('');setDestinationView(null)}}>↗</button>}
               </div>
             </div>
           })}
         </div>
       </>}
       {transferLine&&view&&<div className={styles.modifierEditor}><strong>{transferLine.quantity}× {transferLine.name}</strong><label className={styles.manageReason}>Mesa destino <input className={styles.modifierInput} inputMode="numeric" value={destination} disabled={working} onChange={e=>{setDestination(e.target.value.replace(/\D/g,''));setDestinationView(null)}}/></label><Button type="button" variant="secondary" instance="bdp-transfer-check" disabled={working} onClick={inspectDestination}>Consultar destino</Button>{destinationView&&<Button type="button" variant="primary" instance="bdp-transfer-confirm" disabled={working||!extendedReady} onClick={()=>start('transfer-line',transferLine)}>Traspasar</Button>}<Button type="button" variant="secondary" instance="bdp-transfer-cancel" disabled={working} onClick={()=>setTransferLine(null)}>Cancelar</Button></div>}
     </div>
   </Modal>
 </>
}
