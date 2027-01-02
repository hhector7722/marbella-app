'use client'

import { bdpOrderQueueBlock } from '@/lib/staff/bdp-order-queue'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { calculateBdpGrid, calculateBdpFourRowGrid } from '@/lib/staff/bdp-product-grid'
import { supportsDirectModifierDraft, BDP_NATIVE_EXTRA_PRICES, bdpPortionLabel, normalizeHandyText, parseNativeDraft, requiresNativeDraft, supportsDirectPackDraft, supportsMixedDirectPackDraft, supportsDirectSupplementDraft, splitHandyNotes, BDP_EXTRA_HALF_PLU, bdpExtraWholePlu, bdpExtraPluForParent, isBdpHalfExtra } from '@/lib/staff/bdp-native-order'
import styles from './BdpOrderView.module.css'
import { ArrowLeft, Check, LayoutGrid, Search, Trash2, X } from 'lucide-react'
import { CartaSubcategoryPickerButton } from '@/components/carta/CartaSubcategoryPickerButton'
import { visibleIds, resolveMobileChild, bdpOrderSections, BDP_MARBELLA_PLU, BDP_MARBELLA_SLOTS, emptyBdpMarbellaChoices, toggleBdpMarbellaChoice, isBdpMarbellaComplete, type BdpMarbellaChoices, type BdpMarbellaStoredChoices, type BdpMarbellaSlot, type MobileCatalog, type MobileCatalogProduct } from '@/lib/staff/bdp-mobile-catalog'
import { CartaMenuProductPhoto } from '@/components/carta/CartaMenuProductPhoto'
import { isCartaDrinksSection } from '@/lib/carta-product-photo'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Modal } from '@/components/ui/modal'
import { toast } from 'sonner'
import { BdpTableManager, type BdpAccountInspection } from './BdpTableManager'
import { BdpAccountThumbnail } from './BdpAccountThumbnail'
import { groupBdpAccountLines, bdpAccountDisplayName, isBdpAccountSandwich } from '@/lib/staff/bdp-account-lines'

type Product=MobileCatalogProduct
type Portion='entero'|'medio'|'jamon'
const selectedPrice=(p:Product|undefined,portion:Portion='entero')=>Number(portion==='jamon'?p?.jamon_price:portion==='medio'?p?.medio_price:p?.precio_base)
type Extra={plu:number;quantity:number}
type Line={plu:number;quantity:number;portion?:Portion;plateKey?:string;choices?:BdpMarbellaStoredChoices;lineId?:string;note?:string;extras?:Extra[]}
const lineKey=(line:Line)=>line.lineId??line.plateKey??`${line.plu}-${line.portion??'entero'}`
const modifiedLine=(line:Line)=>!!line.note?.trim()||!!line.extras?.length
function toggleComment(note:string,option:string,max:number){const lines=note.split('\n').map(s=>s.trim()).filter(Boolean);const next=(lines.includes(option)?lines.filter(s=>s!==option):[...lines,option]).join('\n');return next.length<=max?next:note}
const plateLabels:Record<BdpMarbellaSlot,string>={entrante:'Entrantes',principal:'Principales',guarnicion:'Guarniciones'}
// Hide these options only for new selections; existing BDP packs stay valid.
const hiddenPlatePickerPlu=new Set([139,211])
// Display aliases for this picker only; the pack continues to use the original PLUs.
const plateShortNames:Partial<Record<number,string>>={
  141:'pesto',142:'carbonara',204:'revuelto',191:'ensalada',138:'berenjena',
  211:'contramuslo',203:'patatas',197:'verduras',
}
const plateFallbackPhotos:Partial<Record<number,string>>={
  139:'/images/carta/plato-marbella/v15/entrantes/gazpacho.png',
  211:'/images/carta/plato-marbella/v15/principales/contramuslo.png',
}
type Job={id:string;status:'queued'|'executing'|'confirmed'|'rejected'|'uncertain'|'expired';table_number:number;result?:{detail?:string}}
type ActiveJob={status:string;table_number:number}
type Status={operationAllowed:boolean;operationMessage:string|null;ready:boolean;nativeReady?:boolean;thirdPortionReady?:boolean;supplementsReady?:boolean;modifiersReady?:boolean;packReady?:boolean;packMixReady?:boolean;habitualOrderReady?:boolean;inspectReady?:boolean;manageReady?:boolean;cancelProductReady?:boolean;cancelLinePilotReady?:boolean;tableOpsReady?:boolean;detail:string;active:ActiveJob|null;tableActive?:ActiveJob|null;queueMultiple?:boolean;job:Job|null}
type Stored={requestKey:string;items:Line[];generalNote?:string}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})
const labels:Record<Job['status'],string>={queued:'En cola',executing:'Ejecutando en TPV1',confirmed:'Confirmada en BDP',rejected:'No enviada',uncertain:'Resultado incierto: comprobar BDP',expired:'Caducada sin ejecutar'}

function vibrateOnQuantityChange(){
  try{if(typeof navigator.vibrate==='function')navigator.vibrate(45)}catch{/* unsupported device */}
}

// WebKit's native switch offers experimental system haptics on iOS.
// Direct native switch hit-testing, with a movement guard to avoid adding while scrolling.
function IosAddHaptic({onAdd,overlayClass}:{onAdd:()=>void;overlayClass?:string}){
  const ref=useRef<HTMLInputElement>(null)
  const gesture=useRef<{x:number;y:number;moved:boolean}|null>(null)
  useLayoutEffect(()=>{ref.current?.setAttribute('switch','')},[])
  return <input ref={ref} type="checkbox" tabIndex={-1} aria-hidden="true" className={overlayClass?`${styles.iosHapticSwitch} ${overlayClass}`:styles.iosHapticSwitch}
    onTouchStart={event=>{const t=event.touches[0];gesture.current=t?{x:t.clientX,y:t.clientY,moved:false}:null}}
    onTouchMove={event=>{const t=event.touches[0],g=gesture.current;if(t&&g&&Math.hypot(t.clientX-g.x,t.clientY-g.y)>8)g.moved=true}}
    onTouchCancel={()=>{gesture.current={x:0,y:0,moved:true}}}
    onChange={()=>{const moved=gesture.current?.moved;gesture.current=null;if(!moved)onAdd()}}/>
}

// Visual overrides for the BDP order tiles only; Carta keeps its original photos.
const BDP_COMPACT_PHOTO_IDS = new Set([7, 9, 216])

export function BdpOrderView({tableNumber,customerName,habitualClientCode,storageScope,onBack,catalog,catalogLoading,catalogError,onRetryCatalog}:{tableNumber:number;customerName?:string;habitualClientCode?:number;storageScope:string|null;onBack:()=>void;catalog:MobileCatalog|null;catalogLoading:boolean;catalogError:string;onRetryCatalog:()=>void}){
  const storageKey='marbella-bdp-order-'+(storageScope?storageScope+'-':'')+tableNumber
  const products=catalog?.products??[]
  const categories=catalog?.categories??[]
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState<string|null>(null)
  const [child,setChild]=useState<string|null>(null)
  const [items,setItems]=useState<Line[]>([])
  const [iosHaptic,setIosHaptic]=useState(false)
  useEffect(()=>{
    const version=navigator.userAgent.match(/iPhone OS (\d+)[_.]/)
    setIosHaptic(!!version&&Number(version[1])>=18)
  },[])
  const previousFeedbackItems=useRef<Line[]>([])
  const feedbackSequence=useRef(0)
  const feedbackParity=useRef(new Map<number,number>())
  const [addedFeedback,setAddedFeedback]=useState<Record<number,{key:number;delta:number;phase:number}>>({})
  const [generalNote,setGeneralNote]=useState('')
  const [editGeneral,setEditGeneral]=useState(false)
  const [noteDraft,setNoteDraft]=useState('')
  const [editLine,setEditLine]=useState<{key:string;note:string;extras:Extra[];count:number;mode:'comment'|'supplement'}|null>(null)
  const [expandedLine,setExpandedLine]=useState<string|null>(null)
  const [extraPicker,setExtraPicker]=useState<Product|null>(null)
  const [portionPicker,setPortionPicker]=useState<{plu:number;delta:1|-1}|null>(null)
  const returnedRequest=useRef<string|null>(null)
  const [accountOpen,setAccountOpen]=useState(false)
  const [accountRefresh,setAccountRefresh]=useState(0)
  const [accountRefreshing,setAccountRefreshing]=useState(false)
  const orderPreviewCount=3
  const [account,setAccount]=useState<BdpAccountInspection|null>(null)
  const [accountBusy,setAccountBusy]=useState(false)
  const [accountLoading,setAccountLoading]=useState(false)
  const [accountCancelPending,setAccountCancelPending]=useState(false)
  const registered=groupBdpAccountLines(account?.lines??[]).map(group=>({...group.line,quantity:group.quantity,total:group.total}))
  const lineCount=items.length+registered.length
  const [platePicker,setPlatePicker]=useState(false)
  const [plateChoices,setPlateChoices]=useState<BdpMarbellaChoices>(emptyBdpMarbellaChoices)
  const [requestKey,setRequestKey]=useState<string|null>(null)
  const [status,setStatus]=useState<Status|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const submitting=useRef(false)
  const productViewport=useRef<HTMLDivElement>(null)
  const [viewport,setViewport]=useState({width:0,height:0})
  useLayoutEffect(()=>{
    const element=productViewport.current
    if(!element)return
    const measure=()=>{
      const width=element.clientWidth,height=element.clientHeight
      setViewport(old=>old.width===width&&old.height===height?old:{width,height})
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(element)
    return()=>observer.disconnect()
  },[])

  useEffect(()=>{setAccountOpen(false);setExpandedLine(null);setAddedFeedback({})},[storageKey])
  useLayoutEffect(()=>{
    const counts=(lines:Line[])=>{
      const result=new Map<number,number>()
      for(const line of lines){
        const canonical=bdpExtraWholePlu(line.plu)
        result.set(canonical,(result.get(canonical)??0)+line.quantity)
        for(const extra of line.extras??[]){const id=bdpExtraWholePlu(extra.plu);result.set(id,(result.get(id)??0)+extra.quantity*line.quantity)}
      }
      return result
    }
    const before=counts(previousFeedbackItems.current)
    const after=counts(items)
    previousFeedbackItems.current=items
    const changes:Record<number,{key:number;delta:number;phase:number}>={}
    for(const [plu,quantity] of after){
      const delta=quantity-(before.get(plu)??0)
      if(delta>0){const phase=1-(feedbackParity.current.get(plu)??0);feedbackParity.current.set(plu,phase);changes[plu]={key:++feedbackSequence.current,delta,phase}}
    }
    if(!Object.keys(changes).length)return
    setAddedFeedback(old=>({...old,...changes}))
  },[items])
  useEffect(()=>{
    if(!accountOpen){setExpandedLine(null);return}
    const collapse=(event:PointerEvent)=>{
      const target=event.target
      if(target instanceof Element&&!target.closest('[data-bdp-quick-actions], [data-bdp-row-toggle]:not(:disabled)'))setExpandedLine(null)
    }
    document.addEventListener('pointerdown',collapse,true)
    return()=>document.removeEventListener('pointerdown',collapse,true)
  },[accountOpen])
  useEffect(()=>{if(account&&accountRefreshing)setAccountRefreshing(false)},[account,accountRefreshing])

  useEffect(()=>{
    try{
      const raw=localStorage.getItem(storageKey)
      if(raw){
        const value=JSON.parse(raw) as Stored
        if(value.requestKey&&Array.isArray(value.items)){previousFeedbackItems.current=value.items;setItems(value.items);setRequestKey(value.requestKey);setGeneralNote(value.generalNote??'')}
      }
    }catch{}
  },[storageKey])

  useEffect(()=>{
    let stopped=false
    let running=false
    const refresh=async()=>{
      if(running)return
      running=true
      try{
        const url='/api/staff/bdp?status=1'+(tableNumber>0?'&mesa='+tableNumber:'')+(requestKey?'&requestKey='+encodeURIComponent(requestKey):'')
        const res=await fetch(url,{cache:'no-store'})
        const data=await res.json()
        if(!res.ok)throw Error(data.error??'No se pudo consultar BDP')
        if(!stopped)setStatus(data)
      }catch{if(!stopped)setStatus(null)}
      finally{running=false}
    }
    void refresh()
    const timer=setInterval(()=>void refresh(),2000)
    return()=>{stopped=true;clearInterval(timer)}
  },[requestKey,tableNumber])

  const units=items.reduce((sum,x)=>sum+x.quantity*(1+(x.extras??[]).reduce((n,e)=>n+e.quantity,0)),0)
  const byId=new Map(products.map(p=>[p.id,p]))
  const quantityOf=(plu:number,portion:Portion)=>{
    const half=BDP_EXTRA_HALF_PLU[plu]
    const actualPlu=half&&portion==='medio'?half:plu
    const actualPortion=half?'entero':portion
    return items.filter(x=>x.plu===actualPlu&&(x.portion??'entero')===actualPortion).reduce((sum,x)=>sum+x.quantity,0)
  }
  const plateConfig=catalog?.platoMarbella
  const hasPlate=items.some(x=>x.plu===BDP_MARBELLA_PLU||x.choices)
  const plateComplete=!!plateConfig&&isBdpMarbellaComplete(plateChoices,plateConfig)
  const extraUnitPrice=(line:Line)=>(line.extras??[]).reduce((sum,x)=>sum+(Number(byId.get(x.plu)?.precio_base)||0)*x.quantity,0)
  const total=items.reduce((sum,x)=>sum+((selectedPrice(byId.get(x.plu),x.portion)||0)+extraUnitPrice(x))*x.quantity,0)
  let nativeIssue=''
  const needsThird=items.some(x=>x.portion==='jamon')
  let needsNative=false
  let directSupplementDraft=false
  let directModifierDraft=false
  let directPackDraft=false
  let mixedPackDraft=false
  try{const parsed=parseNativeDraft(items,generalNote);needsNative=requiresNativeDraft(parsed);directSupplementDraft=supportsDirectSupplementDraft(parsed);directModifierDraft=supportsDirectModifierDraft(parsed);directPackDraft=supportsDirectPackDraft(parsed);mixedPackDraft=supportsMixedDirectPackDraft(parsed)}catch(e){nativeIssue=e instanceof Error?e.message:'Comanda inválida'}
  const extrasRootIds=new Set(categories.filter(c=>c.parentId===null&&c.name.trim().toLocaleLowerCase('es')==='extras').map(c=>c.id))
  const extraIds=new Set(categories.filter(c=>extrasRootIds.has(c.id)||(c.parentId!==null&&extrasRootIds.has(c.parentId))).flatMap(c=>c.products))
  const extraProducts=products.filter(p=>extraIds.has(p.id)&&BDP_NATIVE_EXTRA_PRICES[p.id]!==undefined&&!isBdpHalfExtra(p.id)&&Number(p.precio_base)>0)
  for(const p of extraProducts){const half=BDP_EXTRA_HALF_PLU[p.id];if(half&&byId.has(half))extraIds.add(half)}
  const roots=categories.filter(c=>c.parentId===null&&!c.hidden)
  const drinkRoots=new Set(categories.filter(c=>c.parentId===null&&isCartaDrinksSection(c.name)).map(c=>c.id))
  const drinkIds=new Set(categories.filter(c=>drinkRoots.has(c.id)||(c.parentId!==null&&drinkRoots.has(c.parentId))).flatMap(c=>c.products))
  const tabs=roots
  const active= tabs.find(c=>c.id===category)?.id??tabs[0]?.id??null
  // Platos se muestra como una única sección; el Plato Marbella conserva su configurador.
  const activeRoot=roots.find(c=>c.id===active)
  const isPlatos=activeRoot?.name.trim().toLocaleLowerCase('es')==='platos'
  const {children,compactGrid}=bdpOrderSections(categories,isPlatos?undefined:activeRoot)
  const activeChild=resolveMobileChild(children,child)
  const categoryIcon=(tab:{name:string;coverPhotoUrl?:string|null})=>(
    <span className={styles.categoryIcon} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- URL de catálogo, sin transformación de carta */}
      {tab.coverPhotoUrl?<img className={styles.categoryThumbnail} src={tab.coverPhotoUrl} alt="" loading="eager" decoding="async"/>:<LayoutGrid size={20} strokeWidth={1.6}/>}
    </span>
  )
  const term=search.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const normalize=(s:string)=>s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  // Search the published menu only; unclassified/internal PLUs remain available for account reconciliation.
  const ids=term?[...new Set(roots.flatMap(root=>visibleIds(categories,products,root.id,null)))]:activeChild?children.find(c=>c.id===activeChild)?.products??[]:active?visibleIds(categories,products,active,null):[]
  const filtered=ids.flatMap(id=>{
    const p=byId.get(id)
    if(!p||isBdpHalfExtra(id)||plateConfig?.componentIds.includes(id)||(id===22&&byId.has(21)))return []
    const name=id===BDP_MARBELLA_PLU?'Plato Marbella':p.display_name??p.nombre
    return !term||normalize(name).includes(term)||normalize(p.nombre).includes(term)||(p.id===21&&normalize('tostadas aceite tomate jamón').includes(term))||String(p.id)===term?[p]:[]
  })
  useEffect(()=>{productViewport.current?.scrollTo({top:0,behavior:'auto'})},[active,activeChild,term])
  const gridWidth=Math.max(1,(viewport.width||360)-10)
  const gridHeight=Math.max(1,(viewport.height||540)-13)
  const grid=!term&&compactGrid&&activeChild===compactGrid.id
    ?calculateBdpFourRowGrid(filtered.length,gridWidth,gridHeight,compactGrid.columns)
    :calculateBdpGrid(filtered.length,gridWidth,gridHeight,false)
  const gridRows=Array.from({length:Math.ceil(filtered.length/grid.columns)},(_,index)=>
    filtered.slice(index*grid.columns,(index+1)*grid.columns))
  const gridStyle:CSSProperties={
    gap:grid.gap+'px',
    '--bdp-grid-gap':grid.gap+'px',
    '--bdp-row-height':grid.rowHeight+'px',
    '--bdp-tile-size':grid.tileSize+'px',
    '--bdp-photo-height':grid.photoHeight+'px',
    '--bdp-controls-height':grid.controlsHeight+'px',
    '--bdp-control-row-height':grid.controlsHeight+'px',
    '--bdp-quantity-face-height':(grid.tileSize<108?18:20)+'px',
    '--bdp-controls-gap':grid.controlsGap+'px',
    '--bdp-info-height':grid.infoHeight+'px',
    '--bdp-name-size':grid.nameSize+'px',
    '--bdp-price-size':grid.priceSize+'px',
    '--bdp-dual-price-size':grid.dualPriceSize+'px',
    '--bdp-name-lines':grid.nameLines,
  } as CSSProperties
  const displayName=(p:Product)=>p.id===BDP_MARBELLA_PLU?'Plato Marbella':p.display_name??p.nombre
  const current=status?.job
  const finished=current&&['confirmed','rejected','expired'].includes(current.status)
  const operationAllowed=status?.operationAllowed===true
  useEffect(()=>{
    if(!operationAllowed){setEditGeneral(false);setEditLine(null);setExtraPicker(null);setPortionPicker(null);setPlatePicker(false)}
  },[operationAllowed])
  const queueBlock=bdpOrderQueueBlock(status?.queueMultiple,status?.active,status?.tableActive)
  if(!nativeIssue&&directModifierDraft&&!habitualClientCode&&status?.ready&&!status.modifiersReady&&!status.nativeReady)nativeIssue='El agente TPV1 no admite todavía comentarios en mesas normales.'
  const canSend=operationAllowed&&!accountCancelPending&&!accountBusy&&!accountRefreshing&&!!catalog&&!catalogLoading&&!catalogError&&!!status?.ready&&!queueBlock&&units>0&&units<=20&&!busy&&!current&&!nativeIssue&&(!habitualClientCode||!!status?.habitualOrderReady)&&(!needsThird||!!status?.thirdPortionReady&&Number(byId.get(21)?.jamon_price)>0)&&(hasPlate?(!!status?.packReady&&(directPackDraft||mixedPackDraft&&!!status?.packMixReady)):(!needsNative||!!habitualClientCode||!!status?.nativeReady||(directSupplementDraft&&!!status?.supplementsReady)||(directModifierDraft&&!!status?.modifiersReady)))
  useEffect(()=>{
    if(!requestKey||status?.job?.status!=='confirmed'||status.job.table_number!==tableNumber||returnedRequest.current===requestKey)return
    returnedRequest.current=requestKey
    try{localStorage.removeItem(storageKey)}catch{}
    toast.success('Comanda confirmada en BDP')
    if(!accountOpen){onBack();return}
    setItems([]);setGeneralNote('');setRequestKey(null);setError('')
    setAccount(null);setAccountRefreshing(true);setAccountRefresh(n=>n+1)
    setStatus(old=>old?{...old,job:null}:null)
  },[requestKey,status?.job?.status,status?.job?.table_number,storageKey,tableNumber,onBack,accountOpen])
  const change=(plu:number,delta:number,portion:Portion='entero')=>{
    if(!operationAllowed||requestKey||busy||accountCancelPending||plu===BDP_MARBELLA_PLU||!(Number(byId.get(plu)?.precio_base)>0))return
    if(portion==='jamon'&&(plu!==21||delta>0&&(!status?.thirdPortionReady||!(selectedPrice(byId.get(plu),portion)>0))))return
    if(portion==='medio'&&!(Number(byId.get(plu)?.medio_price)>0))return
    const half=BDP_EXTRA_HALF_PLU[plu]
    if(half){if(portion==='medio'){if(!(Number(byId.get(half)?.precio_base)>0))return;plu=half}portion='entero'}
    if(delta>0&&units>=20){toast.error('Máximo 20 unidades en el piloto');return}
    if(delta<0){const target=[...items].reverse().find(x=>x.plu===plu&&(x.portion??'entero')===portion);if(!target)return;if(target.quantity===1&&!window.confirm('¿Eliminar la última unidad de '+draftDescription(target).name+'?'))return}
    if(delta>0||items.some(x=>x.plu===plu&&(x.portion??'entero')===portion))vibrateOnQuantityChange()
    setItems(old=>{
      const matches=(x:Line)=>x.plu===plu&&(x.portion??'entero')===portion
      if(delta>0){
        const index=old.findIndex(x=>matches(x)&&!modifiedLine(x))
        return index<0?[...old,{plu,quantity:delta,portion,lineId:crypto.randomUUID()}]:old.map((x,i)=>i===index?{...x,quantity:x.quantity+delta}:x)
      }
      let index=old.length-1
      while(index>=0&&!matches(old[index]))index--
      if(index<0)return old
      return old.flatMap((x,i)=>i!==index?[x]:x.quantity+delta>0?[{...x,quantity:x.quantity+delta}]:[])
    })
  }
  const removeDraftLine=(key:string)=>{
    if(!operationAllowed||requestKey||busy||accountCancelPending)return
    const target=items.find(line=>lineKey(line)===key)
    if(!target||!window.confirm('¿Eliminar '+target.quantity+' × '+draftDescription(target).name+' de la comanda pendiente?'))return
    setItems(old=>old.filter(x=>lineKey(x)!==key));setExpandedLine(null)
  }
  const clearDraft=()=>{setItems([]);setGeneralNote('');setExpandedLine(null);setError('')}
  const openLineEditor=(line:Line,mode:'comment'|'supplement')=>{
    if(!operationAllowed||requestKey||busy)return
    const extras=new Map<number,number>()
    for(const e of line.extras??[]){const id=mode==='supplement'?bdpExtraPluForParent(e.plu,line.plu,line.portion??'entero'):e.plu;extras.set(id,(extras.get(id)??0)+e.quantity)}
    setEditLine({key:lineKey(line),note:line.note??'',extras:[...extras].map(([plu,quantity])=>({plu,quantity})),count:1,mode})
  }
  const saveLineEditor=()=>{
    if(!operationAllowed||!editLine||requestKey||busy)return
    const target=items.find(line=>lineKey(line)===editLine.key)
    if(!target)return
    const count=Math.min(target.quantity,Math.max(1,editLine.count))
    const additional=editLine.extras.reduce((n,x)=>n+x.quantity,0)
    const previous=(target.extras??[]).reduce((n,x)=>n+x.quantity,0)
    if(units+(additional-previous)*count>20){toast.error('Máximo 20 unidades en el piloto');return}
    const note=editLine.note.split(/\r?\n/).map(normalizeHandyText).filter(Boolean).join('\n')
    try{splitHandyNotes(note)}catch(e){toast.error(e instanceof Error?e.message:'Comentario incompatible');return}
    if(note!==editLine.note.trim())toast.message('Comentario adaptado a los caracteres compatibles con BDP')
    const extras=editLine.extras.filter(x=>x.quantity>0)
    if(additional!==previous)vibrateOnQuantityChange()
    setItems(old=>old.flatMap(line=>{
      if(lineKey(line)!==editLine.key)return [line]
      const updated={...line,note:note||undefined,extras:extras.length?extras:undefined}
      if(count===line.quantity)return [updated]
      return [{...line,quantity:line.quantity-count},{...updated,quantity:count,lineId:crypto.randomUUID()}]
    }))
    setEditLine(null)
  }
  const addExtraToLine=(product:Product,line:Line)=>{
    if(!operationAllowed||requestKey||busy||units>=20)return
    const extras=(line.extras??[]).map(x=>({...x}))
    const plu=bdpExtraPluForParent(product.id,line.plu,line.portion??'entero')
    if(line.choices||line.plu===BDP_MARBELLA_PLU||BDP_NATIVE_EXTRA_PRICES[plu]===undefined||!(Number(byId.get(plu)?.precio_base)>0)){toast.error('Suplemento no validado para esta preparación.');return}
    const existing=extras.find(x=>x.plu===plu)
    if(existing)existing.quantity++;else extras.push({plu,quantity:1})
    vibrateOnQuantityChange()
    setItems(old=>old.flatMap(x=>{
      if(lineKey(x)!==lineKey(line))return [x]
      if(x.quantity===1)return [{...x,extras}]
      return [{...x,quantity:x.quantity-1},{...x,quantity:1,lineId:crypto.randomUUID(),extras}]
    }))
    setExtraPicker(null)
  }
  const selectPortion=(product:Product,delta:1|-1)=>{
    if(!operationAllowed||requestKey||busy||accountCancelPending)return
    if(product.id===BDP_MARBELLA_PLU){
      if(delta<0){
        const target=[...items].reverse().find(line=>line.plu===product.id)
        if(!target)return
        if(target.quantity===1&&!window.confirm('¿Eliminar la última unidad de '+draftDescription(target).name+'?'))return
        vibrateOnQuantityChange()
        setItems(old=>{
          let index=old.length-1
          while(index>=0&&old[index].plu!==product.id)index--
          return index<0?old:old.flatMap((line,i)=>i!==index?[line]:line.quantity>1?[{...line,quantity:line.quantity-1}]:[])
        })
      }else{
        if(!plateConfig){toast.error('No se pudo cargar la composición del Plato Marbella');return}
        if(units>=20){toast.error('Máximo 20 unidades en el piloto');return}
        setPlateChoices(emptyBdpMarbellaChoices());setPlatePicker(true)
      }
      return
    }
    if(Number(product.medio_price)>0){setPortionPicker({plu:product.id,delta});return}
    if(delta>0&&extraIds.has(product.id)){setExtraPicker(product);return}
    change(product.id,delta)
  }
  const confirmPlate=()=>{
    if(!operationAllowed||!plateComplete||!plateConfig||requestKey||busy||units>=20)return
    const choices: BdpMarbellaChoices={entrante:[...plateChoices.entrante],principal:[...plateChoices.principal],guarnicion:[...plateChoices.guarnicion]}
    const plateKey=crypto.randomUUID()
    vibrateOnQuantityChange()
    setItems(old=>old.reduce((sum,line)=>sum+line.quantity*(1+(line.extras??[]).reduce((n,e)=>n+e.quantity,0)),0)>=20?old:[...old,{plu:plateConfig.launcherId,quantity:1,portion:'entero',plateKey,choices}])
    setPlatePicker(false)
  }
  const send=async()=>{
    if(!canSend||submitting.current)return
    if(!requestKey&&!window.confirm('¿Enviar esta comanda real a BDP?'))return
    submitting.current=true
    setBusy(true);setError('')
    try{
      const key=requestKey??crypto.randomUUID()
      localStorage.setItem(storageKey,JSON.stringify({requestKey:key,items,generalNote}))
      setRequestKey(key)
      const res=await fetch('/api/staff/bdp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:key,tableNumber,items,generalNote,...(habitualClientCode?{habitualClientCode,habitualPriceRevision:catalog?.habitualPriceRevision}:{})})})
      const data=await res.json()
      if(!res.ok){
        if(data.code==='BDP_DIRECT_UNAVAILABLE'){
          if(!requestKey){try{localStorage.removeItem(storageKey)}catch{};setRequestKey(null)}
          setError(data.error??'TPV1 no admite esta combinación.')
          setStatus(old=>old?{...old,ready:false,nativeReady:false,supplementsReady:false,modifiersReady:false,packReady:false,packMixReady:false,habitualOrderReady:false,inspectReady:false,manageReady:false,cancelProductReady:false,cancelLinePilotReady:false,tableOpsReady:false}:null)
          return
        }
        // 400 is a definitive validation rejection before the server inserts a job.
        if(data.code==='BDP_QUEUE_NOT_ADDED'){
          try{localStorage.removeItem(storageKey)}catch{}
          setRequestKey(null)
        }
        if(data.code==='BDP_PRICE_CHANGED')onRetryCatalog()
        if((res.status===400||data.code==='BDP_CLOCK_REQUIRED'||data.code==='BDP_PRICE_CHANGED')&&!requestKey){try{localStorage.removeItem(storageKey)}catch{};setRequestKey(null)}
        throw Error(data.error??'No se pudo registrar la comanda')
      }
      setStatus(old=>old?{...old,job:data.job}:null)
    }catch(e){setError(e instanceof Error?e.message:'Comprueba el estado de la petición antes de repetirla.')}
    finally{setBusy(false);submitting.current=false}
  }
  const reset=()=>{
    if(!finished)return
    localStorage.removeItem(storageKey)
    setRequestKey(null);if(current?.status==='confirmed'){setItems([]);setGeneralNote('')};setError('')
    setStatus(old=>old?{...old,job:null}:null)
  }
  const goBack=()=>{
    onBack()
  }
  const locked=!operationAllowed||!!requestKey||busy||accountCancelPending
  const onOrderClick=(event:MouseEvent<HTMLElement>)=>{
    const target=event.target instanceof Element?event.target:null
    if(tableNumber>0&&target&&event.currentTarget.contains(target)&&!target.closest('button'))setAccountOpen(true)
  }
  const draftDescription=(line:Line)=>{
    const product=byId.get(line.plu)
    const price=product?selectedPrice(product,line.portion)+extraUnitPrice(line):NaN
    const name=bdpAccountDisplayName(line.plu,product?displayName(product):`PLU ${line.plu}`,line.portion??'entero')
    const sandwich=isBdpAccountSandwich(line.plu)
    const choices=line.choices
    const components=choices?BDP_MARBELLA_SLOTS.flatMap(slot=>{
      const selected=choices[slot]
      return (Array.isArray(selected)?selected:selected==null?[]:[selected]).map(id=>{
        const option=byId.get(id)
        return option?displayName(option):'PLU '+id
      })
    }):[]
    const portion=!choices&&!sandwich&&(Number(product?.medio_price)>0||line.portion==='medio'||line.portion==='jamon')?(' · '+bdpPortionLabel(line.plu,line.portion??'entero')):''
    return {product,price,name,portion,components}
  }
  const decreaseDraftLine=(key:string)=>{
    if(locked)return
    const target=items.find(line=>lineKey(line)===key)
    if(!target)return
    if(target.quantity===1&&!window.confirm('¿Eliminar la última unidad de '+draftDescription(target).name+'?'))return
    vibrateOnQuantityChange()
    setItems(old=>old.flatMap(line=>lineKey(line)!==key?[line]:line.quantity>1?[{...line,quantity:line.quantity-1}]:[]))
    if(target.quantity===1)setExpandedLine(null)
  }
  const canIncrementDraftLine=(line:Line)=>!items.some(other=>other.plu===line.plu&&(other.portion??'entero')===(line.portion??'entero')&&modifiedLine(other))&&units+1+(line.extras??[]).reduce((n,e)=>n+e.quantity,0)<=20
  const incrementDraftLine=(key:string)=>{
    if(locked)return
    const target=items.find(line=>lineKey(line)===key)
    if(!target||!canIncrementDraftLine(target))return
    vibrateOnQuantityChange()
    const perUnit=1+(target.extras??[]).reduce((n,e)=>n+e.quantity,0)
    if(units+perUnit>20){toast.error('Máximo 20 unidades en el piloto');return}
    setItems(old=>{
      const actual=old.find(line=>lineKey(line)===key)
      if(!actual||old.reduce((n,line)=>n+line.quantity*(1+(line.extras??[]).reduce((s,e)=>s+e.quantity,0)),0)+perUnit>20)return old
      if(old.some(line=>line.plu===actual.plu&&(line.portion??'entero')===(actual.portion??'entero')&&modifiedLine(line)))return old
      if(actual.choices)return [...old,{...actual,quantity:1,plateKey:crypto.randomUUID(),lineId:crypto.randomUUID()}]
      return old.map(line=>lineKey(line)===key?{...line,quantity:line.quantity+1}:line)
    })
  }
  const sendAction=(instance:string,compact=false)=>{
    if(!items.length)return null
    if(finished)return <Button type="button" variant="primary" instance={instance+'-reset'} aria-label="Editar comanda" onClick={reset}>{compact?'Editar':'Editar comanda'}</Button>
    const label=current?labels[current.status]:requestKey?'Consultar y reenviar':'Enviar'
    const short=current?(current.status==='queued'?'En cola':current.status==='executing'?'En curso':'Revisar'):requestKey?'Revisar':'Enviar'
    return <Button type="button" variant="primary" instance={instance} aria-label={label} disabled={!canSend} loading={busy} onClick={()=>void send()}>{compact?short:label}</Button>
  }
  const pendingRows=items.map(line=>{
    const {product,price,name,portion,components}=draftDescription(line)
    const unit=Number.isFinite(price)&&price>0?money(price):'—'
    const key='draft:'+lineKey(line)
    const expanded=expandedLine===key
    return <div key={key} className={styles.quickRow} data-expanded={expanded}>
      <button type="button" data-bdp-row-toggle="" onClick={()=>setExpandedLine(old=>old===key?null:key)} aria-expanded={expanded} aria-label={'Detalle y acciones de '+name} className={styles.manageLine} data-element="bdp-account-line" data-order-state="draft" data-multiple={line.quantity>1}>
      <BdpAccountThumbnail product={product} quantity={line.quantity}/>
      <span className={styles.manageProduct} title={[name+portion,...components,line.note,...(line.extras??[]).map(extra=>'+ '+extra.quantity+'× '+(byId.get(extra.plu)?displayName(byId.get(extra.plu)!):'PLU '+extra.plu))].filter(Boolean).join(' · ')}>
        <strong>{name}</strong>
        {portion&&<span>{portion}</span>}
        {components.map((component,index)=><span key={index} data-bdp-component="">{!expanded&&' · '}{component}</span>)}
        {line.note&&<span> · {line.note}</span>}
        {line.extras?.map(extra=><span key={extra.plu}> · + {extra.quantity}× {byId.get(extra.plu)?displayName(byId.get(extra.plu)!):'PLU '+extra.plu}</span>)}
      </span>
      <span className={styles.managePrices}>{line.quantity>1&&<span className={styles.manageUnitPrice}>{unit}</span>}<span className={styles.managePrice}>{Number.isFinite(price)&&price>0?money(price*line.quantity):'—'}</span></span>
      </button>
      {expanded&&<button type="button" data-design-exception="native-business-button:acción rápida compacta de una fila BDP" data-action="delete" data-bdp-quick-actions="" className={styles.quickDelete} aria-label="Eliminar fila" title="Eliminar fila" disabled={locked} onClick={()=>removeDraftLine(lineKey(line))}><Trash2 size={17}/></button>}
      {expanded&&<div className={styles.quickActions} data-bdp-quick-actions="" role="group" aria-label={'Acciones de '+name}>
        <button type="button" data-design-exception="native-business-button:acción rápida compacta de una fila BDP" aria-label="Añadir suplemento" title="Añadir suplemento" disabled={locked||!!line.choices||line.plu===BDP_MARBELLA_PLU} onClick={()=>openLineEditor(line,'supplement')}><span>Suplemento</span></button>
        <button type="button" data-design-exception="native-business-button:acción rápida compacta de una fila BDP" aria-label="Añadir comentario" title="Añadir comentario" disabled={locked} onClick={()=>openLineEditor(line,'comment')}><span>Comentario</span></button>
        <button type="button" aria-label="Restar una unidad" title="Restar una unidad" disabled={locked} data-action="decrease" onClick={()=>decreaseDraftLine(lineKey(line))}><span aria-hidden="true">−</span></button>
        <button type="button" aria-label="Sumar una unidad" title={canIncrementDraftLine(line)?'Sumar una unidad':'No se puede aumentar esta línea con los límites de envío de BDP'} disabled={locked||!canIncrementDraftLine(line)} data-action="increase" onClick={()=>incrementDraftLine(lineKey(line))}><span aria-hidden="true">+</span></button>
      </div>}
    </div>
  })
  return(
    <div className="carta-shared-scene flex h-full min-h-0 flex-1 flex-col overflow-hidden text-white" style={{background:'transparent'}}>
      <div className={`${styles.orderHost} flex h-full min-h-0 w-full flex-col gap-1.5`} inert={portionPicker!==null}>
        <header className="relative z-40 grid w-full shrink-0 grid-cols-[fit-content(45%)_minmax(0,1fr)_max-content] items-center gap-1">
          <div className="flex min-w-0 items-center justify-start">
            <button type="button" onClick={goBack} className="flex h-11 w-8 shrink-0 items-center justify-center text-white" aria-label="Volver"><ArrowLeft size={22}/></button>
            <h1 className="min-w-0 truncate text-xs font-semibold text-white" title={customerName}>M {tableNumber}{customerName?.trim() ? ' · ' + customerName.trim().split(/\s+/)[0] : ''}</h1>
          </div>
          <div className="flex min-w-0 items-center justify-center">
            <div className="flex h-[var(--espacio-8)] w-full min-w-0 items-center gap-2 rounded-full border border-white/15 bg-[var(--buscador-global-fondo)] px-3 text-white/60 focus-within:ring-1 focus-within:ring-white/50">
              <Search aria-hidden size={14} className="shrink-0"/>
              <input type="search" autoComplete="off" aria-label="Buscar producto" placeholder="Buscar producto..." value={search}
                onChange={e=>{setSearch(e.target.value)}}
                className="h-full w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-white/60"/>
            </div>
          </div>
          <div className="flex min-w-0 items-center justify-end gap-1.5 text-right text-[10px] font-semibold leading-tight text-white/75">
            <span>Conexión</span>
            <span role="img" aria-label={status?.ready?'Conectado':'Sin conexión'} className={'flex size-4 shrink-0 items-center justify-center rounded-full text-white '+(status?.ready?'bg-[var(--color-positivo)]':'bg-[var(--color-critico)]')}>
              {status?.ready?<Check size={11} strokeWidth={3} aria-hidden/>:<X size={11} strokeWidth={3} aria-hidden/>}
            </span>
          </div>
          {(status?.operationAllowed===false||error||nativeIssue||current?.result?.detail||(!current&&queueBlock))&&(
            <div className={styles.orderStatusOverlay} role="status">
              {status?.operationAllowed===false&&<p>Modo consulta · {status.operationMessage}</p>}
              {nativeIssue&&<p role="alert">{nativeIssue}</p>}
              {!current&&queueBlock&&<p>{queueBlock==='reconciliation'?'Hay un envío pendiente de revisión en BDP.':queueBlock==='table'?'Esta mesa ya tiene una operación pendiente.':'Otra comanda ocupa el ejecutor.'}</p>}
              {current?.result?.detail&&<p>{current.result.detail}</p>}
              {error&&<p className="text-rose-200" role="alert">{error}</p>}
            </div>
          )}
        </header>
        {catalog&&<nav aria-label="Categorías" className={`${styles.categoryNav} custom-scrollbar`}>
          {tabs.map(tab=><button key={tab.id} type="button" aria-pressed={active===tab.id&&!term} onClick={()=>{setCategory(tab.id);setChild(null);setSearch('')}} className={styles.categoryItem}>
            {categoryIcon(tab)}
            <span className={styles.categoryName}>{tab.name}</span>
          </button>)}
        </nav>}
        {children.length>0&&!term&&<nav aria-label="Subcategorías" className={`${styles.subcategoryNav} custom-scrollbar`}>
          <div className={styles.subcategoryTabs}>
            {children.map(tab=><CartaSubcategoryPickerButton key={tab.id} variant="label" label={tab.name.replace(/^Bocadillos\s*[-–—]\s*(Calientes|Fríos|Especiales)\s*$/i, '$1').replace(/^Bebidas\s*[-–—]\s*/i, '')} isActive={activeChild===tab.id} onClick={()=>{setChild(tab.id)}}/>)}
          </div>
        </nav>}
        <div ref={productViewport} aria-busy={catalogLoading} className={`${styles.productViewport} mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto overscroll-contain custom-scrollbar`}>
          {!catalog&&catalogLoading?<div className="flex h-full items-center justify-center text-white" role="status" aria-label="Cargando productos"><LoadingSpinner size="lg"/></div>:!catalog?<div className="flex h-full flex-col items-center justify-center gap-2 text-center text-white/80" role="alert"><p className="text-sm">{catalogError||'No se pudo cargar el catálogo'}</p><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>:
          <div className={styles.productGridContent}>
              <div className={styles.grid} style={gridStyle} data-design-exception="product-grid:densidad adaptativa del comandero según productos y viewport">
                {gridRows.map((row,index)=><div className={styles.gridRow} key={index}>{row.map(p=>{
                  const quantity=quantityOf(p.id,'entero')+quantityOf(p.id,'medio')+(p.id===21?quantityOf(p.id,'jamon'):0)
                  const unavailable=!(Number(p.precio_base)>0)
                  const feedback=addedFeedback[p.id]
                  const iosDirectAdd=iosHaptic&&!locked&&!unavailable&&units<20&&p.id!==BDP_MARBELLA_PLU&&!extraIds.has(p.id)&&!(Number(p.medio_price)>0)
                  const iosDirectRemove=iosHaptic&&!locked&&!unavailable&&quantity>0&&!(Number(p.medio_price)>0)
                  const addOne=()=>selectPortion(p,1)
                  const removeOne=()=>selectPortion(p,-1)
                  const addTarget=<>
                    <button type="button" className={styles.productTap} disabled={locked||unavailable} aria-label={'Añadir '+displayName(p)} onClick={addOne} data-design-exception="native-business-button:la tarjeta sin unidades o la foto permite añadir"/>
                    {iosDirectAdd&&<IosAddHaptic onAdd={addOne} overlayClass={styles.iosCardHaptic}/>}
                  </>
                  return <div key={p.id} className={styles.saleCard} data-bdp-product-id={p.id} data-bdp-pulse={feedback?String(feedback.phase):undefined}>
                    {quantity===0&&addTarget}
                    <div className={styles.photo} data-has-quantity={quantity>0}>
                      <div className={styles.imageFrame}>
                        {quantity>0&&addTarget}
                        <div className={`${styles.imageInner} ${isCartaDrinksSection(p.category_parent_name)||drinkIds.has(p.id)?styles.drinkImage:''}`} data-compact-photo={BDP_COMPACT_PHOTO_IDS.has(p.id)||undefined}>
                          {p.photo_url&&<CartaMenuProductPhoto src={p.photo_url} alt="" scale={p.carta_photo_scale} articuloId={p.id} squareLayout/>}
                        </div>

                      </div>
                      {quantity>0&&<div data-design-exception="tactil:controles secundarios compactos" className={`${styles.controls} ${styles.quantityControls} ${locked?'opacity-60':''}`} role="group" aria-label={'Unidades de '+p.nombre}>
                          <span className={styles.hapticControl}><button type="button" data-action="remove" disabled={locked||unavailable} onClick={removeOne} aria-label={'Quitar una unidad de '+p.nombre}><span className={styles.quantityFace} aria-hidden>−</span></button>{iosDirectRemove&&<IosAddHaptic onAdd={removeOne}/>}</span>
                          <span className={styles.quantity} aria-label={quantity+' unidades seleccionadas'}>{quantity}</span>
                          <span className={styles.hapticControl}><button type="button" data-action="increment" disabled={locked||unavailable} onClick={addOne} aria-label={'Añadir una unidad de '+p.nombre}><span className={styles.quantityFace} aria-hidden>+</span></button>{iosDirectAdd&&<IosAddHaptic onAdd={addOne}/>}</span>
                      </div>}
                      {feedback&&<div key={feedback.key} className={styles.addedFeedback} aria-hidden="true" onAnimationEnd={event=>{if(event.target!==event.currentTarget)return;setAddedFeedback(old=>{if(old[p.id]?.key!==feedback.key)return old;const next={...old};delete next[p.id];return next})}}><span>+{feedback.delta}</span></div>}
                    </div>
                    <div className={styles.info}>
                      <p className={styles.name} title={displayName(p)}>{displayName(p)}</p>
                      
                    </div>
                  </div>
                })}</div>)}
              </div>
              {!filtered.length&&!catalogLoading&&!catalogError&&<p className="py-6 text-center text-sm text-white/70">No hay productos.</p>}
              {catalogError&&<div className="flex items-center justify-center gap-2 py-2 text-xs text-rose-200" role="alert"><span>No se pudo actualizar el catálogo.</span><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>}
          </div>}
        </div>
        <footer className={styles.orderPanel} data-expanded={false} data-expandable={tableNumber>0} aria-label="Abrir cuenta de la mesa" aria-haspopup="dialog" tabIndex={0} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setAccountOpen(true)}}} onClick={onOrderClick}>
          {lineCount===0&&accountLoading&&<div className={styles.orderLoading} role="status" aria-label="Consultando BDP"><LoadingSpinner size="sm"/></div>}
          <ul className={styles.orderLines} aria-label="Productos de la comanda">
            {items.slice(0,orderPreviewCount).map(line=>{
              const {price,name,portion,components}=draftDescription(line)
              const preview=components.length?' · '+components.join(' / '):portion
              return <li key={lineKey(line)} className={styles.orderLine} data-order-state="draft">
                <span className={styles.orderLineName} title={name+preview}><span className={styles.orderProductName}>{name}</span><span className={styles.orderPortion}>{preview}</span></span>
                {line.quantity>1&&<span className={styles.orderUnitPrice}>{Number.isFinite(price)&&price>0?money(price):'—'}</span>}
                <span className={styles.orderLinePrice}>{Number.isFinite(price)&&price>0?money(price*line.quantity):'—'}</span>
              </li>
            })}
            {registered.slice(0,Math.max(0,orderPreviewCount-items.length)).map(line=>(
              <li key={'bdp-'+line.id} className={styles.orderLine}>
                <span className={styles.orderLineName} title={bdpAccountDisplayName(line.plu,line.name)}>{bdpAccountDisplayName(line.plu,line.name)}</span>
                {line.quantity>1&&<span className={styles.orderUnitPrice}>{money(line.total/line.quantity)}</span>}
                <span className={styles.orderLinePrice}>{money(line.total)}</span>
              </li>
            ))}
            {lineCount===0&&!accountLoading&&<li className={styles.orderEmpty}>{account?'Sin productos':'—'}</li>}
          </ul>
          <div className={styles.orderSummary}>
            {lineCount>0&&<>
              <span className={styles.orderTotalLabel}>Total</span>
              <strong className={styles.orderTotal}>{money(total+(account?.total??0))}</strong>
            </>}
            {items.length>0&&<div className={styles.orderSendSlot}>
              <span className={styles.orderTotal} aria-hidden="true">000,00</span>
              {sendAction('bdp-order-send',true)}
            </div>}
          </div>
        </footer>
      </div>
      <BdpTableManager key={tableNumber} tableNumber={tableNumber} storageScope={storageScope} open={accountOpen} onClose={()=>setAccountOpen(false)} refreshToken={accountRefresh} refreshPending={accountRefreshing} disabled={busy||!!requestKey} inspectReady={!!(status?.inspectReady??status?.manageReady)} ready={operationAllowed&&!requestKey&&!busy&&!accountRefreshing&&!!status?.manageReady} cancelLinePilotReady={operationAllowed&&!locked&&!accountRefreshing&&!!status?.cancelLinePilotReady && tableNumber===11} extendedReady={operationAllowed&&!locked&&!accountRefreshing&&!!status?.tableOpsReady} cancelProductReady={operationAllowed&&!locked&&!accountRefreshing&&!!status?.cancelProductReady} agentBusy={!!status?.active} products={byId} onInspection={setAccount} onBusyChange={setAccountBusy} onLoadingChange={setAccountLoading} draftRows={pendingRows} expandedLine={expandedLine} setExpandedLine={setExpandedLine} draftCount={items.length} draftTotal={total} draftStatus={<>{nativeIssue&&<p role="alert" className={styles.manageError}>{nativeIssue}</p>}{error&&<p role="alert" className={styles.manageError}>{error}</p>}{current?.result?.detail&&<p role="status">{current.result.detail}</p>}</>} draftNote={generalNote} onClearDraft={clearDraft} draftAllowed={operationAllowed&&!locked} onCancellationChange={setAccountCancelPending} draftActions={<button type="button" disabled={locked} className={styles.headerComment} data-design-exception="native-business-button:mismo estilo que comentario de fila BDP" title="Comentario general" aria-label="Comentario general de la comanda" onClick={()=>{setNoteDraft(generalNote);setEditGeneral(true)}}><span>Comentario</span></button>} sendAction={sendAction('bdp-account-send')}/>
      <Modal open={editGeneral} onClose={()=>setEditGeneral(false)} title="Comentario general" variant="compact" scheme="dark" hideHeaderDivider dismissScope="self" instance="bdp-general-note" parentInstance="bdp-table-management" footer={<Button type="button" variant="primary" instance="bdp-save-general-note" disabled={locked} onClick={()=>{const note=normalizeHandyText(noteDraft.replace(/\r?\n/g,' / '));try{parseNativeDraft([],note)}catch(e){toast.error(e instanceof Error?e.message:'Comentario incompatible');return}if(note!==noteDraft.trim())toast.message('Comentario adaptado a Handy');setGeneralNote(note);setEditGeneral(false)}}>Guardar</Button>}>
        <div className={styles.quickModifierEditor}><div className={styles.commentChips}>{catalog?.generalCommentOptions?.map(note=><button type="button" key={note} aria-pressed={noteDraft.split('\n').includes(note)} onClick={()=>setNoteDraft(old=>toggleComment(old,note,500))}>{note}</button>)}</div>
        <textarea className={styles.modifierInput} rows={4} maxLength={120} placeholder="Texto libre..." value={noteDraft} onChange={event=>setNoteDraft(event.target.value)}/>
        <p className={styles.plateNotice}>BDP imprime la observación como «GENERAL» junto a una línea nueva de cada destino cuando puede identificarla sin ambigüedad. Si no es posible, utiliza su aviso separado habitual. El texto se adapta a BDP.</p></div>
      </Modal>
      <Modal open={editLine!==null} onClose={()=>setEditLine(null)} title={editLine?.mode==='supplement'?'Añadir suplemento':'Añadir comentario'} variant="compact" scheme="dark" hideHeaderDivider dismissScope="self" instance="bdp-line-editor" parentInstance="bdp-table-management" footer={<Button type="button" variant="primary" instance="bdp-save-line" disabled={locked} onClick={saveLineEditor}>Guardar</Button>}>
        {editLine&&(()=>{const target=items.find(x=>lineKey(x)===editLine.key);if(!target)return null;return <div className={styles.quickModifierEditor}>
          <div className={styles.manageRowSummary}><BdpAccountThumbnail product={byId.get(target.plu)} quantity={target.quantity}/><strong>{draftDescription(target).name}{draftDescription(target).portion}</strong><span>{Number.isFinite(draftDescription(target).price)?money(draftDescription(target).price*target.quantity):'—'}</span></div>
          {target.quantity>1&&<label className={styles.modifierScope}>Aplicar a <select value={editLine.count} onChange={e=>setEditLine(old=>old?{...old,count:Number(e.target.value)}:old)}>{Array.from({length:target.quantity},(_,i)=><option key={i+1} value={i+1}>{i+1} de {target.quantity} unidades</option>)}</select></label>}
          {editLine.mode==='comment'&&<><label>Comentario</label><div className={styles.commentChips}>{byId.get(target.plu)?.commentOptions?.map(note=><button type="button" key={note} aria-pressed={editLine.note.split('\n').includes(note)} onClick={()=>setEditLine(old=>old?{...old,note:toggleComment(old.note,note,250)}:old)}>{note}</button>)}</div><textarea className={styles.modifierInput} rows={3} maxLength={250} value={editLine.note} placeholder="Texto libre..." onChange={e=>setEditLine(old=>old?{...old,note:e.target.value}:old)}/>
          </>}
          {editLine.mode==='supplement'&&<><strong>Suplementos por unidad</strong>
          {extraProducts.map(p=>byId.get(bdpExtraPluForParent(p.id,target.plu,target.portion??'entero'))).filter((p):p is Product=>!!p&&p.id!==target.plu&&bdpExtraWholePlu(p.id)!==bdpExtraWholePlu(target.plu)).map(p=>{const qty=editLine.extras.find(x=>x.plu===p.id)?.quantity??0;return <div key={p.id} className={styles.modifierExtra}><span>{displayName(p)} · {money(Number(p.precio_base))}</span><button type="button" disabled={qty===0} onClick={()=>setEditLine(old=>old?{...old,extras:old.extras.flatMap(x=>x.plu!==p.id?[x]:x.quantity>1?[{...x,quantity:x.quantity-1}]:[])}:old)}>−</button><span>{qty}</span><button type="button" disabled={qty>=20} onClick={()=>setEditLine(old=>old?{...old,extras:qty>0?old.extras.map(x=>x.plu===p.id?{...x,quantity:x.quantity+1}:x):[...old.extras,{plu:p.id,quantity:1}]}:old)}>+</button></div>})}
          </>}
          <p className={styles.plateNotice}>BDP todavía limita el envío a una unidad modificada por artículo y ración. Las combinaciones no admitidas se bloquean antes de enviarse.</p>
        </div>})()}
      </Modal>
      <Modal open={portionPicker!==null} onClose={()=>{ /* Solo una elección explícita o Cancelar cierra el selector. */ }} closeOnBackdrop={false} dismissScope="self" hideHeader hideCloseButton title={portionPicker&&byId.get(portionPicker.plu)?displayName(byId.get(portionPicker.plu)!):'Seleccionar formato'} variant="compact" instance="bdp-portion-picker">
        {portionPicker&&(()=>{const product=byId.get(portionPicker.plu);return <div className="flex flex-col items-center gap-3 py-2 text-center">
          {product&&<>
            {product.photo_url&&<div className="size-[76px] shrink-0 overflow-hidden rounded-xl bg-white"><CartaMenuProductPhoto src={product.photo_url} alt="" scale={product.carta_photo_scale} articuloId={product.id} squareLayout/></div>}
            <h2 className="m-0 break-words text-[15px] font-semibold leading-tight">{displayName(product)}</h2>
            <div className={`grid w-full gap-2.5 ${product.id===21?"grid-cols-3":"grid-cols-2"}`} role="group" aria-label={portionPicker.delta>0?'Añadir formato':'Quitar formato'}>
              {(product.id===21?(['entero','medio','jamon'] as const):(['medio','entero'] as const)).map(portion=>{const disabled=locked||!(Number(product.precio_base)>0)||!(selectedPrice(product,portion)>0)||(portion==='jamon'&&portionPicker.delta>0&&!status?.thirdPortionReady)||(portionPicker.delta<0?quantityOf(product.id,portion)===0:units>=20);const apply=()=>{change(product.id,portionPicker.delta,portion);setPortionPicker(null)};return <span key={portion} className={styles.hapticModalControl}><button type="button" className={`${styles.premiumPortion} flex min-h-11 touch-manipulation items-center justify-center px-3 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215c3d] disabled:opacity-60`} data-design-exception="native-business-button:mismo estilo del botón Añadir del comandero" disabled={disabled} onClick={apply}>{bdpPortionLabel(product.id,portion)}{product.id===21&&selectedPrice(product,portion)>0?' · '+money(selectedPrice(product,portion)):''}</button>{iosHaptic&&!disabled&&<IosAddHaptic onAdd={apply}/>}</span>})}
            </div>
          </>}
          <button type="button" className="min-h-10 touch-manipulation rounded-[6px] border border-zinc-300 bg-transparent px-6 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215c3d]" data-design-exception="native-business-button:cancelación explícita de selección obligatoria" onClick={()=>setPortionPicker(null)}>Cancelar</button>
        </div>})()}
      </Modal>
      <Modal open={extraPicker!==null} onClose={()=>setExtraPicker(null)} title={extraPicker?displayName(extraPicker):'Suplemento'} variant="compact" scheme="dark" hideHeaderDivider instance="bdp-extra-target">
        {extraPicker&&<div className={styles.quickModifierEditor}>
          <Button type="button" variant="secondary" instance="bdp-extra-general" disabled={locked} onClick={()=>{change(extraPicker.id,1);setExtraPicker(null)}}>A la cuenta general</Button>
          {items.filter(line=>!extraIds.has(line.plu)&&!line.choices&&line.plu!==BDP_MARBELLA_PLU&&BDP_NATIVE_EXTRA_PRICES[extraPicker.id]!==undefined).map(line=><Button key={lineKey(line)} type="button" variant="secondary" instance="bdp-extra-line" disabled={locked} onClick={()=>addExtraToLine(extraPicker,line)}>{line.quantity>1?'Una unidad de ':''}{byId.get(line.plu)?displayName(byId.get(line.plu)!):'PLU '+line.plu}{Number(byId.get(line.plu)?.medio_price)>0?' · '+bdpPortionLabel(line.plu,line.portion??'entero'):''}{line.note?' · '+line.note:''}{line.extras?.length?' · '+line.extras.map(e=>byId.get(e.plu)?displayName(byId.get(e.plu)!):'PLU '+e.plu).join(', '):''}</Button>)}
          <p className={styles.plateNotice}>El suplemento se registra como artículo asociado y su importe se suma a la línea.</p>
        </div>}
      </Modal>
      <Modal open={platePicker} onClose={()=>setPlatePicker(false)} title="Plato Marbella" variant="compact" scheme="dark" hideHeaderDivider instance="bdp-plato-marbella" footer={<Button type="button" variant="primary" instance="bdp-plato-confirm" disabled={!plateComplete||locked} onClick={confirmPlate}>Añadir</Button>}>
        {platePicker&&plateConfig&&<div className={styles.plateBuilder}>
          {BDP_MARBELLA_SLOTS.map(slot=><section key={slot} className={styles.plateSection} aria-label={plateLabels[slot]}>
            <h3 className={styles.plateSectionTitle}>{plateLabels[slot]}</h3>
            <div className={styles.plateOptions}>
              {plateConfig.options[slot].filter(id=>!hiddenPlatePickerPlu.has(id)).map(id=>{
                const option=byId.get(id)
                if(!option)return null
                const photo=option.photo_url||plateFallbackPhotos[id]
                const selected=plateChoices[slot].includes(id)
                const unavailable=!selected&&toggleBdpMarbellaChoice(plateChoices,slot,id)===plateChoices
                return <button type="button" key={id} aria-pressed={selected} disabled={unavailable} className={styles.plateOption} onClick={()=>setPlateChoices(old=>toggleBdpMarbellaChoice(old,slot,id))}>
                  <span className={styles.plateOptionImage} aria-hidden="true">{photo&&<CartaMenuProductPhoto src={photo} alt="" squareLayout/>}{selected&&<span className={styles.plateSelected}><Check size={9}/></span>}</span>
                  <span className={styles.plateOptionName}>{plateShortNames[id]??displayName(option)}</span>
                </button>
              })}
            </div>
          </section>)}
        </div>}
      </Modal>
    </div>
  )
}
