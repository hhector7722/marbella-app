'use client'
import {useEffect,useRef,useState} from 'react'
import {ReceiptText,Trash2,RefreshCw} from 'lucide-react'
import {Modal} from '@/components/ui/modal'
import {Button} from '@/components/ui/button'
import styles from './BdpOrderView.module.css'

type Line={id:number;plu:number;name:string;quantity:number;total:number;printed:boolean;details:string[]}
type Inspection={fingerprint:string;total:number;lines:Line[]}
type Operation='inspect'|'cancel-line'|'cancel-all'|'change-quantity'|'transfer-line'|'print-account'
type Request={requestKey:string;tableNumber:number;operation:Operation;fingerprint?:string;lineId?:number;reason?:'Error'|'Proba';delta?:1|-1;printChange?:boolean;destination?:number;destinationFingerprint?:string}
type Job={status:'queued'|'executing'|'confirmed'|'rejected'|'expired'|'uncertain';table_number:number;result?:{detail?:string;inspection?:Inspection}}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})

export function BdpTableManager({tableNumber,storageScope,disabled,inspectReady,ready,cancelLinePilotReady,extendedReady,onCancelled}:{tableNumber:number;storageScope:string|null;disabled:boolean;inspectReady:boolean;ready:boolean;cancelLinePilotReady:boolean;extendedReady:boolean;onCancelled?:()=>void}){
 const storageKey='marbella-bdp-management-'+(storageScope?storageScope+'-':'')+tableNumber
 const [open,setOpen]=useState(false)
 const [view,setView]=useState<Inspection|null>(null)
 const [pending,setPending]=useState<Request|null>(null)
 const [job,setJob]=useState<Job|null>(null)
 const [error,setError]=useState('')
 const [sending,setSending]=useState(false)
 const [reason,setReason]=useState<'Error'|'Proba'>('Error')
 const [printChange,setPrintChange]=useState(true)
 const [transferLine,setTransferLine]=useState<Line|null>(null)
 const [destination,setDestination]=useState('')
 const [destinationView,setDestinationView]=useState<{table:number;view:Inspection}|null>(null)
 const needsInitialInspection=useRef(false)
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
       if(res.status===400||res.status===401||(!recovering&&data.code==='BDP_CLOCK_REQUIRED')){clear()}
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
 const start=(operation:Operation,line?:Line,delta?:1|-1)=>{
   if((operation==='inspect'?!inspectReady:operation==='cancel-line'?!canCancelLine(line):!ready)||inflight.current||pendingRef.current)return
   if(operation!=='inspect'){
      if(!view||!view.lines.length)return
      if(['change-quantity','transfer-line','print-account'].includes(operation)&&!extendedReady)return
      if(operation==='transfer-line'&&(!destinationView||!line||destinationView.table!==Number(destination)||!view.lines.some(x=>x.id===line.id&&JSON.stringify(x)===JSON.stringify(line)))){setError('La línea ha cambiado. Selecciona de nuevo el producto.');setTransferLine(null);setDestinationView(null);return}
      const msg=operation==='cancel-all'?'¿Anular TODOS los productos de la mesa '+tableNumber+' por '+reason+'? BDP registrará las anulaciones.':operation==='cancel-line'?'¿Anular '+line?.quantity+' × '+line?.name+' por '+cancellationReason+'?':operation==='change-quantity'?'¿Cambiar '+line?.name+' a '+((line?.quantity??0)+(delta??0))+' unidades?':operation==='transfer-line'?'¿Traspasar '+line?.quantity+' × '+line?.name+' a la mesa '+destination+'?':'¿Solicitar el comprobante de la mesa '+tableNumber+' a BDP?'
      if(!window.confirm(msg))return
   }
   setJob(null)
   const next:Request={requestKey:crypto.randomUUID(),tableNumber,operation,...(operation!=='inspect'?{fingerprint:view!.fingerprint}:{}),...(operation==='cancel-all'||operation==='cancel-line'?{reason:cancellationReason}:{}),...(line?{lineId:line.id}:{}),...(operation==='change-quantity'?{delta,printChange}:{}),...(operation==='transfer-line'?{destination:Number(destination),destinationFingerprint:destinationView!.view.fingerprint}:{})}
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
   setOpen(true);setError('');setView(null);setJob(null);setTransferLine(null);setDestinationView(null);setDestination('')
   needsInitialInspection.current=!pendingRef.current&&!recover()
 }
 useEffect(()=>{
   if(!open||!inspectReady||!needsInitialInspection.current||inflight.current||pendingRef.current)return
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
      const wasCancellation=pending.operation!=='inspect'
      clear()
      if(wasCancellation)onCancelled?.()
   }else if(job.status==='rejected'||job.status==='expired'){
      handled.current=pending.requestKey;setError(job.result?.detail??'Operación no ejecutada');setView(null);clear()
   }else if(job.status==='uncertain'){setError(job.result?.detail??'Resultado incierto: comprobar BDP. No repetir.')}
 // The effect only processes a newly observed terminal job once.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[pending,job,tableNumber])
 const working=!!pending||sending
 return <>
   <button type="button" className={styles.orderNoteButton} disabled={disabled} aria-label="Consultar y gestionar cuenta de BDP" title="Cuenta BDP" onClick={show}><ReceiptText size={16}/></button>
   <Modal open={open} onClose={()=>setOpen(false)} title={'Cuenta BDP · Mesa '+tableNumber} variant="compact" instance="bdp-table-management">
     <div className={styles.modifierEditor}>
       {working?<div role="status">{job?.status==='uncertain'?'Resultado incierto: revisar en TPV':job?.status==='executing'?'Operación ejecutándose en TPV1…':job?.status==='queued'?'Operación en cola…':'Consultando BDP…'}</div>:null}
       {error&&<p role="alert" className={styles.manageError}>{error}</p>}
       {working&&!job&&!sending&&pending&&<Button type="button" variant="secondary" instance="bdp-management-retry" onClick={()=>void submit(pending)}>Consultar / recuperar petición</Button>}
       {!working&&!inspectReady&&<p>Consulta de BDP no disponible.</p>}
       {!working&&inspectReady&&!ready&&!cancelLinePilotReady&&<p>Las modificaciones de cuenta no están disponibles.</p>}
       {!working&&<Button type="button" variant="secondary" instance="bdp-management-refresh" disabled={!inspectReady} onClick={()=>start('inspect')}><RefreshCw size={14}/> Actualizar cuenta</Button>}
       {view&&<><strong>Total registrado: {money(view.total)}</strong>
         {extendedReady&&view.lines.length>0&&<><Button type="button" variant="secondary" instance="bdp-print-account" disabled={working} onClick={()=>start('print-account')}><ReceiptText size={14}/> Imprimir comprobante</Button><label className={styles.manageReason}><input type="checkbox" checked={printChange} onChange={e=>setPrintChange(e.target.checked)} disabled={working}/> Avisar a impresoras al cambiar cantidades</label></>}
         {view.lines.length===0?<p>Mesa sin productos registrados.</p>:<>
           {cancelLinePilotReady&&!ready&&<p>Prueba de anulación de un café enviado. Motivo «Proba».</p>}
           {ready&&<label className={styles.manageReason}>Motivo de anulación <select value={reason} onChange={e=>setReason(e.target.value as 'Error'|'Proba')} disabled={working}><option>Error</option><option>Proba</option></select></label>}
           <div className={styles.manageLines}>
             {view.lines.map(line=><div key={line.id} className={styles.manageLine}>
               <div><strong>{line.quantity}× {line.name}</strong>{line.details.map((d,i)=><div key={i} className={styles.manageDetail}>{d}</div>)}<div className={styles.manageDetail}>{line.printed?'Enviado a cocina/barra':'Registrado en BDP'}</div></div>
               <span>{money(line.total)}</span>
               <div className="flex flex-col gap-1"><button type="button" className={styles.manageTrash} disabled={working||!canCancelLine(line)} aria-label={'Anular '+line.name} onClick={()=>start('cancel-line',line)}><Trash2 size={16}/></button>{extendedReady&&<><button type="button" className={styles.manageTrash} disabled={working||line.details.length>0||line.quantity>=20} aria-label={'Añadir unidad a '+line.name} onClick={()=>start('change-quantity',line,1)}>+</button><button type="button" className={styles.manageTrash} disabled={working||line.details.length>0||line.quantity<=1} aria-label={'Quitar unidad a '+line.name} onClick={()=>start('change-quantity',line,-1)}>−</button><button type="button" className={styles.manageTrash} disabled={working} aria-label={'Traspasar '+line.name} onClick={()=>{setTransferLine(line);setDestination('');setDestinationView(null)}}>↗</button></>}</div>
             </div>)}
           </div>
           <button className={styles.removeDraftLine} type="button" disabled={working||!ready} onClick={()=>start('cancel-all')}><Trash2 size={15}/> Anular toda la cuenta de BDP</button>
         </>}
       </>}
       {transferLine&&view&&<div className={styles.modifierEditor}><strong>Traspasar {transferLine.quantity}× {transferLine.name}</strong><label className={styles.manageReason}>Mesa destino <input className={styles.modifierInput} inputMode="numeric" value={destination} disabled={working} onChange={e=>{setDestination(e.target.value.replace(/\D/g,''));setDestinationView(null)}}/></label><Button type="button" variant="secondary" instance="bdp-transfer-check" disabled={working} onClick={inspectDestination}>Consultar destino</Button>{destinationView&&<><p>Mesa {destinationView.table}: {money(destinationView.view.total)}. {destinationView.view.lines.length===0?'Sin productos; permite separar esta línea en una cuenta nueva.':'Cuenta existente.'}</p><Button type="button" variant="primary" instance="bdp-transfer-confirm" disabled={working||!extendedReady} onClick={()=>start('transfer-line',transferLine)}>Traspasar línea completa</Button></>}<Button type="button" variant="secondary" instance="bdp-transfer-cancel" disabled={working} onClick={()=>setTransferLine(null)}>Cancelar</Button></div>}
       <p className={styles.plateNotice}>Esta cuenta muestra los productos ya registrados en BDP.</p>
     </div>
   </Modal>
 </>
}
