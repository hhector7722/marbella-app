'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type TouchEvent, type MouseEvent } from 'react'
import { calculateBdpGrid } from '@/lib/staff/bdp-product-grid'
import styles from './BdpOrderView.module.css'
import { ArrowLeft, Check, ChevronUp, LayoutGrid, Search } from 'lucide-react'
import { CartaSubcategoryPickerButton } from '@/components/carta/CartaSubcategoryPickerButton'
import { UNASSIGNED, unassignedIds, visibleIds, searchableIds, resolveMobileChild, BDP_MARBELLA_PLU, BDP_MARBELLA_SLOTS, type BdpMarbellaChoices, type BdpMarbellaSlot, type MobileCatalog, type MobileCatalogProduct } from '@/lib/staff/bdp-mobile-catalog'
import { CartaMenuProductPhoto } from '@/components/carta/CartaMenuProductPhoto'
import { isCartaDrinksSection } from '@/lib/carta-product-photo'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Modal } from '@/components/ui/modal'
import { toast } from 'sonner'

type Product=MobileCatalogProduct
type Portion='entero'|'medio'
type Line={plu:number;quantity:number;portion?:Portion;plateKey?:string;choices?:BdpMarbellaChoices}
const plateLabels:Record<BdpMarbellaSlot,string>={entrante:'Entrante',principal:'Principal',guarnicion:'Guarnición'}
type Job={id:string;status:'queued'|'executing'|'confirmed'|'rejected'|'uncertain'|'expired';table_number:number;result?:{detail?:string}}
type Status={ready:boolean;detail:string;active:{status:string;table_number:number;request_key:string}|null;job:Job|null}
type Stored={requestKey:string;items:Line[]}
const money=(n:number)=>n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})
const labels:Record<Job['status'],string>={queued:'En cola',executing:'Ejecutando en Handy',confirmed:'Confirmada en BDP',rejected:'No enviada',uncertain:'Resultado incierto: comprobar BDP',expired:'Caducada sin ejecutar'}

export function BdpOrderView({tableNumber,onBack,catalog,catalogLoading,catalogError,onRetryCatalog}:{tableNumber:number;onBack:()=>void;catalog:MobileCatalog|null;catalogLoading:boolean;catalogError:string;onRetryCatalog:()=>void}){
  const storageKey='marbella-bdp-order-'+tableNumber
  const products=catalog?.products??[]
  const categories=catalog?.categories??[]
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState<string|null>(null)
  const [child,setChild]=useState<string|null>(null)
  const [items,setItems]=useState<Line[]>([])
  const [orderExpanded,setOrderExpanded]=useState(false)
  const orderPreviewCount=3
  const canExpandOrder=items.length>orderPreviewCount||items.some(line=>line.choices!==undefined)
  const expandedOrder=canExpandOrder&&orderExpanded
  const orderGesture=useRef<{x:number;y:number;listScrollTop:number}|null>(null)
  const suppressOrderClickUntil=useRef(0)
  const [platePicker,setPlatePicker]=useState(false)
  const [plateSlot,setPlateSlot]=useState<BdpMarbellaSlot>('entrante')
  const [plateChoices,setPlateChoices]=useState<Partial<BdpMarbellaChoices>>({})
  const [portionPicker,setPortionPicker]=useState<{product:Product;delta:1|-1}|null>(null)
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
        if(value.requestKey&&Array.isArray(value.items)){setItems(value.items);setRequestKey(value.requestKey)}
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

  const units=items.reduce((sum,x)=>sum+x.quantity,0)
  const byId=new Map(products.map(p=>[p.id,p]))
  const quantityOf=(plu:number,portion:Portion)=>items.filter(x=>x.plu===plu&&(x.portion??'entero')===portion).reduce((sum,x)=>sum+x.quantity,0)
  const plateConfig=catalog?.platoMarbella
  const hasPlate=items.some(x=>x.plu===BDP_MARBELLA_PLU||x.choices)
  const plateComplete=!!plateConfig&&BDP_MARBELLA_SLOTS.every(slot=>plateChoices[slot]!==undefined&&plateConfig.options[slot].includes(plateChoices[slot]!))
  const hasHalf=items.some(x=>x.portion==='medio')
  const total=items.reduce((sum,x)=>sum+(Number(x.portion==='medio'?byId.get(x.plu)?.medio_price:byId.get(x.plu)?.precio_base)||0)*x.quantity,0)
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
  const grid=calculateBdpGrid(filtered.length,viewport.width||360,Math.max(1,(viewport.height||540)-orderSpace.collapsed),filtered.some(p=>Number(p.medio_price)>0))
  const gridStyle:CSSProperties={
    gridTemplateColumns:'repeat('+grid.columns+',minmax(0,1fr))',
    gridAutoRows:grid.rowHeight+'px',gap:grid.gap+'px',
    '--bdp-photo-height':grid.photoHeight+'px',
    '--bdp-controls-height':grid.controlsHeight+'px',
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
  const canSend=!!catalog&&!catalogLoading&&!catalogError&&!!status?.ready&&!status.active&&units>0&&units<=20&&!busy&&!current&&!hasHalf&&!hasPlate
  const change=(plu:number,delta:number,portion:Portion='entero')=>{
    if(requestKey||busy||plu===BDP_MARBELLA_PLU||!(Number(byId.get(plu)?.precio_base)>0))return
    if(portion==='medio'&&!(Number(byId.get(plu)?.medio_price)>0))return
    if(delta>0&&units>=20){toast.error('Máximo 20 unidades en el piloto');return}
    setItems(old=>{
      const matches=(x:Line)=>x.plu===plu&&(x.portion??'entero')===portion
      const amount=(old.find(matches)?.quantity??0)+delta
      return amount<=0?old.filter(x=>!matches(x)):old.some(matches)?old.map(x=>matches(x)?{...x,quantity:amount}:x):[...old,{plu,quantity:amount,portion}]
    })
  }
  const selectPortion=(product:Product,delta:1|-1)=>{
    if(requestKey||busy)return
    if(portionPicker?.product.id===product.id&&portionPicker.delta===delta){setPortionPicker(null);return}
    setPortionPicker(null)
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
        setPlateChoices({});setPlateSlot('entrante');setPlatePicker(true)
      }
      return
    }
    if(!(Number(product.medio_price)>0)){change(product.id,delta);return}
    if(delta<0){
      const entero=quantityOf(product.id,'entero'),medio=quantityOf(product.id,'medio')
      if(!entero||!medio){if(entero||medio)change(product.id,-1,entero?'entero':'medio');return}
    }
    setPortionPicker({product,delta})
  }
  const confirmPlate=()=>{
    if(!plateComplete||!plateConfig||requestKey||busy||units>=20)return
    const choices: BdpMarbellaChoices={entrante:plateChoices.entrante!,principal:plateChoices.principal!,guarnicion:plateChoices.guarnicion!}
    const plateKey=crypto.randomUUID()
    setItems(old=>old.reduce((sum,line)=>sum+line.quantity,0)>=20?old:[...old,{plu:plateConfig.launcherId,quantity:1,portion:'entero',plateKey,choices}])
    setPlatePicker(false)
  }
  const send=async()=>{
    if(!canSend||submitting.current)return
    if(!requestKey&&!window.confirm('¿Enviar esta comanda real a BDP?'))return
    submitting.current=true
    setPortionPicker(null);setBusy(true);setError('')
    try{
      const key=requestKey??crypto.randomUUID()
      localStorage.setItem(storageKey,JSON.stringify({requestKey:key,items}))
      setRequestKey(key)
      const res=await fetch('/api/staff/bdp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:key,tableNumber,items})})
      const data=await res.json()
      if(!res.ok)throw Error(data.error??'No se pudo registrar la comanda')
      setStatus(old=>old?{...old,job:data.job}:null)
    }catch(e){setError(e instanceof Error?e.message:'Comprueba el estado de la petición antes de repetirla.')}
    finally{setBusy(false);submitting.current=false}
  }
  const reset=()=>{
    if(!finished)return
    localStorage.removeItem(storageKey)
    setRequestKey(null);setItems([]);setError('');setOrderExpanded(false);setPortionPicker(null)
    setStatus(old=>old?{...old,job:null}:null)
  }
  const goBack=()=>{
    onBack()
  }
  const handyLabel=status?.ready?'Handy conectado':'Handy no disponible'
  const locked=!!requestKey||busy
  const onOrderTouchStart=(event:TouchEvent<HTMLElement>)=>{
    orderGesture.current=null
    suppressOrderClickUntil.current=0
    if(!canExpandOrder||event.touches.length!==1)return
    const target=event.target instanceof Element?event.target:null
    if(target?.closest('button:not([aria-expanded])'))return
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
    if(Date.now()<suppressOrderClickUntil.current){event.preventDefault();event.stopPropagation()}
  }
  const onOrderClick=(event:MouseEvent<HTMLElement>)=>{
    if(!canExpandOrder||expandedOrder)return
    const target=event.target instanceof Element?event.target:null
    if(!target?.closest('button'))setOrderExpanded(true)
  }
  const orderHeadingContent=<span className={styles.orderHeadingTitle}>Comanda{(hasHalf||hasPlate)&&<span role="status" title="El envío de estas opciones está pendiente de validar en Handy. No se enviará una comanda incompleta." className={styles.orderHalfWarning}>{hasPlate?'Plato Marbella: envío pendiente de validar':'Medias no enviables a Handy'}</span>}</span>
  return(
    <div className="carta-shared-scene flex h-full min-h-0 flex-1 flex-col overflow-hidden text-white" style={{background:'transparent'}}>
      <div className={`${styles.orderHost} flex h-full min-h-0 w-full flex-col gap-1.5`}>
        <header className="relative z-40 grid w-full shrink-0 grid-cols-[minmax(68px,1fr)_minmax(0,2fr)_minmax(68px,1fr)] items-center gap-1">
          <div className="flex min-w-0 items-center justify-start">
            <button type="button" onClick={goBack} className="flex h-11 w-8 shrink-0 items-center justify-center text-white" aria-label="Volver"><ArrowLeft size={22}/></button>
            <h1 className="min-w-0 whitespace-nowrap text-xs font-semibold text-white">M {tableNumber}</h1>
          </div>
          <div className="flex min-w-0 items-center justify-center">
            <div className="flex h-[var(--espacio-8)] w-full min-w-0 items-center gap-2 rounded-full border border-white/15 bg-[var(--buscador-global-fondo)] px-3 text-white/60 focus-within:ring-1 focus-within:ring-white/50">
              <Search aria-hidden size={14} className="shrink-0"/>
              <input type="search" autoComplete="off" aria-label="Buscar producto" placeholder="Buscar producto..." value={search}
                onChange={e=>{setPortionPicker(null);setSearch(e.target.value)}}
                className="h-full w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-white/60"/>
            </div>
          </div>
          <div role="status" aria-label={handyLabel} title={handyLabel} className="flex min-w-0 items-center justify-end gap-1.5 text-right text-[10px] font-semibold leading-tight text-white/75">
            <span>Handy</span>
            <span aria-hidden="true" className={'flex size-4 shrink-0 items-center justify-center rounded-full text-white '+(status?.ready?'bg-[var(--color-positivo)]':'bg-[var(--color-negativo)]')}>
              {status?.ready?<Check size={11} strokeWidth={3}/>:<span className={styles.handyWarning}>!</span>}
            </span>
          </div>
        </header>
        {(error||current?.result?.detail||(!current&&status?.active))&&(
          <div className="shrink-0 text-center text-xs text-white/75" role="status">
            {!current&&status?.active&&<p>Otra comanda ocupa el ejecutor.</p>}
            {current?.result?.detail&&<p>{current.result.detail}</p>}
            {error&&<p className="text-rose-200" role="alert">{error}</p>}
          </div>
        )}
        {catalog&&<nav aria-label="Categorías" className={`${styles.categoryNav} custom-scrollbar`}>
          {tabs.map(tab=><button key={tab.id} type="button" aria-pressed={active===tab.id&&!term} onClick={()=>{setPortionPicker(null);setCategory(tab.id);setChild(null);setSearch('')}} className={styles.categoryItem}>
            {categoryIcon(tab)}
            <span className={styles.categoryName}>{tab.name}</span>
          </button>)}
        </nav>}
        {children.length>0&&!term&&<nav aria-label="Subcategorías" className={`${styles.subcategoryNav} custom-scrollbar`}>
          <div className={styles.subcategoryTabs}>
            {children.map(tab=><CartaSubcategoryPickerButton key={tab.id} variant="label" label={tab.name.replace(/^Bocadillos\s*[-–—]\s*(Calientes|Fríos|Especiales)\s*$/i, '$1').replace(/^Bebidas\s*[-–—]\s*/i, '')} isActive={activeChild===tab.id} onClick={()=>{setPortionPicker(null);setChild(tab.id)}}/>)}
          </div>
        </nav>}
        <div ref={productViewport} aria-busy={catalogLoading} className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
          {!catalog&&catalogLoading?<div className="flex h-full items-center justify-center text-white" role="status" aria-label="Cargando productos"><LoadingSpinner size="lg"/></div>:!catalog?<div className="flex h-full flex-col items-center justify-center gap-2 text-center text-white/80" role="alert"><p className="text-sm">{catalogError||'No se pudo cargar el catálogo'}</p><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>:
          <div style={{paddingBottom:orderSpace.current}}>
              <div className={styles.grid} style={gridStyle} data-design-exception="product-grid:densidad adaptativa del comandero según productos y viewport">
                {filtered.map(p=>{
                  const quantity=quantityOf(p.id,'entero')+quantityOf(p.id,'medio')
                  const unavailable=!(Number(p.precio_base)>0)
                  const choosingPortion=portionPicker?.product.id===p.id&&!locked
                  const portionDelta=choosingPortion?(portionPicker?.delta??1):1
                  return <div key={p.id} className={styles.saleCard}>
                    {quantity===0&&<button type="button" className={styles.productTap} disabled={locked||unavailable} aria-label={'Añadir '+displayName(p)} onClick={()=>selectPortion(p,1)} data-design-exception="native-business-button:la ficha completa permite añadir la primera unidad"/>}
                    <div className={styles.photo}>
                      <div className={styles.imageFrame}>
                        <div className={`${styles.imageInner} ${isCartaDrinksSection(p.category_parent_name)||drinkIds.has(p.id)?styles.drinkImage:''}`}>
                          {p.photo_url&&<CartaMenuProductPhoto src={p.photo_url} alt="" scale={p.carta_photo_scale} articuloId={p.id} squareLayout/>}
                        </div>
                      </div>
                      <div data-design-exception="tactil:controles secundarios compactos de 18 a 20 px; la ficha completa permite añadir la primera unidad" className={`${styles.controls} ${choosingPortion?styles.portionControls:quantity>0?styles.quantityControls:styles.addControls} ${locked?'opacity-60':''}`} role="group" aria-label={choosingPortion?(portionDelta<0?'Quitar ':'Añadir ')+'ración de '+p.nombre:'Unidades de '+p.nombre}>
                        {choosingPortion?(['entero','medio'] as const).map(portion=>{
                          const selected=quantityOf(p.id,portion)
                          return <button key={portion} type="button" data-action={portionDelta<0?'portion-remove':'portion-add'} disabled={locked||unavailable||(portionDelta<0&&selected===0)} aria-label={(portionDelta<0?'Quitar ':'Añadir ')+portion+' de '+displayName(p)} onClick={()=>{change(p.id,portionDelta,portion);setPortionPicker(null)}}>{portion==='entero'?'Entero':'Medio'}</button>
                        }):quantity===0?<button type="button" data-action="add" disabled={locked||unavailable} onClick={()=>selectPortion(p,1)} aria-label={'Añadir '+p.nombre}>{unavailable?'NO DISP.':'+ Añadir'}</button>:<>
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
        <footer ref={orderPanel} className={styles.orderPanel} data-expanded={expandedOrder} data-expandable={canExpandOrder} aria-label="Comanda actual" onTouchStart={onOrderTouchStart} onTouchEnd={onOrderTouchEnd} onTouchCancel={()=>{orderGesture.current=null}} onClickCapture={onOrderClickCapture} onClick={onOrderClick}>
          {canExpandOrder?<button type="button" className={styles.orderHeading} aria-expanded={expandedOrder} aria-controls={`bdp-order-lines-${tableNumber}`} onClick={()=>setOrderExpanded(open=>!open)}>
            {orderHeadingContent}
            <span className={styles.orderExpandLabel}>{expandedOrder?'Plegar':items.length>orderPreviewCount?`Ver ${items.length-orderPreviewCount} más`:'Ver detalle'}<ChevronUp aria-hidden="true" size={16} className={styles.orderChevron}/></span>
          </button>:<div className={styles.orderHeading}>{orderHeadingContent}</div>}
          <ul id={`bdp-order-lines-${tableNumber}`} className={styles.orderLines} aria-label="Productos de la comanda">
            {(expandedOrder?items:items.slice(0,orderPreviewCount)).map(line=>{
              const product=byId.get(line.plu)
              const price=product?Number(line.portion==='medio'?product.medio_price:product.precio_base):NaN
              const name=product?displayName(product):`PLU ${line.plu}`
              const portion=line.choices?' · '+BDP_MARBELLA_SLOTS.map(slot=>{const option=byId.get(line.choices![slot]);return option?displayName(option):'PLU '+line.choices![slot]}).join(' / '):Number(product?.medio_price)>0||line.portion==='medio'?(line.portion==='medio'?' · Medio':' · Entero'):''
              return <li key={line.plateKey??`${line.plu}-${line.portion??'entero'}`} className={styles.orderLine}>
                <span className={styles.orderLineQuantity}>{line.quantity}×</span>
                <span className={styles.orderLineName} title={name+portion}>{name}<span className={styles.orderPortion}>{portion}</span></span>
                {line.quantity>1&&Number.isFinite(price)&&price>0&&money(price)!==money(price*line.quantity)&&<span className={styles.orderUnitPrice} aria-label={'Precio unitario '+money(price)}>{money(price)}</span>}
                <span className={styles.orderLinePrice} aria-label={Number.isFinite(price)&&price>0?'Total de línea '+money(price*line.quantity):'Total no disponible'}>{Number.isFinite(price)&&price>0?money(price*line.quantity):'—'}</span>
              </li>
            })}
            {items.length===0&&<li className={styles.orderEmpty}>Sin productos</li>}
          </ul>
          <div className={styles.orderSummary}>
            <div className={styles.orderTotal}><span>{units} uds.</span><strong>{money(total)}</strong></div>
            {finished?<Button type="button" variant="primary" instance="bdp-order-reset" onClick={reset}>Nueva comanda</Button>:<Button type="button" variant="primary" instance="bdp-order-send" disabled={!canSend} loading={busy} onClick={()=>void send()}>{current?labels[current.status]:requestKey?'Consultar y reenviar':'Enviar a BDP'}</Button>}
          </div>
        </footer>
      </div>
      <Modal open={platePicker} onClose={()=>setPlatePicker(false)} title="Plato Marbella" variant="compact" instance="bdp-plato-marbella" footer={<Button type="button" variant="primary" instance="bdp-plato-confirm" disabled={!plateComplete||locked} onClick={confirmPlate}>Añadir plato{byId.get(BDP_MARBELLA_PLU)?' · '+money(Number(byId.get(BDP_MARBELLA_PLU)!.precio_base)):''}</Button>}>
        {platePicker&&plateConfig&&<div className={styles.plateBuilder}>
          <div className={styles.plateSteps} role="group" aria-label="Componentes del plato">
            {BDP_MARBELLA_SLOTS.map(slot=>{
              const selected=plateChoices[slot]!==undefined?byId.get(plateChoices[slot]!):undefined
              return <button type="button" key={slot} aria-pressed={plateSlot===slot} onClick={()=>setPlateSlot(slot)} className={styles.plateStep}>
                <strong>{plateLabels[slot]}</strong>
                <span>{selected?displayName(selected):'Elegir'}</span>
              </button>
            })}
          </div>
          <p className={styles.plateSectionTitle}>Elige {plateSlot==='guarnicion'?'la guarnición':plateSlot==='principal'?'el principal':'el entrante'}</p>
          <div className={styles.plateOptions}>
            {plateConfig.options[plateSlot].map(id=>{
              const option=byId.get(id)
              if(!option)return null
              return <button type="button" key={id} aria-pressed={plateChoices[plateSlot]===id} className={styles.plateOption} onClick={()=>{
                const next={...plateChoices,[plateSlot]:id}
                setPlateChoices(next)
                const remaining=BDP_MARBELLA_SLOTS.find(slot=>next[slot]===undefined)
                if(remaining)setPlateSlot(remaining)
              }}>
                <span className={styles.plateOptionImage}>{option.photo_url&&<CartaMenuProductPhoto src={option.photo_url} alt="" scale={option.carta_photo_scale} articuloId={id} squareLayout/>}</span>
                <span>{displayName(option)}</span>
              </button>
            })}
          </div>
          <p className={styles.plateNotice}>El plato se puede preparar en la comanda. Su envío a Handy está pendiente de validación.</p>
        </div>}
      </Modal>
    </div>
  )
}
