'use client'
import {useEffect,useRef,useState} from 'react'
import {ReceiptText,Trash2,RefreshCw} from 'lucide-react'
import {Modal} from '@/components/ui/modal'
import {Button} from '@/components/ui/button'
import styles from './BdpOrderView.module.css'

type Line={id:number;plu:number;name:string;quantity:number;total:number;printed:boolean;details:string[]}
type Inspection={fingerprint:string;total:number;lines:Line[]}
type Operation='inspect'|'cancel-line'|'cancel-all'
type Request={requestKey:string;tableNumber:number;operation:Operation;fingerprint?:string;lineId?:number;reason?:'Error'|'Proba'}
type Job={status:'queued'|'executing'|'confirmed'|'rejected'|'expired'|'uncertain';table_number:number;result?:{detail?:string;inspection?:Inspection}}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})

export function BdpTableManager({tableNumber,disabled,ready,onCancelled}:{tableNumber:number;disabled:boolean;ready:boolean;onCancelled?:()=>void}){
 const storageKey='marbella-bdp-management-'+tableNumber
 const [open,setOpen]=useState(false)
 const [view,setView]=useState<Inspection|null>(null)
 const [pending,setPending]=useState<Request|null>(null)
 const [job,setJob]=useState<Job|null>(null)
 const [error,setError]=useState('')
 const [sending,setSending]=useState(false)
 const [reason,setReason]=useState<'Error'|'Proba'>('Error')
 const inflight=useRef(false)
 const handled=useRef<string|null>(null)
 const pendingRef=useRef<Request|null>(null)
 const received=(next:Request)=>{pendingRef.current=next;setPending(next)}
 const clear=()=>{try{localStorage.removeItem(storageKey)}catch{};pendingRef.current=null;setPending(null)}
 const recover=()=>{
   try{const value=JSON.parse(localStorage.getItem(storageKey)??'null') as Request|null;if(value?.tableNumber===tableNumber&&value.requestKey){received(value);return true}}catch{}
   return false
 }
 const submit=async(next:Request)=>{
   if(inflight.current)return
   inflight.current=true;setSending(true);setError('')
   try{
     localStorage.setItem(storageKey,JSON.stringify(next));received(next)
     const res=await fetch('/api/staff/bdp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)})
     const data=await res.json()
     if(!res.ok){
       if(res.status===400||res.status===401){clear()}
       throw Error(data.error??'No se pudo registrar la operación')
     }
     setJob(data.job)
   }catch(e){setError(e instanceof Error?e.message:'No se pudo comprobar el estado de la operación.')}
   finally{inflight.current=false;setSending(false)}
 }
 const start=(operation:Operation,line?:Line)=>{
   if(!ready||inflight.current||pendingRef.current)return
   if(operation!=='inspect'){
      if(!view||!view.lines.length)return
      const msg=operation==='cancel-all'?'¿Anular TODOS los productos de la mesa '+tableNumber+' por '+reason+'? BDP registrará las anulaciones.':'¿Anular '+line?.quantity+' × '+line?.name+' por '+reason+'?'
      if(!window.confirm(msg))return
   }
   setJob(null)
   const next:Request={requestKey:crypto.randomUUID(),tableNumber,operation,...(operation!=='inspect'?{fingerprint:view!.fingerprint,reason}:{}),...(line?{lineId:line.id}:{})}
   void submit(next)
 }
 const show=()=>{
   if(disabled)return
   setOpen(true);setError('');setView(null);setJob(null)
   if(!pendingRef.current&&!recover()&&ready)start('inspect')
 }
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
   if(job.table_number!==tableNumber){setError('La operación corresponde a otra mesa');return}
   if(job.status==='confirmed'){
      handled.current=pending.requestKey
      if(!job.result?.inspection){setError('BDP no devolvió el estado de la mesa. Consulta de nuevo.');setView(null)}else{setView(job.result.inspection);setError('')}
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
       {working?<div role="status">{job?.status==='uncertain'?'Resultado incierto: revisar en TPV':job?.status==='executing'?'Operación ejecutándose en Handy…':job?.status==='queued'?'Operación en cola…':'Consultando BDP…'}</div>:null}
       {error&&<p role="alert" className={styles.manageError}>{error}</p>}
       {working&&!job&&!sending&&pending&&<Button type="button" variant="secondary" instance="bdp-management-retry" onClick={()=>void submit(pending)}>Consultar / recuperar petición</Button>}
       {!working&&!ready&&<p>Handy no disponible.</p>}
       {!working&&<Button type="button" variant="secondary" instance="bdp-management-refresh" disabled={!ready} onClick={()=>start('inspect')}><RefreshCw size={14}/> Actualizar cuenta</Button>}
       {view&&<><strong>Total registrado: {money(view.total)}</strong>
         {view.lines.length===0?<p>Mesa sin productos registrados.</p>:<>
           <label className={styles.manageReason}>Motivo de anulación <select value={reason} onChange={e=>setReason(e.target.value as 'Error'|'Proba')} disabled={working}><option>Error</option><option>Proba</option></select></label>
           <div className={styles.manageLines}>
             {view.lines.map(line=><div key={line.id} className={styles.manageLine}>
               <div><strong>{line.quantity}× {line.name}</strong>{line.details.map((d,i)=><div key={i} className={styles.manageDetail}>{d}</div>)}<div className={styles.manageDetail}>{line.printed?'Enviado a cocina/barra':'Registrado en BDP'}</div></div>
               <span>{money(line.total)}</span>
               <button type="button" className={styles.manageTrash} disabled={working||!ready} aria-label={'Anular '+line.name} onClick={()=>start('cancel-line',line)}><Trash2 size={16}/></button>
             </div>)}
           </div>
           <button className={styles.removeDraftLine} type="button" disabled={working||!ready} onClick={()=>start('cancel-all')}><Trash2 size={15}/> Anular toda la cuenta de BDP</button>
         </>}
       </>}
       <p className={styles.plateNotice}>Esta cuenta contiene los productos ya registrados en BDP, no los pendientes de enviar. Las anulaciones utilizan Handy y sus motivos nativos.</p>
     </div>
   </Modal>
 </>
}
