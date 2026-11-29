'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { calculateBdpGrid } from '@/lib/staff/bdp-product-grid'
import styles from './BdpOrderView.module.css'
import { ArrowLeft, Check, Search, X } from 'lucide-react'
import { CartaMenuCoverPhoto } from '@/components/carta/CartaMenuCoverPhoto'
import { UNASSIGNED, unassignedIds, visibleIds, searchableIds, type MobileCatalog, type MobileCatalogProduct } from '@/lib/staff/bdp-mobile-catalog'
import { CartaMenuProductPhoto } from '@/components/carta/CartaMenuProductPhoto'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Modal } from '@/components/ui/modal'
import { CartaDualRacionPrices } from '@/components/carta/CartaDualRacionPrices'
import { toast } from 'sonner'

type Product=MobileCatalogProduct
type Portion='entero'|'medio'
type Line={plu:number;quantity:number;portion?:Portion}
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
  const [portionPicker,setPortionPicker]=useState<{product:Product;delta:1|-1}|null>(null)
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
  const quantityOf=(plu:number,portion:Portion)=>items.find(x=>x.plu===plu&&(x.portion??'entero')===portion)?.quantity??0
  const hasHalf=items.some(x=>x.portion==='medio')
  const total=items.reduce((sum,x)=>sum+(Number(x.portion==='medio'?byId.get(x.plu)?.medio_price:byId.get(x.plu)?.precio_base)||0)*x.quantity,0)
  const roots=categories.filter(c=>c.parentId===null&&!c.hidden)
  const unassigned=unassignedIds(categories,products)
  const tabs=unassigned.length?[...roots,{id:UNASSIGNED,parentId:null,sourceId:null,name:'Sin clasificar',hidden:false,products:unassigned,coverPhotoUrl:null,coverPhotoScale:null}]:roots
  const active= tabs.find(c=>c.id===category)?.id??tabs[0]?.id??null
  const children=categories.filter(c=>c.parentId===active&&!c.hidden)
  const activeChild=children.some(c=>c.id===child)?child:null
  const term=search.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const normalize=(s:string)=>s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const ids=term?[...searchableIds(products)]:active?visibleIds(categories,products,active,activeChild):[]
  const filtered=ids.flatMap(id=>{
    const p=byId.get(id)
    return p&&(!term||normalize(p.display_name??p.nombre).includes(term)||normalize(p.nombre).includes(term)||String(p.id)===term)?[p]:[]
  })
  useEffect(()=>{productViewport.current?.scrollTo({top:0,behavior:'auto'})},[active,activeChild,term])
  const grid=calculateBdpGrid(filtered.length,viewport.width||360,viewport.height||540,filtered.some(p=>Number(p.medio_price)>0))
  const gridStyle:CSSProperties={
    gridTemplateColumns:'repeat('+grid.columns+',minmax(0,1fr))',
    gridAutoRows:grid.rowHeight+'px',gap:grid.gap+'px',
    '--bdp-photo-height':grid.photoHeight+'px',
    '--bdp-controls-height':grid.controlsHeight+'px',
    '--bdp-info-height':grid.infoHeight+'px',
    '--bdp-name-size':grid.nameSize+'px',
    '--bdp-price-size':grid.priceSize+'px',
    '--bdp-dual-price-size':grid.dualPriceSize+'px',
    '--bdp-name-lines':grid.nameLines,
  } as CSSProperties
  const displayName=(p:Product)=>p.display_name??p.nombre
  const current=status?.job
  const finished=current&&['confirmed','rejected','expired'].includes(current.status)
  const canSend=!!catalog&&!catalogLoading&&!catalogError&&!!status?.ready&&!status.active&&units>0&&units<=20&&!busy&&!current&&!hasHalf
  const change=(plu:number,delta:number,portion:Portion='entero')=>{
    if(requestKey||busy||!(Number(byId.get(plu)?.precio_base)>0))return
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
    if(!(Number(product.medio_price)>0)){change(product.id,delta);return}
    if(delta<0){
      const entero=quantityOf(product.id,'entero'),medio=quantityOf(product.id,'medio')
      if(!entero||!medio){if(entero||medio)change(product.id,-1,entero?'entero':'medio');return}
    }
    setPortionPicker({product,delta})
  }
  const send=async()=>{
    if(!canSend||submitting.current)return
    if(!requestKey&&!window.confirm('¿Enviar esta comanda real a BDP?'))return
    submitting.current=true
    setBusy(true);setError('')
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
    setRequestKey(null);setItems([]);setError('')
    setStatus(old=>old?{...old,job:null}:null)
  }
  const goBack=()=>{
    onBack()
  }
  const handyLabel=status?.ready?'Handy conectado':'Handy no disponible'
  const locked=!!requestKey||busy
  return(
    <div className="carta-shared-scene flex h-full min-h-0 flex-1 flex-col overflow-hidden text-white" style={{background:'transparent'}}>
      <div className="flex h-full min-h-0 w-full flex-col gap-2">
        <header className="relative z-40 grid w-full shrink-0 grid-cols-[minmax(104px,1fr)_minmax(0,1.6fr)_minmax(104px,1fr)] items-center gap-1">
          <div className="flex min-w-0 items-center justify-start">
            <button type="button" onClick={goBack} className="flex h-12 w-10 shrink-0 items-center justify-center text-white" aria-label="Volver"><ArrowLeft size={22}/></button>
            <h1 className="min-w-0 whitespace-nowrap text-xs font-semibold text-white">M {tableNumber}</h1>
          </div>
          <div className="flex min-w-0 items-center justify-center">
            <div className="flex h-[var(--espacio-8)] w-full min-w-0 items-center gap-2 rounded-full border border-white/15 bg-[var(--buscador-global-fondo)] px-3 text-white/60 focus-within:ring-1 focus-within:ring-white/50">
              <Search aria-hidden size={14} className="shrink-0"/>
              <input type="search" autoComplete="off" aria-label="Buscar producto" placeholder="Buscar producto..." value={search}
                onChange={e=>setSearch(e.target.value)}
                className="h-full w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-white/60"/>
            </div>
          </div>
          <div role="status" aria-label={handyLabel} title={handyLabel} className="flex min-w-0 items-center justify-end gap-1.5 text-right text-[10px] font-semibold leading-tight text-white/75">
            <span>Handy</span>
            <span aria-hidden="true" className={'flex size-4 shrink-0 items-center justify-center rounded-full text-white '+(status?.ready?'bg-[var(--color-positivo)]':'bg-[var(--color-negativo)]')}>
              {status?.ready?<Check size={11} strokeWidth={3}/>:<X size={11} strokeWidth={3}/>}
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
        {catalog&&<nav aria-label="Categorías" className="flex shrink-0 gap-2 overflow-x-auto overscroll-x-contain pb-1 custom-scrollbar">
          {tabs.map(tab=><button key={tab.id} type="button" aria-pressed={active===tab.id&&!term} onClick={()=>{setCategory(tab.id);setChild(null);setSearch('')}} className={'flex min-h-12 min-w-[76px] max-w-[120px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold '+(active===tab.id&&!term?'border-white bg-white/20 text-white':'border-white/15 bg-white/5 text-white/75')}>
            {tab.coverPhotoUrl&&<span className="relative size-8 shrink-0"><CartaMenuCoverPhoto src={tab.coverPhotoUrl} scale={tab.coverPhotoScale}/></span>}
            <span className="line-clamp-2 text-left">{tab.name}</span>
          </button>)}
        </nav>}
        {children.length>0&&!term&&<nav aria-label="Subcategorías" className="flex shrink-0 gap-2 overflow-x-auto overscroll-x-contain pb-1 custom-scrollbar">
          {[{id:null,name:'Todos'},...children].map(tab=><button type="button" key={tab.id??'all'} aria-pressed={activeChild===tab.id} onClick={()=>setChild(tab.id)} className={'min-h-12 shrink-0 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold '+(activeChild===tab.id?'border-white bg-white/20 text-white':'border-white/15 text-white/75')}>{tab.name}</button>)}
        </nav>}
        <div ref={productViewport} aria-busy={catalogLoading} className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
          {!catalog&&catalogLoading?<div className="flex h-full items-center justify-center text-white" role="status" aria-label="Cargando productos"><LoadingSpinner size="lg"/></div>:!catalog?<div className="flex h-full flex-col items-center justify-center gap-2 text-center text-white/80" role="alert"><p className="text-sm">{catalogError||'No se pudo cargar el catálogo'}</p><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>:
          <div className="carta-browse-modal">
              <div className={styles.grid} style={gridStyle} data-design-exception="product-grid:densidad adaptativa del comandero según productos y viewport">
                {filtered.map(p=>{
                  const quantity=quantityOf(p.id,'entero')+quantityOf(p.id,'medio')
                  const unavailable=!(Number(p.precio_base)>0)
                  return <div key={p.id} className={`carta-square-product-card flex min-w-0 flex-col ${styles.saleCard}`}>
                    <button type="button" className={styles.productTap} disabled={locked||unavailable} aria-label={'Añadir '+displayName(p)} onClick={()=>selectPortion(p,1)} data-design-exception="native-business-button:la ficha completa es el objetivo principal de selección"/>
                    <div data-carta-product-photo>
                      <div className="relative min-h-0 w-full flex-1 overflow-hidden">
                        <div className="flex h-full w-full items-center justify-center p-1">
                          {p.photo_url&&<CartaMenuProductPhoto src={p.photo_url} alt="" scale={p.carta_photo_scale} articuloId={p.id} squareLayout/>}
                        </div>
                        {quantity>0&&<span className="pointer-events-none absolute right-1 top-1 z-10 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[10px] font-semibold tabular-nums leading-none text-white" aria-label={quantity+' unidades seleccionadas'}>{quantity}</span>}
                      </div>
                      <div data-carta-order-controls data-design-exception="tactil:franja secundaria de 18 a 20 px para priorizar fotografía; la ficha completa permite añadir" className={locked?'opacity-60':undefined} aria-label={'Unidades de '+p.nombre}>
                        {quantity===0?<button type="button" data-action="add" disabled={locked||unavailable} onClick={()=>selectPortion(p,1)} aria-label={'Añadir '+p.nombre}>{unavailable?'NO DISP.':'AÑADIR'}</button>:<>
                          <button type="button" data-action="remove" disabled={locked||unavailable} onClick={()=>selectPortion(p,-1)} aria-label={'Quitar una unidad de '+p.nombre}>−</button>
                          <button type="button" data-action="increment" disabled={locked||unavailable} onClick={()=>selectPortion(p,1)} aria-label={'Añadir una unidad de '+p.nombre}>+</button>
                        </>}
                      </div>
                    </div>
                    <div data-carta-product-info>
                      <p data-carta-display-name className={displayName(p).length>18?'carta-catalog-long-name':undefined} title={displayName(p)}>{displayName(p)}</p>
                      {Number(p.medio_price)>0?<CartaDualRacionPrices racionEntero="Entero" racionMedio="Medio" precio={p.precio_base} precioMedio={p.medio_price} variant="staff" singleLine/>:<p data-carta-display-price>{money(Number(p.precio_base))}</p>}
                    </div>
                  </div>
                })}
              </div>
              {!filtered.length&&!catalogLoading&&!catalogError&&<p className="py-6 text-center text-sm text-white/70">No hay productos.</p>}
              {catalogError&&<div className="flex items-center justify-center gap-2 py-2 text-xs text-rose-200" role="alert"><span>No se pudo actualizar el catálogo.</span><Button type="button" variant="secondary" instance="bdp-catalog-retry" onClick={onRetryCatalog}>Reintentar</Button></div>}
          </div>}
        </div>
        {hasHalf&&<p role="status" className="shrink-0 text-center text-xs text-amber-200">Envío de medias raciones pendiente de validar en Handy. No se enviará como entero.</p>}
        {(units>0||requestKey)&&(
          <footer className="flex shrink-0 items-center justify-between gap-2 text-white">
            <div className="min-w-0 text-xs tabular-nums"><span>{units} uds. · </span><strong>{money(total)}</strong></div>
            {finished?<Button type="button" variant="primary" instance="bdp-order-reset" onClick={reset}>Nueva comanda</Button>:<Button type="button" variant="primary" instance="bdp-order-send" disabled={!canSend} loading={busy} onClick={()=>void send()}>{current?labels[current.status]:requestKey?'Consultar y reenviar':'Enviar a BDP'}</Button>}
          </footer>
        )}
      </div>
      <Modal open={portionPicker!==null} onClose={()=>setPortionPicker(null)} title={portionPicker?displayName(portionPicker.product):''} variant="compact" instance="bdp-portion-picker">
        {portionPicker&&<div className="grid grid-cols-2 gap-2">
          {(['entero','medio'] as const).map(portion=>{
            const p=portionPicker.product
            const quantity=quantityOf(p.id,portion)
            return <button key={portion} type="button" disabled={locked||(portionPicker.delta<0&&quantity===0)} onClick={()=>{change(p.id,portionPicker.delta,portion);setPortionPicker(null)}} className="flex min-h-[84px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2 py-3 text-sky-950 disabled:opacity-40">
              <span className="text-sm font-semibold">{portion==='entero'?'Entero':'Medio'}</span>
              <strong className="text-lg tabular-nums">{money(Number(portion==='entero'?p.precio_base:p.medio_price))}</strong>
              {quantity>0&&<span className="text-xs">{quantity} seleccionado{quantity===1?'':'s'}</span>}
            </button>
          })}
        </div>}
      </Modal>
    </div>
  )
}
