'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type TouchEvent, type MouseEvent } from 'react'
import { calculateBdpGrid } from '@/lib/staff/bdp-product-grid'
import { bdpPortionLabel, normalizeHandyText, parseNativeDraft, requiresNativeDraft, splitHandyNotes } from '@/lib/staff/bdp-native-order'
import styles from './BdpOrderView.module.css'
import { ArrowLeft, Check, ChevronUp, LayoutGrid, Search, Pencil, MessageSquarePlus, Trash2 } from 'lucide-react'
import { CartaSubcategoryPickerButton } from '@/components/carta/CartaSubcategoryPickerButton'
import { UNASSIGNED, unassignedIds, visibleIds, searchableIds, resolveMobileChild, BDP_MARBELLA_PLU, BDP_MARBELLA_SLOTS, emptyBdpMarbellaChoices, bdpMarbellaSelectionCount, toggleBdpMarbellaChoice, isBdpMarbellaComplete, type BdpMarbellaChoices, type BdpMarbellaStoredChoices, type BdpMarbellaSlot, type MobileCatalog, type MobileCatalogProduct } from '@/lib/staff/bdp-mobile-catalog'
import { CartaMenuProductPhoto } from '@/components/carta/CartaMenuProductPhoto'
import { isCartaDrinksSection } from '@/lib/carta-product-photo'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Modal } from '@/components/ui/modal'
import { toast } from 'sonner'
import { BdpTableManager, type BdpAccountInspection } from './BdpTableManager'

type Product=MobileCatalogProduct
type Portion='entero'|'medio'
type Extra={plu:number;quantity:number}
type Line={plu:number;quantity:number;portion?:Portion;plateKey?:string;choices?:BdpMarbellaStoredChoices;lineId?:string;note?:string;extras?:Extra[]}
const lineKey=(line:Line)=>line.lineId??line.plateKey??`${line.plu}-${line.portion??'entero'}`
const modifiedLine=(line:Line)=>!!line.note?.trim()||!!line.extras?.length
function toggleComment(note:string,option:string,max:number){const lines=note.split('\n').map(s=>s.trim()).filter(Boolean);const next=(lines.includes(option)?lines.filter(s=>s!==option):[...lines,option]).join('\n');return next.length<=max?next:note}
const plateLabels:Record<BdpMarbellaSlot,string>={entrante:'Entrantes',principal:'Principales',guarnicion:'Guarniciones'}
type Job={id:string;status:'queued'|'executing'|'confirmed'|'rejected'|'uncertain'|'expired';table_number:number;result?:{detail?:string}}
type Status={operationAllowed:boolean;operationMessage:string|null;ready:boolean;nativeReady?:boolean;packReady?:boolean;inspectReady?:boolean;manageReady?:boolean;cancelProductReady?:boolean;cancelLinePilotReady?:boolean;tableOpsReady?:boolean;detail:string;active:{status:string;table_number:number;request_key:string}|null;job:Job|null}
type Stored={requestKey:string;items:Line[];generalNote?:string}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})
const labels:Record<Job['status'],string>={queued:'En cola',executing:'Ejecutando en TPV1',confirmed:'Confirmada en BDP',rejected:'No enviada',uncertain:'Resultado incierto: comprobar BDP',expired:'Caducada sin ejecutar'}

export function BdpOrderView({tableNumber,storageScope,onBack,catalog,catalogLoading,catalogError,onRetryCatalog}:{tableNumber:number;storageScope:string|null;onBack:()=>void;catalog:MobileCatalog|null;catalogLoading:boolean;catalogError:string;onRetryCatalog:()=>void}){
  const storageKey='marbella-bdp-order-'+(storageScope?storageScope+'-':'')+tableNumber
  const products=catalog?.products??[]
  const categories=catalog?.categories??[]
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState<string|null>(null)
  const [child,setChild]=useState<string|null>(null)
  const [items,setItems]=useState<Line[]>([])
  const [generalNote,setGeneralNote]=useState('')
  const [editGeneral,setEditGeneral]=useState(false)
  const [noteDraft,setNoteDraft]=useState('')
  const [editLine,setEditLine]=useState<{key:string;note:string;extras:Extra[];applyAll:boolean}|null>(null)
  const [extraPicker,setExtraPicker]=useState<Product|null>(null)
  const [portionPicker,setPortionPicker]=useState<{plu:number;delta:1|-1}|null>(null)
  const returnedRequest=useRef<string|null>(null)
  const [orderExpanded,setOrderExpanded]=useState(false)
  const orderPreviewCount=3
  const [account,setAccount]=useState<BdpAccountInspection|null>(null)
  const [accountBusy,setAccountBusy]=useState(false)
  const registered=account?.lines??[]
  const lineCount=items.length+registered.length
  const canExpandOrder=tableNumber>0
  const expandedOrder=canExpandOrder&&orderExpanded
  const orderGesture=useRef<{x:number;y:number;listScrollTop:number}|null>(null)
  const suppressOrderClickUntil=useRef(0)
  const [platePicker,setPlatePicker]=useState(false)
  const [plateChoices,setPlateChoices]=useState<BdpMarbellaChoices>(emptyBdpMarbellaChoices)
  const [requestKey,setRequestKey]=useState<string|null>(null)
  const [status,setStatus]=useState<Status|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const submitting=useRef(false)
  const productViewport=useRef<HTMLDivElement>(null)
  const orderPanel=useRef<HTMLElement>(null)
  // Reserve scroll clearance, not layout space. Keep product sizing stable on expansion.
  const [orderSpace,setOrderSpace]=useState({current:112,collapsed:112})
  useLayoutEffect(()=>{
    const panel=orderPanel.current
    if(!panel)return
    const measure=()=>{
      const clearance=panel.offsetHeight+12
      setOrderSpace(old=>{
        const collapsed=expandedOrder?old.collapsed:clearance
        return old.current===clearance&&old.collapsed===collapsed?old:{current:clearance,collapsed}
      })
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(panel)
    return()=>observer.disconnect()
  },[expandedOrder])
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

  useEffect(()=>{setOrderExpanded(false)},[storageKey])
  useEffect(()=>{if(!canExpandOrder)setOrderExpanded(false)},[canExpandOrder])

  useEffect(()=>{
    try{
      const raw=localStorage.getItem(storageKey)
      if(raw){
        const value=JSON.parse(raw) as Stored
        if(value.requestKey&&Array.isArray(value.items)){setItems(value.items);setRequestKey(value.requestKey);setGeneralNote(value.generalNote??'')}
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
        const url=requestKey?'/api/staff/bdp?requestKey='+encodeURIComponent(requestKey):'/api/staff/bdp?status=1'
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
  },[requestKey])

  const units=items.reduce((sum,x)=>sum+x.quantity*(1+(x.extras??[]).reduce((n,e)=>n+e.quantity,0)),0)
  const byId=new Map(products.map(p=>[p.id,p]))
  const quantityOf=(plu:number,portion:Portion)=>items.filter(x=>x.plu===plu&&(x.portion??'entero')===portion).reduce((sum,x)=>sum+x.quantity,0)
  const plateConfig=catalog?.platoMarbella
  const hasPlate=items.some(x=>x.plu===BDP_MARBELLA_PLU||x.choices)
  const plateComplete=!!plateConfig&&isBdpMarbellaComplete(plateChoices,plateConfig)
  const extraUnitPrice=(line:Line)=>(line.extras??[]).reduce((sum,x)=>sum+(Number(byId.get(x.plu)?.precio_base)||0)*x.quantity,0)
  const total=items.reduce((sum,x)=>sum+((Number(x.portion==='medio'?byId.get(x.plu)?.medio_price:byId.get(x.plu)?.precio_base)||0)+extraUnitPrice(x))*x.quantity,0)
  let nativeIssue=''
  let needsNative=false
  try{needsNative=requiresNativeDraft(parseNativeDraft(items,generalNote))}catch(e){nativeIssue=e instanceof Error?e.message:'Comanda inválida'}
  const extrasRootIds=new Set(categories.filter(c=>c.parentId===null&&c.name.trim().toLocaleLowerCase('es')==='extras').map(c=>c.id))
  const extraIds=new Set(categories.filter(c=>extrasRootIds.has(c.id)||(c.parentId!==null&&extrasRootIds.has(c.parentId))).flatMap(c=>c.products))
  const extraProducts=products.filter(p=>extraIds.has(p.id)&&Number(p.precio_base)>0)
  const roots=categories.filter(c=>c.parentId===null&&!c.hidden)
  const drinkRoots=new Set(categories.filter(c=>c.parentId===null&&isCartaDrinksSection(c.name)).map(c=>c.id))
  const drinkIds=new Set(categories.filter(c=>drinkRoots.has(c.id)||(c.parentId!==null&&drinkRoots.has(c.parentId))).flatMap(c=>c.products))
  const unassigned=unassignedIds(categories,products)
  const tabs=unassigned.length?[...roots,{id:UNASSIGNED,parentId:null,sourceId:null,name:'Sin clasificar',hidden:false,products:unassigned,coverPhotoUrl:null,coverPhotoScale:null}]:roots
  const active= tabs.find(c=>c.id===category)?.id??tabs[0]?.id??null
  // Platos se muestra como una única sección; el Plato Marbella conserva su configurador.
  const isPlatos=roots.find(c=>c.id===active)?.name.trim().toLocaleLowerCase('es')==='platos'
  const children=isPlatos?[]:categories.filter(c=>c.parentId===active&&!c.hidden)
  const activeChild=resolveMobileChild(children,child)
  const categoryIcon=(tab:{name:string;coverPhotoUrl?:string|null})=>(
    <span className={styles.categoryIcon} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- URL de catálogo, sin transformación de carta */}
      {tab.coverPhotoUrl?<img className={styles.categoryThumbnail} src={tab.coverPhotoUrl} alt="" loading="eager" decoding="async"/>:<LayoutGrid size={20} strokeWidth={1.6}/>}
    </span>
  )
  const term=search.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const normalize=(s:string)=>s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const ids=term?[...searchableIds(products)]:active?visibleIds(categories,products,active,activeChild):[]
  const filtered=ids.flatMap(id=>{
    const p=byId.get(id)
    if(!p||plateConfig?.componentIds.includes(id))return []
    const name=id===BDP_MARBELLA_PLU?'Plato Marbella':p.display_name??p.nombre
    return !term||normalize(name).includes(term)||normalize(p.nombre).includes(term)||String(p.id)===term?[p]:[]
  })
  useEffect(()=>{productViewport.current?.scrollTo({top:0,behavior:'auto'})},[active,activeChild,term])
  const grid=calculateBdpGrid(filtered.length,viewport.width||360,Math.max(1,(viewport.height||540)-orderSpace.collapsed),false)
  const gridStyle:CSSProperties={
    gridTemplateColumns:'repeat('+grid.columns+',minmax(0,1fr))',
    gridAutoRows:grid.rowHeight+'px',gap:grid.gap+'px',
    '--bdp-photo-height':grid.photoHeight+'px',
    '--bdp-controls-height':grid.controlsHeight+'px',
    '--bdp-control-row-height':(grid.controlsHeight>20?(grid.controlsHeight-2)/2:grid.controlsHeight)+'px',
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
  const canSend=operationAllowed&&!accountBusy&&!!catalog&&!catalogLoading&&!catalogError&&!!status?.ready&&!status.active&&units>0&&units<=20&&!busy&&!current&&(!hasPlate||!!status?.packReady)&&!nativeIssue&&(!needsNative||!!status?.nativeReady)
  useEffect(()=>{
    if(!requestKey||status?.job?.status!=='confirmed'||status.job.table_number!==tableNumber||returnedRequest.current===requestKey)return
    returnedRequest.current=requestKey
    try{localStorage.removeItem(storageKey)}catch{}
    toast.success('Comanda confirmada en BDP')
    onBack()
  },[requestKey,status?.job?.status,status?.job?.table_number,storageKey,tableNumber,onBack])
  const change=(plu:number,delta:number,portion:Portion='entero')=>{
    if(!operationAllowed||requestKey||busy||plu===BDP_MARBELLA_PLU||!(Number(byId.get(plu)?.precio_base)>0))return
    if(portion==='medio'&&!(Number(byId.get(plu)?.medio_price)>0))return
    if(delta>0&&units>=20){toast.error('Máximo 20 unidades en el piloto');return}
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
  const removeDraftLine=(key:string)=>{if(!operationAllowed||requestKey||busy)return;setItems(old=>old.filter(x=>lineKey(x)!==key));setEditLine(null)}
  const clearDraft=()=>{if(!operationAllowed||requestKey||busy||!items.length)return;if(!window.confirm('¿Borrar todos los productos pendientes de enviar? No se modificará la mesa en BDP.'))return;setItems([]);setGeneralNote('');setError('');setOrderExpanded(false)}
  const openLineEditor=(line:Line)=>{
    if(!operationAllowed||requestKey||busy)return
    setEditLine({key:lineKey(line),note:line.note??'',extras:(line.extras??[]).map(x=>({...x})),applyAll:line.quantity===1})
  }
  const saveLineEditor=()=>{
    if(!operationAllowed||!editLine||requestKey||busy)return
    const target=items.find(line=>lineKey(line)===editLine.key)
    if(!target)return
    const count=editLine.applyAll?target.quantity:1
    const additional=editLine.extras.reduce((n,x)=>n+x.quantity,0)
    const previous=(target.extras??[]).reduce((n,x)=>n+x.quantity,0)
    if(units+(additional-previous)*count>20){toast.error('Máximo 20 unidades en el piloto');return}
    const note=editLine.note.split(/\r?\n/).map(normalizeHandyText).filter(Boolean).join('\n')
    try{splitHandyNotes(note)}catch(e){toast.error(e instanceof Error?e.message:'Comentario incompatible');return}
    if(note!==editLine.note.trim())toast.message('Comentario adaptado a los caracteres compatibles con BDP')
    const extras=editLine.extras.filter(x=>x.quantity>0)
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
    const existing=extras.find(x=>x.plu===product.id)
    if(existing)existing.quantity++;else extras.push({plu:product.id,quantity:1})
    setItems(old=>old.flatMap(x=>{
      if(lineKey(x)!==lineKey(line))return [x]
      if(x.quantity===1)return [{...x,extras}]
      return [{...x,quantity:x.quantity-1},{...x,quantity:1,lineId:crypto.randomUUID(),extras}]
    }))
    setExtraPicker(null)
  }
  const selectPortion=(product:Product,delta:1|-1)=>{
    if(!operationAllowed||requestKey||busy)return
    if(product.id===BDP_MARBELLA_PLU){
      if(delta<0){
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
      const res=await fetch('/api/staff/bdp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:key,tableNumber,items,generalNote})})
      const data=await res.json()
      if(!res.ok){
        // 400 is a definitive validation rejection before the server inserts a job.
        if((res.status===400||data.code==='BDP_CLOCK_REQUIRED')&&!requestKey){try{localStorage.removeItem(storageKey)}catch{};setRequestKey(null)}
        throw Error(data.error??'No se pudo registrar la comanda')
      }
      setStatus(old=>old?{...old,job:data.job}:null)
    }catch(e){setError(e instanceof Error?e.message:'Comprueba el estado de la petición antes de repetirla.')}
    finally{setBusy(false);submitting.current=false}
  }
  const reset=()=>{
    if(!finished)return
    localStorage.removeItem(storageKey)
    setRequestKey(null);if(current?.status==='confirmed'){setItems([]);setGeneralNote('');setOrderExpanded(false)};setError('')
    setStatus(old=>old?{...old,job:null}:null)
  }
  const goBack=()=>{
    onBack()
  }
  const handyLabel=status?.ready?'TPV1 conectado':'TPV1 no disponible'
  const locked=!operationAllowed||!!requestKey||busy
  const onOrderTouchStart=(event:TouchEvent<HTMLElement>)=>{
    orderGesture.current=null
    suppressOrderClickUntil.current=0
    if(!canExpandOrder||event.touches.length!==1)return
    const target=event.target instanceof Element?event.target:null
    if(!target||!event.currentTarget.contains(target)||target.closest('button:not([aria-expanded])'))return
    const list=target?.closest('ul')
    const point=event.touches[0]
    orderGesture.current={x:point.clientX,y:point.clientY,listScrollTop:list?.scrollTop??0}
  }
  const onOrderTouchEnd=(event:TouchEvent<HTMLElement>)=>{
    const start=orderGesture.current
    orderGesture.current=null
    if(!start||event.changedTouches.length!==1||event.touches.length!==0)return
    const point=event.changedTouches[0]
    const dx=point.clientX-start.x,dy=point.clientY-start.y
    if(Math.abs(dy)<28||Math.abs(dy)<=Math.abs(dx)*1.2)return
    // Prevent the synthetic click from reversing the swipe or opening an action.
    suppressOrderClickUntil.current=Date.now()+450
    if(!expandedOrder&&dy<0)setOrderExpanded(true)
    if(expandedOrder&&dy>0&&start.listScrollTop<=1)setOrderExpanded(false)
  }
  const onOrderClickCapture=(event:MouseEvent<HTMLElement>)=>{
    if(event.target instanceof Node&&event.currentTarget.contains(event.target)&&Date.now()<suppressOrderClickUntil.current){event.preventDefault();event.stopPropagation()}
  }
  const onOrderClick=(event:MouseEvent<HTMLElement>)=>{
    if(!canExpandOrder||expandedOrder)return
    const target=event.target instanceof Element?event.target:null
    if(target&&event.currentTarget.contains(target)&&!target.closest('button'))setOrderExpanded(true)
  }
  const nativeWarning=hasPlate&&!status?.packReady?'TPV1 no admite este pack por vía directa':nativeIssue||((needsNative&&!status?.nativeReady)?'TPV1 no admite esta combinación por vía directa':'')
  const orderHeadingContent=<span className={styles.orderHeadingTitle}>Comanda{nativeWarning&&<span role="status" title={nativeWarning} className={styles.orderHalfWarning}>{nativeWarning}</span>}</span>
  return(
    <div className="carta-shared-scene flex h-full min-h-0 flex-1 flex-col overflow-hidden text-white" style={{background:'transparent'}}>
      <div className={`${styles.orderHost} flex h-full min-h-0 w-full flex-col gap-1.5`} inert={portionPicker!==null}>
        <header className="relative z-40 grid w-full shrink-0 grid-cols-[minmax(68px,1fr)_minmax(0,2fr)_minmax(68px,1fr)] items-center gap-1">
          <div className="flex min-w-0 items-center justify-start">
            <button type="button" onClick={goBack} className="flex h-11 w-8 shrink-0 items-center justify-center text-white" aria-label="Volver"><ArrowLeft size={22}/></button>
            <h1 className="min-w-0 whitespace-nowrap text-xs font-semibold text-white">M {tableNumber}</h1>
          </div>
          <div className="flex min-w-0 items-center justify-center">
            <div className="flex h-[var(--espacio-8)] w-full min-w-0 items-center gap-2 rounded-full border border-white/15 bg-[var(--buscador-global-fondo)] px-3 text-white/60 focus-within:ring-1 focus-within:ring-white/50">
              <Search aria-hidden size={14} className="shrink-0"/>
              <input type="search" autoComplete="off" aria-label="Buscar producto" placeholder="Buscar producto..." value={search}
                onChange={e=>{setSearch(e.target.value)}}
                className="h-full w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-white/60"/>
            </div>
          </div>
          <div role="status" aria-label={handyLabel} title={handyLabel} className="flex min-w-0 items-center justify-end gap-1.5 text-right text-[10px] font-semibold leading-tight text-white/75">
            <span>TPV1</span>
            <span aria-hidden="true" className={'flex size-4 shrink-0 items-center justify-center rounded-full text-white '+(status?.ready?'bg-[var(--color-positivo)]':'bg-[var(--color-negativo)]')}>
              {status?.ready?<Check size={11} strokeWidth={3}/>:<span className={styles.handyWarning}>!</span>}
            </span>
          </div>
        </header>
        {status?.operationAllowed===false&&<p role="status" className="shrink-0 text-center text-xs text-white/75">Modo consulta · {status.operationMessage}</p>}
        {(error||current?.result?.detail||(!current&&status?.active))&&(
          <div className="shrink-0 text-center text-xs text-white/75" role="status">
            {!current&&status?.active&&<p>Otra comanda ocupa el ejecutor.</p>}
            {current?.result?.detail&&<p>{current.result.detail}</p>}
            {error&&<p className="text-rose-200" role="alert">{error}</p>}
          </div>
        )}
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
        <div ref={productViewport} aria-busy={catalogLoading} className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
          {!catalog&&catalogLoading?<div className="flex h-full items-center justify-center text-white" role="status" aria-label="Cargando productos"><LoadingSpinner size="lg"/></div>:!catalog?<div className="flex h-full flex-col items-center justify-center gap-2 text-center text-white/80" role="alert"><p className="text-sm">{catalogError||'No se pudo cargar el catálogo'}</p><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>:
          <div style={{paddingBottom:orderSpace.current}}>
              <div className={styles.grid} style={gridStyle} data-design-exception="product-grid:densidad adaptativa del comandero según productos y viewport">
                {filtered.map(p=>{
                  const quantity=quantityOf(p.id,'entero')+quantityOf(p.id,'medio')
                  const unavailable=!(Number(p.precio_base)>0)
                  return <div key={p.id} className={styles.saleCard}>
                    {quantity===0&&<button type="button" className={styles.productTap} disabled={locked||unavailable} aria-label={'Añadir '+displayName(p)} onClick={()=>selectPortion(p,1)} data-design-exception="native-business-button:la ficha completa permite añadir la primera unidad"/>}
                    <div className={styles.photo}>
                      <div className={styles.imageFrame}>
                        <div className={`${styles.imageInner} ${isCartaDrinksSection(p.category_parent_name)||drinkIds.has(p.id)?styles.drinkImage:''}`}>
                          {p.photo_url&&<CartaMenuProductPhoto src={p.photo_url} alt="" scale={p.carta_photo_scale} articuloId={p.id} squareLayout/>}
                        </div>
                      </div>
                      <div data-design-exception="tactil:controles secundarios compactos" className={`${styles.controls} ${quantity>0?styles.quantityControls:styles.addControls} ${locked?'opacity-60':''}`} role="group" aria-label={'Unidades de '+p.nombre}>
                        {quantity===0?<button type="button" data-action="add" disabled={locked||unavailable} onClick={()=>selectPortion(p,1)} aria-label={'Añadir '+p.nombre}>{unavailable?'NO DISP.':'+ Añadir'}</button>:<>
                          <button type="button" data-action="remove" disabled={locked||unavailable} onClick={()=>selectPortion(p,-1)} aria-label={'Quitar una unidad de '+p.nombre}>−</button>
                          <span className={styles.quantity} aria-label={quantity+' unidades seleccionadas'}>{quantity}</span>
                          <button type="button" data-action="increment" disabled={locked||unavailable} onClick={()=>selectPortion(p,1)} aria-label={'Añadir una unidad de '+p.nombre}>+</button>
                        </>}
                      </div>
                    </div>
                    <div className={styles.info}>
                      <p className={styles.name} title={displayName(p)}>{displayName(p)}</p>
                      
                    </div>
                  </div>
                })}
              </div>
              {!filtered.length&&!catalogLoading&&!catalogError&&<p className="py-6 text-center text-sm text-white/70">No hay productos.</p>}
              {catalogError&&<div className="flex items-center justify-center gap-2 py-2 text-xs text-rose-200" role="alert"><span>No se pudo actualizar el catálogo.</span><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>}
          </div>}
        </div>
        <footer ref={orderPanel} className={styles.orderPanel} data-expanded={expandedOrder} data-expandable={canExpandOrder} aria-label="Comanda actual" tabIndex={expandedOrder?-1:0} onKeyDown={event=>{if(!expandedOrder&&event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setOrderExpanded(true)}}} onTouchStart={onOrderTouchStart} onTouchEnd={onOrderTouchEnd} onTouchCancel={()=>{orderGesture.current=null}} onClickCapture={onOrderClickCapture} onClick={onOrderClick}>
          <div className={styles.orderHeaderRow} hidden={!expandedOrder}>
          {canExpandOrder?<button type="button" className={styles.orderHeading} aria-expanded={expandedOrder} aria-controls={`bdp-order-lines-${tableNumber}`} onClick={()=>setOrderExpanded(open=>!open)}>
            {orderHeadingContent}
            <span className={styles.orderExpandLabel}>{expandedOrder?'Plegar':lineCount>orderPreviewCount?`Ver ${lineCount-orderPreviewCount} más`:'Ver detalle'}<ChevronUp aria-hidden="true" size={16} className={styles.orderChevron}/></span>
          </button>:<div className={styles.orderHeading}>{orderHeadingContent}</div>}
          <BdpTableManager key={tableNumber} tableNumber={tableNumber} storageScope={storageScope} disabled={busy} inspectReady={!!(status?.inspectReady??status?.manageReady)} ready={operationAllowed&&!!status?.manageReady} cancelLinePilotReady={operationAllowed&&!!status?.cancelLinePilotReady && tableNumber===11} extendedReady={operationAllowed&&!!status?.tableOpsReady} cancelProductReady={operationAllowed&&!!status?.cancelProductReady} agentBusy={!!status?.active} products={byId} onInspection={setAccount} onBusyChange={setAccountBusy}/>
          {expandedOrder&&items.length>0&&<button type="button" disabled={locked} className={`${styles.orderNoteButton} ${styles.draftDelete}`} aria-label="Borrar comanda pendiente" onClick={clearDraft}><Trash2 size={15}/></button>}
          <button type="button" disabled={locked} className={styles.orderNoteButton} aria-label="Comentario general de la comanda" onClick={()=>{setNoteDraft(generalNote);setEditGeneral(true)}}><MessageSquarePlus size={15}/></button>
          </div>
          {!expandedOrder&&nativeWarning&&<span role="status" className={styles.orderCollapsedWarning}>{nativeWarning}</span>}
          <ul id={`bdp-order-lines-${tableNumber}`} className={styles.orderLines} aria-label="Productos de la comanda">
            {(expandedOrder?items:items.slice(0,orderPreviewCount)).map(line=>{
              const product=byId.get(line.plu)
              const price=product?Number(line.portion==='medio'?product.medio_price:product.precio_base)+extraUnitPrice(line):NaN
              const name=product?displayName(product):`PLU ${line.plu}`
              const portion=line.choices?' · '+BDP_MARBELLA_SLOTS.flatMap(slot=>{const selected=line.choices![slot];return (Array.isArray(selected)?selected:[selected]).map(id=>{const option=byId.get(id);return option?displayName(option):'PLU '+id})}).join(' / '):Number(product?.medio_price)>0||line.portion==='medio'?(' · '+bdpPortionLabel(line.plu,line.portion??'entero')):''
              return <li key={lineKey(line)} className={styles.orderLine} data-order-state="draft">
                <span className={styles.orderLineQuantity}>{line.quantity}×</span>
                <span className={styles.orderLineName} title={name+portion}>{expandedOrder&&!locked?<button type="button" className={styles.orderEditLine} onClick={()=>openLineEditor(line)}>{name}<span className={styles.orderPortion}>{portion}</span><Pencil size={11}/></button>:<>{name}<span className={styles.orderPortion}>{portion}</span></>}{expandedOrder&&line.note&&<span className={styles.orderModifier}> {line.note}</span>}{expandedOrder&&line.extras?.map(extra=><span key={extra.plu} className={styles.orderModifier}>+ {extra.quantity}× {byId.get(extra.plu)?displayName(byId.get(extra.plu)!):'PLU '+extra.plu}</span>)}</span>
                {line.quantity>1&&<span className={styles.orderUnitPrice} aria-label={Number.isFinite(price)&&price>0?'Precio unitario '+money(price):'Precio unitario no disponible'}>{Number.isFinite(price)&&price>0?money(price):'—'}</span>}
                <span className={styles.orderLinePrice} aria-label={Number.isFinite(price)&&price>0?'Total de línea '+money(price*line.quantity):'Total no disponible'}>{Number.isFinite(price)&&price>0?money(price*line.quantity):'—'}</span>
              </li>
            })}
            {(expandedOrder?registered:registered.slice(0,Math.max(0,orderPreviewCount-items.length))).map(line=>(
              <li key={'bdp-'+line.id} className={styles.orderLine}>
                <span className={styles.orderLineQuantity}>{line.quantity}×</span>
                <span className={styles.orderLineName} title={line.name}>{line.name}{expandedOrder&&line.details.map((detail,index)=><span key={index} className={styles.orderModifier}>{detail}</span>)}</span>
                {line.quantity>1&&<span className={styles.orderUnitPrice} aria-label={'Precio unitario '+money(line.total/line.quantity)}>{money(line.total/line.quantity)}</span>}
                <span className={styles.orderLinePrice} aria-label={'Total de línea '+money(line.total)}>{money(line.total)}</span>
              </li>
            ))}
            {lineCount===0&&<li className={styles.orderEmpty}>{accountBusy?'Consultando BDP…':account?'Sin productos':'—'}</li>}
            {expandedOrder&&generalNote&&<li className={styles.generalNote}>General: {generalNote}</li>}
          </ul>
          <div className={styles.orderSummary}>
            <div className={styles.orderTotal}>{lineCount>0&&<><span>{units+registered.reduce((sum,line)=>sum+line.quantity,0)} uds.</span><strong>{money(total+(account?.total??0))}</strong></>}</div>
            {finished?<Button type="button" variant="primary" instance="bdp-order-reset" onClick={reset}>{current?.status==='confirmed'?'Nueva comanda':'Editar comanda'}</Button>:<Button type="button" variant="primary" instance="bdp-order-send" disabled={!canSend} loading={busy} onClick={()=>void send()}>{current?labels[current.status]:requestKey?'Consultar y reenviar':'Enviar'}</Button>}
          </div>
        </footer>
      </div>
      <Modal open={editGeneral} onClose={()=>setEditGeneral(false)} title="Comentario general" variant="compact" instance="bdp-general-note" footer={<Button type="button" variant="primary" instance="bdp-save-general-note" disabled={locked} onClick={()=>{const note=normalizeHandyText(noteDraft.replace(/\r?\n/g,' / '));try{parseNativeDraft([],note)}catch(e){toast.error(e instanceof Error?e.message:'Comentario incompatible');return}if(note!==noteDraft.trim())toast.message('Comentario adaptado a Handy');setGeneralNote(note);setEditGeneral(false)}}>Guardar</Button>}>
        <div className={styles.commentChips}>{catalog?.generalCommentOptions?.map(note=><button type="button" key={note} aria-pressed={noteDraft.split('\n').includes(note)} onClick={()=>setNoteDraft(old=>toggleComment(old,note,500))}>{note}</button>)}</div>
        <textarea className={styles.modifierInput} rows={4} maxLength={120} placeholder="Observaciones para barra y cocina…" value={noteDraft} onChange={event=>setNoteDraft(event.target.value)}/>
        <p className={styles.plateNotice}>BDP imprime la observación como «GENERAL» junto a una línea nueva de cada destino cuando puede identificarla sin ambigüedad. Si no es posible, utiliza su aviso separado habitual. El texto se adapta a BDP.</p>
      </Modal>
      <Modal open={editLine!==null} onClose={()=>setEditLine(null)} title="Editar producto" variant="compact" instance="bdp-line-editor" footer={<Button type="button" variant="primary" instance="bdp-save-line" disabled={locked} onClick={saveLineEditor}>Guardar</Button>}>
        {editLine&&(()=>{const target=items.find(x=>lineKey(x)===editLine.key);if(!target)return null;return <div className={styles.modifierEditor}>
          <strong>{byId.get(target.plu)?displayName(byId.get(target.plu)!):'PLU '+target.plu}</strong>
          <button className={styles.removeDraftLine} type="button" disabled={locked} onClick={()=>removeDraftLine(lineKey(target))}><Trash2 size={15}/> Eliminar producto de la comanda pendiente</button>
          {target.quantity>1&&<label className={styles.modifierScope}><input type="checkbox" checked={editLine.applyAll} onChange={e=>setEditLine(old=>old?{...old,applyAll:e.target.checked}:old)}/> Aplicar a las {target.quantity} unidades (si no, solo a una)</label>}
          <label>Comentario</label><div className={styles.commentChips}>{byId.get(target.plu)?.commentOptions?.map(note=><button type="button" key={note} aria-pressed={editLine.note.split('\n').includes(note)} onClick={()=>setEditLine(old=>old?{...old,note:toggleComment(old.note,note,250)}:old)}>{note}</button>)}</div><textarea className={styles.modifierInput} rows={3} maxLength={250} value={editLine.note} placeholder="Observación de este producto…" onChange={e=>setEditLine(old=>old?{...old,note:e.target.value}:old)}/>
          <strong>Suplementos por unidad</strong>
          {extraProducts.filter(p=>p.id!==target.plu).map(p=>{const qty=editLine.extras.find(x=>x.plu===p.id)?.quantity??0;return <div key={p.id} className={styles.modifierExtra}><span>{displayName(p)} · {money(Number(p.precio_base))}</span><button type="button" disabled={qty===0} onClick={()=>setEditLine(old=>old?{...old,extras:old.extras.flatMap(x=>x.plu!==p.id?[x]:x.quantity>1?[{...x,quantity:x.quantity-1}]:[])}:old)}>−</button><span>{qty}</span><button type="button" disabled={qty>=20} onClick={()=>setEditLine(old=>old?{...old,extras:qty>0?old.extras.map(x=>x.plu===p.id?{...x,quantity:x.quantity+1}:x):[...old.extras,{plu:p.id,quantity:1}]}:old)}>+</button></div>})}
          <p className={styles.plateNotice}>Los comentarios de más de 40 caracteres se dividen en varias líneas. En el piloto, una unidad modificada por artículo y ración en cada envío.</p>
        </div>})()}
      </Modal>
      <Modal open={portionPicker!==null} onClose={()=>{ /* Solo una elección explícita o Cancelar cierra el selector. */ }} closeOnBackdrop={false} dismissScope="self" hideHeader hideCloseButton title={portionPicker&&byId.get(portionPicker.plu)?displayName(byId.get(portionPicker.plu)!):'Seleccionar formato'} variant="compact" instance="bdp-portion-picker">
        {portionPicker&&(()=>{const product=byId.get(portionPicker.plu);return <div className="flex flex-col items-center gap-3 py-2 text-center">
          {product&&<>
            {product.photo_url&&<div className="size-[76px] shrink-0 overflow-hidden rounded-xl bg-white"><CartaMenuProductPhoto src={product.photo_url} alt="" scale={product.carta_photo_scale} articuloId={product.id} squareLayout/></div>}
            <h2 className="m-0 break-words text-[15px] font-semibold leading-tight">{displayName(product)}</h2>
            <div className="grid w-full grid-cols-2 gap-2.5" role="group" aria-label={portionPicker.delta>0?'Añadir formato':'Quitar formato'}>
              {(['medio','entero'] as const).map(portion=><button key={portion} type="button" className="flex min-h-11 touch-manipulation items-center justify-center rounded-[6px] border-0 bg-[#22824d] px-3 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215c3d] disabled:opacity-60" data-design-exception="native-business-button:mismo estilo del botón Añadir del comandero" disabled={locked||!(Number(product.precio_base)>0)||!(Number(portion==='medio'?product.medio_price:product.precio_base)>0)||(portionPicker.delta<0?quantityOf(product.id,portion)===0:units>=20)} onClick={()=>{change(product.id,portionPicker.delta,portion);setPortionPicker(null)}}>{bdpPortionLabel(product.id,portion)}</button>)}
            </div>
          </>}
          <button type="button" className="min-h-10 touch-manipulation rounded-[6px] border border-zinc-300 bg-transparent px-6 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#215c3d]" data-design-exception="native-business-button:cancelación explícita de selección obligatoria" onClick={()=>setPortionPicker(null)}>Cancelar</button>
        </div>})()}
      </Modal>
      <Modal open={extraPicker!==null} onClose={()=>setExtraPicker(null)} title={extraPicker?displayName(extraPicker):'Suplemento'} variant="compact" instance="bdp-extra-target">
        {extraPicker&&<div className={styles.modifierEditor}>
          <Button type="button" variant="secondary" instance="bdp-extra-general" disabled={locked} onClick={()=>{change(extraPicker.id,1);setExtraPicker(null)}}>A la cuenta general</Button>
          {items.filter(line=>!extraIds.has(line.plu)).map(line=><Button key={lineKey(line)} type="button" variant="secondary" instance="bdp-extra-line" disabled={locked} onClick={()=>addExtraToLine(extraPicker,line)}>{line.quantity>1?'Una unidad de ':''}{byId.get(line.plu)?displayName(byId.get(line.plu)!):'PLU '+line.plu}{Number(byId.get(line.plu)?.medio_price)>0?' · '+bdpPortionLabel(line.plu,line.portion??'entero'):''}{line.note?' · '+line.note:''}{line.extras?.length?' · '+line.extras.map(e=>byId.get(e.plu)?displayName(byId.get(e.plu)!):'PLU '+e.plu).join(', '):''}</Button>)}
          <p className={styles.plateNotice}>El suplemento se registra como artículo asociado y su importe se suma a la línea.</p>
        </div>}
      </Modal>
      <Modal open={platePicker} onClose={()=>setPlatePicker(false)} title="Plato Marbella" variant="compact" instance="bdp-plato-marbella" footer={<Button type="button" variant="primary" instance="bdp-plato-confirm" disabled={!plateComplete||locked} onClick={confirmPlate}>Añadir</Button>}>
        {platePicker&&plateConfig&&<div className={styles.plateBuilder}>
          <div className={styles.plateProgress} aria-live="polite"><span>Dos platos y una guarnición</span><strong>{bdpMarbellaSelectionCount(plateChoices)}/3</strong></div>
          {BDP_MARBELLA_SLOTS.map(slot=><section key={slot} className={styles.plateSection} aria-label={plateLabels[slot]}>
            <p className={styles.plateSectionTitle}>{plateLabels[slot]} <span>{plateChoices[slot].length}/{slot==='entrante'?2:1}</span></p>
            <div className={styles.plateOptions}>
              {plateConfig.options[slot].map(id=>{
                const option=byId.get(id)
                if(!option)return null
                const selected=plateChoices[slot].includes(id)
                const unavailable=!selected&&toggleBdpMarbellaChoice(plateChoices,slot,id)===plateChoices
                return <button type="button" key={id} aria-pressed={selected} disabled={unavailable} className={styles.plateOption} onClick={()=>setPlateChoices(old=>toggleBdpMarbellaChoice(old,slot,id))}>
                  <span className={styles.plateOptionImage} aria-hidden="true">{option.photo_url&&<CartaMenuProductPhoto src={option.photo_url} alt="" squareLayout/>}{selected&&<span className={styles.plateSelected}><Check size={9}/></span>}</span>
                  <span>{displayName(option)}</span>
                </button>
              })}
            </div>
          </section>)}
        </div>}
      </Modal>
    </div>
  )
}
