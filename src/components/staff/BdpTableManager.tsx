'use client'
import {useEffect,useRef,useState,type ReactNode,type Dispatch,type SetStateAction} from 'react'
import {ReceiptText,Trash2,ArrowRightLeft} from 'lucide-react'
import {Modal} from '@/components/ui/modal'
import {Button} from '@/components/ui/button'
import type { MobileCatalogProduct } from '@/lib/staff/bdp-mobile-catalog'
import { BdpAccountThumbnail } from './BdpAccountThumbnail'
import styles from './BdpOrderView.module.css'
import './bdp-table-management-footer.css';
import {groupBdpAccountLines,bdpAccountDisplayName,type BdpAccountLine as Line} from '@/lib/staff/bdp-account-lines'

export type BdpAccountInspection={fingerprint:string;total:number;lines:Line[]}
type Operation='inspect'|'cancel-line'|'cancel-all'|'cancel-product'|'change-quantity'|'transfer-line'|'print-account'
type CancellationOperation=Extract<Operation,'cancel-all'|'cancel-line'|'cancel-product'>
type CancellationIntent={operation:CancellationOperation;line?:Line;lineIds?:number[];fingerprint:string}
const isCancellation=(operation:Operation):operation is CancellationOperation=>operation==='cancel-all'||operation==='cancel-line'||operation==='cancel-product'
type Request={requestKey:string;tableNumber:number;operation:Operation;fingerprint?:string;lineId?:number;lineIds?:number[];reason?:'Error'|'Proba';delta?:1|-1;printChange?:boolean;destination?:number;destinationFingerprint?:string}
type Job={status:'queued'|'executing'|'confirmed'|'rejected'|'expired'|'uncertain';table_number:number;result?:{detail?:string;inspection?:BdpAccountInspection}}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})

export function BdpTableManager({tableNumber,storageScope,open,onClose,refreshToken,refreshPending,draftRows,expandedLine,setExpandedLine,draftCount,draftTotal,draftStatus,draftNote,draftActions,onClearDraft,draftAllowed,onCancellationChange,sendAction,disabled,inspectReady,ready,cancelLinePilotReady,extendedReady,cancelProductReady,agentBusy,products,onInspection,onBusyChange,onLoadingChange}:{tableNumber:number;storageScope:string|null;open:boolean;onClose:()=>void;refreshToken:number;refreshPending:boolean;draftRows:ReactNode;expandedLine:string|null;setExpandedLine:Dispatch<SetStateAction<string|null>>;draftCount:number;draftTotal:number;draftStatus:ReactNode;draftNote:string;draftActions:ReactNode;onClearDraft:()=>void;draftAllowed:boolean;onCancellationChange:(value:boolean)=>void;sendAction:ReactNode;disabled:boolean;inspectReady:boolean;ready:boolean;cancelLinePilotReady:boolean;extendedReady:boolean;cancelProductReady:boolean;agentBusy:boolean;products:ReadonlyMap<number,MobileCatalogProduct>;onInspection:(value:BdpAccountInspection|null)=>void;onBusyChange:(value:boolean)=>void;onLoadingChange:(value:boolean)=>void}){
 const storageKey='marbella-bdp-management-'+(storageScope?storageScope+'-':'')+tableNumber
 const [view,setView]=useState<BdpAccountInspection|null>(null)
 const [pending,setPending]=useState<Request|null>(null)
 const [job,setJob]=useState<Job|null>(null)
 const [error,setError]=useState('')
 const [sending,setSending]=useState(false)
 const [reason,setReason]=useState<'Error'|'Proba'>('Error')
 const [cancellation,setCancellation]=useState<CancellationIntent|null>(null)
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
     const request=()=>fetch('/api/staff/bdp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)})
     let res=await request()
     let data=await res.json()
     // A read explicitly rejected before insertion can wait briefly for the current
     // query. Never retry a mutation or a request with an ambiguous result.
     if(!recovering&&next.operation==='inspect'&&res.status===409&&data.code==='BDP_QUEUE_BUSY'){
       await new Promise(resolve=>setTimeout(resolve,1100))
       res=await request()
       data=await res.json()
     }
     if(!res.ok){
       if(data.code==='BDP_DIRECT_UNAVAILABLE'&&!recovering){clear();return}
       if(res.status===400||res.status===401||(!recovering&&(data.code==='BDP_CLOCK_REQUIRED'||(next.operation==='inspect'&&res.status===409)))){clear()}
       throw Error(data.error??'No se pudo registrar la operación')
     }
     setJob(data.job)
   }catch(e){setError(e instanceof Error?e.message:'No se pudo comprobar el estado de la operación.')}
   finally{inflight.current=false;setSending(false)}
 }
 const testLine = view?.lines.length === 1 ? view.lines[0] : null
 const pilotCanCancel = cancelLinePilotReady && testLine?.plu === 1 && testLine.quantity === 1 && testLine.printed && testLine.details.length === 0 && testLine.total === 1.6 && view?.total === 1.6
 const canCancelLine = (line?:Line) => ready || (pilotCanCancel && line?.id === testLine?.id)
 const start=(operation:Operation,line?:Line,delta?:1|-1,lineIds?:number[],confirmCancellation=true,selectedReason?:'Error'|'Proba')=>{
   if((operation==='inspect'?(!inspectReady||agentBusy):operation==='cancel-line'?!canCancelLine(line):!ready)||inflight.current||pendingRef.current)return
   if(operation!=='inspect'){
      if(!view||!view.lines.length)return
      if(operation==='cancel-product'&&!cancelProductReady)return
      if(['change-quantity','transfer-line','print-account'].includes(operation)&&!extendedReady)return
      if(operation==='transfer-line'&&(!destinationView||!line||destinationView.table!==Number(destination)||!view.lines.some(x=>x.id===line.id&&JSON.stringify(x)===JSON.stringify(line)))){setError('La línea ha cambiado. Selecciona de nuevo el producto.');setTransferLine(null);setDestinationView(null);return}
      if(isCancellation(operation)&&confirmCancellation){
        setReason('Error')
        setCancellation({operation,line,lineIds,fingerprint:view.fingerprint})
        return
      }
      const msg=operation==='change-quantity'?'¿Cambiar '+line?.name+' a '+((line?.quantity??0)+(delta??0))+' unidades?':operation==='transfer-line'?'¿Traspasar '+line?.quantity+' × '+line?.name+' a la mesa '+destination+'?':'¿Solicitar el comprobante de la mesa '+tableNumber+' a BDP?'
      if(!isCancellation(operation)&&operation!=='change-quantity'&&!window.confirm(msg))return
   }
   setJob(null)
   const next:Request={requestKey:crypto.randomUUID(),tableNumber,operation,...(operation!=='inspect'?{fingerprint:view!.fingerprint}:{}),...(isCancellation(operation)?{reason:ready?(selectedReason??'Error'):'Proba'}:{}),...(line?{lineId:line.id}:{}),...(lineIds?{lineIds}:{}),...(operation==='change-quantity'?{delta,printChange}:{}),...(operation==='transfer-line'?{destination:Number(destination),destinationFingerprint:destinationView!.view.fingerprint}:{})}
   void submit(next)
 }
 const inspectDestination=()=>{
   const number=Number(destination)
   if(!extendedReady||inflight.current||pendingRef.current||!Number.isSafeInteger(number)||number<1||number>9999||number===tableNumber){setError('Introduce otra mesa válida');return}
   setJob(null);setDestinationView(null)
   void submit({requestKey:crypto.randomUUID(),tableNumber:number,operation:'inspect'})
 }
 const lastRefreshToken=useRef(refreshToken)
 useEffect(()=>{
   if(lastRefreshToken.current===refreshToken)return
   lastRefreshToken.current=refreshToken
   setView(null);setTransferLine(null);setDestinationView(null);setDestination('');setCancellation(null)
   needsInitialInspection.current=true
 },[refreshToken])
 useEffect(()=>{
   if(open&&!view&&!pendingRef.current)needsInitialInspection.current=true
   if(!open){setTransferLine(null);setDestinationView(null);setDestination('');setCancellation(null)}
 // The opening event permits one new inspection, not a continuous retry loop.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[open])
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
      if(pending.operation==='cancel-all'&&job.result?.inspection){
        if(job.result.inspection.lines.length===0)onClearDraft()
        else setError('La cuenta no ha quedado vacía en BDP; se conservan los productos pendientes.')
      }
      clear()
   }else if(job.status==='rejected'||job.status==='expired'){
      handled.current=pending.requestKey;setError(job.result?.detail??'Operación no ejecutada');setView(null);clear()
   }else if(job.status==='uncertain'){setError(job.result?.detail??'Resultado incierto: comprobar BDP. No repetir.')}
 // The effect only processes a newly observed terminal job once.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[pending,job,tableNumber])
 const productGroups=groupBdpAccountLines(view?.lines??[])
 const closeLine=()=>{setTransferLine(null);setDestinationView(null);setDestination('')}
 const working=!!pending||sending
 // Keep unresolved mutations locked without presenting a terminal error as a continuing load.
 const loadingAccount=pending?.operation==='inspect'&&pending.tableNumber===tableNumber
   &&!error&&(sending||!job||job.status==='queued'||job.status==='executing')
 useEffect(()=>onLoadingChange(loadingAccount),[loadingAccount,onLoadingChange])
 useEffect(()=>onCancellationChange(pending?.operation==='cancel-all'),[pending,onCancellationChange])
 const canDeleteAccount=!working&&!disabled&&!agentBusy&&(view?.lines.length?ready:draftAllowed&&draftCount>0)
 const deleteAccount=()=>{
   if(!canDeleteAccount)return
   if(view?.lines.length){start('cancel-all');return}
   if(window.confirm(view?'¿Eliminar toda la comanda pendiente de la mesa '+tableNumber+'?':'¿Eliminar los productos pendientes? No se modificará la cuenta en BDP porque no se ha podido consultar.'))onClearDraft()
 }
 useEffect(()=>onInspection(view),[view,onInspection])
 useEffect(()=>onBusyChange(working),[working,onBusyChange])
 return <>
   <Modal
     open={open}
     onClose={onClose}
     title={'Mesa '+tableNumber}
     scheme="dark"
     variant="amplify"
     instance="bdp-table-management"
     hideHeaderDivider
     headerTrailing={<>{draftActions}<button type="button" className={`${styles.manageHeaderRefresh} ${styles.headerDelete}`} title="Eliminar comanda" aria-label="Eliminar comanda" disabled={!canDeleteAccount} onClick={deleteAccount}><Trash2 size={17}/></button></>}
     footer={<div className={styles.manageFooter} data-element="bdp-account-footer">
       <div><span>Total</span><strong>{view?money(view.total+draftTotal):draftCount>0?money(draftTotal):'…'}</strong>{!view&&draftCount>0&&<small>(pendiente)</small>}</div>
       {sendAction}
     </div>}
   >
     <div className={styles.manageBody} data-bdp-account-body="" data-row-expanded={!!expandedLine} data-has-rows={draftCount>0||productGroups.length>0}>
       {draftStatus}
       {(working||(refreshPending&&inspectReady&&!error))&&<div role="status">{job?.status==='uncertain'?'Resultado incierto: revisar en TPV':job?.status==='executing'?'En TPV1…':job?.status==='queued'?'En cola…':'Consultando BDP…'}</div>}
       {error&&<p role="alert" className={styles.manageError}>{error}</p>}
       {working&&!job&&!sending&&pending&&<Button type="button" variant="secondary" instance="bdp-management-retry" onClick={()=>void submit(pending)}>Recuperar petición</Button>}
       {draftCount>0&&<div className={styles.manageLines} aria-label="Productos pendientes de enviar">{draftRows}{draftNote&&<p className={styles.manageDraftNote}>General: {draftNote}</p>}</div>}
       {!draftCount&&view&&view.lines.length===0&&<p>Sin productos</p>}
       {view&&view.lines.length>0&&<>
         {extendedReady&&<><Button type="button" variant="secondary" instance="bdp-print-account" disabled={working} onClick={()=>start('print-account')}><ReceiptText size={14}/> Comprobante</Button><label className={styles.manageReason}><input type="checkbox" checked={printChange} onChange={e=>setPrintChange(e.target.checked)} disabled={working}/> Avisar a impresoras</label></>}
         <div className={styles.manageLines} aria-label="Productos enviados a BDP">
           {productGroups.map(({line,lines,ids,quantity,total})=>{
             const name=bdpAccountDisplayName(line.plu,line.name)
             const key='sent:'+line.id
             const expanded=expandedLine===key
             const separateUnits=ids.length>1
             const unitLine=lines.find(item=>item.quantity===1)
             const decreaseLine=unitLine??line
             const canDecrease=unitLine?canCancelLine(unitLine):extendedReady&&Number.isInteger(decreaseLine.quantity)&&decreaseLine.quantity>1&&decreaseLine.details.length===0
             const canRemove=separateUnits?cancelProductReady&&lines.every(item=>item.quantity===1&&item.printed===line.printed)&&ids.length<=30:canCancelLine(line)
             const increaseLine=lines.find(item=>Number.isInteger(item.quantity)&&item.quantity>=1&&item.quantity<20&&item.details.length===0)
             const canIncrease=extendedReady&&!!increaseLine
             const blocked=working||disabled||agentBusy
             return <div key={key} className={styles.quickRow} data-expanded={expanded}>
               <button type="button" data-bdp-row-toggle="" className={styles.manageLine} onClick={()=>setExpandedLine(old=>old===key?null:key)} aria-expanded={expanded} aria-label={'Detalle y acciones de '+name} data-element="bdp-account-line" data-order-state="sent" data-multiple={quantity>1} data-design-exception="surface:contenido de cuenta flotante sin tarjeta individual">
               <BdpAccountThumbnail product={products.get(line.plu)} quantity={quantity}/>
               <span className={styles.manageProduct} title={[name,...line.details].join(' · ')}><strong>{name}</strong>{line.details.map((detail,index)=><span key={index} data-bdp-component="">{!expanded&&' · '}{detail}</span>)}</span>
               <span className={styles.managePrices}>{quantity>1&&<span className={styles.manageUnitPrice} aria-label={'Precio unitario '+money(total/quantity)}>{money(total/quantity)}</span>}<span className={styles.managePrice} aria-label={'Total de línea '+money(total)}>{money(total)}</span></span>
               </button>
      {expanded&&<button type="button" data-design-exception="native-business-button:acción rápida compacta de una fila BDP" data-action="delete" data-bdp-quick-actions="" className={styles.quickDelete} title="Eliminar fila" aria-label="Eliminar fila" disabled={blocked||!canRemove} onClick={()=>separateUnits?start('cancel-product',line,undefined,ids):start('cancel-line',line)}><Trash2 size={17}/></button>}
               {expanded&&<div className={styles.quickActions} data-bdp-quick-actions="" role="group" aria-label={'Acciones de '+name}>
                 <button type="button" data-design-exception="native-business-button:acción rápida compacta de una fila BDP" title="Los suplementos se añaden antes de enviar a BDP" aria-label="Añadir suplemento (no disponible en productos enviados)" disabled><span>Suplemento</span></button>
                 <button type="button" data-design-exception="native-business-button:acción rápida compacta de una fila BDP" title="Los comentarios se añaden antes de enviar a BDP" aria-label="Añadir comentario (no disponible en productos enviados)" disabled><span>Comentario</span></button>
                 <button type="button" title="Restar una unidad" aria-label="Restar una unidad" disabled={blocked||!canDecrease} data-action="decrease" onClick={()=>{unitLine?start('cancel-line',unitLine,undefined,undefined,quantity===1):start('change-quantity',decreaseLine,-1)}}><span aria-hidden="true">−</span></button>
                 <button type="button" title="Sumar una unidad" aria-label="Sumar una unidad" disabled={blocked||!canIncrease} data-action="increase" onClick={()=>{if(increaseLine)start('change-quantity',increaseLine,1)}}><span aria-hidden="true">+</span></button>
                 {extendedReady&&<button type="button" title="Traspasar producto" aria-label="Traspasar producto" disabled={blocked} onClick={()=>{setTransferLine(line);setDestination('');setDestinationView(null)}}><ArrowRightLeft size={17}/></button>}
               </div>}
             </div>
           })}
         </div>
       </>}
       {(draftCount>0||productGroups.length>0)&&!expandedLine&&<div className={styles.quickActionReserve} aria-hidden="true"/>}
     </div>
   </Modal>
   <Modal open={open&&!!cancellation} onClose={()=>setCancellation(null)} title="Confirmar anulación" variant="compact" scheme="dark" dismissScope="self" instance="bdp-cancellation-confirmation" parentInstance="bdp-table-management">
     {cancellation&&<div className={styles.quickModifierEditor}>
       <p>{cancellation.operation==='cancel-all'
         ?'Se anulará la comanda de la mesa '+tableNumber+(draftCount>0?' y se borrarán los productos pendientes si BDP confirma que la cuenta queda vacía.':'.')
         :cancellation.operation==='cancel-product'
           ?'Se anularán todas las unidades de '+cancellation.line?.name+'.'
           :'Se anulará '+cancellation.line?.quantity+' × '+cancellation.line?.name+'.'}</p>
       {ready?<label className={styles.manageReason}>Motivo <select value={reason} onChange={e=>setReason(e.target.value as 'Error'|'Proba')} disabled={working}><option value="Error">Error</option><option value="Proba">Proba</option></select></label>:<p>Motivo: Proba</p>}
       <Button type="button" variant="secondary" instance="bdp-cancellation-back" onClick={()=>setCancellation(null)}>Volver</Button>
       <Button type="button" variant="primary" instance="bdp-cancellation-submit" disabled={working||disabled||agentBusy} onClick={()=>{
         if(view?.fingerprint!==cancellation.fingerprint){setError('La cuenta ha cambiado. Selecciona de nuevo qué quieres anular.');setCancellation(null);return}
         start(cancellation.operation,cancellation.line,undefined,cancellation.lineIds,false,reason)
         setCancellation(null)
       }}>Anular</Button>
     </div>}
   </Modal>
   <Modal open={open&&!!transferLine} onClose={closeLine} title="Traspasar producto" variant="compact" scheme="dark" dismissScope="self" instance="bdp-sent-line-editor" parentInstance="bdp-table-management">
       {transferLine&&view&&<div className={styles.quickModifierEditor}><strong>{transferLine.quantity}× {transferLine.name}</strong><label className={styles.manageReason}>Mesa destino <input className={styles.modifierInput} inputMode="numeric" value={destination} disabled={working} onChange={e=>{setDestination(e.target.value.replace(/\D/g,''));setDestinationView(null)}}/></label><Button type="button" variant="secondary" instance="bdp-transfer-check" disabled={working} onClick={inspectDestination}>Consultar destino</Button>{destinationView&&<Button type="button" variant="primary" instance="bdp-transfer-confirm" disabled={working||!extendedReady} onClick={()=>start('transfer-line',transferLine)}>Traspasar</Button>}<Button type="button" variant="secondary" instance="bdp-transfer-cancel" disabled={working} onClick={()=>setTransferLine(null)}>Cancelar</Button></div>}
   </Modal>
 </>
}
