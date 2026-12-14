'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { MobileCatalog } from '@/lib/staff/bdp-mobile-catalog'
import Link from 'next/link'
import { ArrowLeft, Check, Plus, Save, Search, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SalesPreviewModal, type SalesPreview } from '@/components/dashboards/SalesPreviewModal'
import { formatYmdInMadrid } from '@/lib/madrid-date-bounds'
import { toast } from 'sonner'
import {
  ZONE_LABELS, INDIVIDUAL_SLOT_COUNT, cloneFloorplan, initialFloorplanLayout, alignFloorplanToPhotos,
  fixedIndividualTable, validateFloorplanLayout, type FloorplanLayout,
  type FloorplanRecord, type FloorplanTable, type FloorplanZone,
} from '@/lib/staff/floorplan'
import { saveStaffFloorplanAction } from '@/app/staff/mesas/actions'
import { bdpTableStatus, type BdpTableOpenings, type BdpTableStatus } from '@/lib/staff/bdp-floorplan-status'
import { BdpOrderView } from '@/components/staff/BdpOrderView'
import { BdpHabitualesModal } from '@/components/staff/BdpHabitualesPreview'
import { bdpCustomerTable } from '@/lib/staff/bdp-customer-directory'
import styles from './BdpHabituales.module.css'

type Props = { record: FloorplanRecord; canEdit: boolean; canOperate: boolean; canOpenClientes?: boolean; storageScope: string | null }

// Diámetro máximo inscrito en cada tablero, medido en píxeles de la foto
// original desde el centro de la mesa. No incluye sillas ni área táctil.
const TABLETOP_DIAMETER: Record<string, number> = {
  'al-1': 180, 'al-2': 180, 'al-3': 184, 'al-4': 194,
  'al-5': 180, 'al-6': 180, 'al-7': 184, 'al-8': 194,
  'te-s-1': 88, 'te-s-2': 88, 'te-s-3': 88, 'te-s-4': 90, 'te-s-5': 90, 'te-s-6': 90,
  'te-m-1': 88, 'te-m-2': 86, 'te-m-3': 88, 'te-m-4': 88, 'te-m-5': 88,
  'te-d-1': 92, 'te-d-2': 94, 'te-d-3': 94, 'te-d-4': 94, 'te-d-5': 94, 'te-d-6': 94,
  'in-d-1': 104, 'in-d-2': 104, 'in-d-3': 106,
  'in-b-1': 118, 'in-b-2': 116, 'in-b-3': 118,
}
const PHOTO_WIDTH: Record<FloorplanZone, number> = {
  alargadas: 1536, terraza: 1536, interior: 1104, individuales: 1248,
}

const MARKER_BACKGROUNDS: Record<BdpTableStatus, string> = {
  closed: 'var(--color-informativo)',
  open: 'var(--color-positivo)',
  overdue: 'var(--color-critico)',
  unknown: 'var(--color-envolvente-alto)',
}
const TABLE_STATUS_LABELS: Record<BdpTableStatus, string> = {
  closed: 'Cerrada',
  open: 'Abierta',
  overdue: 'Abierta desde hace más de una hora',
  unknown: 'Estado de BDP no disponible',
}

function TableMarker({ table, status = 'unknown', compact = false }: { table: FloorplanTable; status?: BdpTableStatus; compact?: boolean }) {
  const tabletop = table.zone === 'individuales' ? 246 : TABLETOP_DIAMETER[table.id]
  // Las secciones superior e inferior derecha necesitan más espacio visual.
  const markerScale = table.zone === 'alargadas' || table.zone === 'individuales' ? 0.65 : 1
  const relativeDiameter = tabletop ? tabletop / PHOTO_WIDTH[table.zone] * 100 * markerScale : 0
  // Un píxel libre a cada lado del diámetro calculado, sin máximo fijo.
  const naturalDiameter = `max(0px, calc(${relativeDiameter}cqw - 2px))`
  const diameter = compact ? `min(${naturalDiameter}, ${table.height * 0.88 / INDIVIDUALES_PHOTO_ZOOM}cqh)` : naturalDiameter
  const digits = table.number === null ? 1 : String(table.number).length
  // El texto deja aire también dentro del contorno blanco de 1 px.
  const fontRatio = digits >= 4 ? 0.26 : digits === 3 ? 0.34 : 0.5
  const naturalFontSize = `max(0px, calc(${relativeDiameter * fontRatio}cqw - ${4 * fontRatio}px))`
  const fontSize = compact ? `min(${naturalFontSize}, ${table.height * 0.80 * fontRatio / INDIVIDUALES_PHOTO_ZOOM}cqh)` : naturalFontSize
  return (
    <span aria-hidden="true" className="pointer-events-none box-border flex shrink-0 items-center justify-center rounded-full tabular-nums leading-none" style={{
      width: diameter, height: diameter, border: '1px solid var(--color-texto-invertido)',
      backgroundColor: MARKER_BACKGROUNDS[status], color: 'var(--color-texto-invertido)', fontWeight: 600,
      fontSize,
    }}>{table.number ?? ''}</span>
  )
}

const ZONE_IMAGES: Record<FloorplanZone, string> = {
  alargadas: '/images/mesas/original-final-alargadas-v3.jpeg',
  terraza: '/images/mesas/original-final-terraza-v2.jpeg',
  interior: '/images/mesas/original-final-interior.jpeg',
  individuales: '/images/mesas/original-final-individuales-v2.jpeg',
}

// Keep the artwork and interactive coordinates in the same intrinsic frame.
// The top photo occupies three of four equal rows. Put its first and last
// tabletop centers at 1/6 and 5/6 of that frame, matching the fourth row.
const INDIVIDUALES_FIRST_CENTER = 0.24278846
const INDIVIDUALES_LAST_CENTER = 0.7588141
const INDIVIDUALES_PHOTO_ZOOM = (2 / 3) / (INDIVIDUALES_LAST_CENTER - INDIVIDUALES_FIRST_CENTER)
const INDIVIDUALES_PHOTO_TOP = 1 / 6 - INDIVIDUALES_FIRST_CENTER * INDIVIDUALES_PHOTO_ZOOM
const INDIVIDUALES_TABLE_AREA = 3 / 4

const ZONE_ASPECT: Record<FloorplanZone, string> = {
  alargadas: '1536 / 762',
  terraza: '1536 / 780',
  interior: '1104 / 1104',
  individuales: '1254 / 1254',
}

function ZonePhoto({
  zone, layout, editing, selectedId, onSelect, onEmptySlot, openings, now, onOpenClientes,
}: {
  zone: FloorplanZone
  layout: FloorplanLayout
  editing: boolean
  selectedId: string | null
  onSelect: (table: FloorplanTable) => void
  onEmptySlot?: (slot: number) => void
  onOpenClientes?: () => void
  openings: BdpTableOpenings | null
  now: number
}) {
  const tables = layout.tables.filter((t) => t.zone === zone)
  const clientesRow = !editing && zone === 'individuales' && !!onOpenClientes
  return (
    <section aria-label={ZONE_LABELS[zone]}
      className={'relative w-full min-h-0 min-w-0 overflow-hidden rounded-[14px] bg-[#85888a]' + (clientesRow ? ' grid grid-cols-3 grid-rows-4' : '')}
      style={{aspectRatio: ZONE_ASPECT[zone], containerType: 'inline-size'}}>
      {clientesRow&&<>
        {/* Paint the floor at card level. The boundary between grid rows is not a background boundary. */}
        <span aria-hidden="true" className={styles.floorplanFloor}>
          {[0,1,2,3].map(band=><span key={band} style={{backgroundImage:`url(${ZONE_IMAGES.individuales})`}}/>)}
        </span>
        <img src={ZONE_IMAGES.individuales} alt="" aria-hidden="true" draggable={false} className={styles.floorplanArtwork}
          style={{top:`${INDIVIDUALES_TABLE_AREA * INDIVIDUALES_PHOTO_TOP * 100}%`,height:`${INDIVIDUALES_TABLE_AREA * INDIVIDUALES_PHOTO_ZOOM * 100}%`}}/>
      </>}
      <div className={clientesRow ? 'relative col-span-3 row-span-3 min-h-0 w-full overflow-hidden' : 'relative h-full w-full overflow-hidden'}
        data-design-exception={clientesRow ? 'floorplan-photo-ratio:anadir-fila-clientes-sin-ampliar-tarjeta' : undefined}>
        {/* Keep artwork and touch targets in the same expanded frame. Crop only the surrounding floor. */}
        <div className={clientesRow ? 'absolute inset-x-0 [container-type:size]' : 'relative h-full w-full'}
          style={clientesRow ? {top: `${INDIVIDUALES_PHOTO_TOP * 100}%`, height: `${INDIVIDUALES_PHOTO_ZOOM * 100}%`} : undefined}>
        {!clientesRow&&<img src={ZONE_IMAGES[zone]} alt="" aria-hidden="true" draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"/>}
        {editing && zone === 'individuales' && Array.from({length: INDIVIDUAL_SLOT_COUNT}, (_, slot) => {
          const t = fixedIndividualTable(slot, null)
          if (tables.some(item => item.id === t.id)) return null
          return <button key={t.id} type="button" aria-label="Añadir número a esta posición" onClick={() => onEmptySlot?.(slot)} className="absolute z-10 rounded-lg focus-visible:outline-2 focus-visible:outline-white" style={{left:t.x+'%',top:t.y+'%',width:t.width+'%',height:t.height+'%'}}><span className="flex h-full w-full items-center justify-center"><TableMarker table={t}/></span></button>
        })}
        {tables.map((table) => {
          const status = bdpTableStatus(openings, table.number, now)
          return (
            <button
              key={table.id}
              type="button"
              aria-label={table.number === null ? 'Mesa pendiente de numerar' : 'Mesa ' + table.number}
              aria-description={editing ? undefined : TABLE_STATUS_LABELS[status]}
              title={table.number === null ? 'Asignar número' : 'Mesa ' + table.number + ' · ' + TABLE_STATUS_LABELS[status]}
              onClick={() => onSelect(table)}
              aria-pressed={editing && table.id === selectedId}
              className="absolute z-10 flex items-center justify-center rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-sky-700"
              style={{
                left: table.x + '%', top: table.y + '%',
                width: table.width + '%', height: table.height + '%',
              }}
            >
              {(editing || table.number !== null) && <TableMarker table={table} status={status} compact={clientesRow}/>}
            </button>
          )
        })}
        </div>
      </div>
      {clientesRow && <div className={`${styles.floorplanButtonRow} relative col-span-3 row-start-4 flex min-h-0 min-w-0 items-center px-[var(--espacio-2)]`}
        data-design-exception="tactil-compacto:el-boton-no-invade-la-fila-anterior-en-tarjetas-pequenas">
        <Button type="button" variant="primary" layout="fill" instance="bdp-floorplan-clientes" onClick={onOpenClientes}>Clientes</Button>
      </div>}
    </section>
  )
}

export function StaffFloorplanEditor({ record, canEdit, canOperate, canOpenClientes = false, storageScope }: Props) {
  const [clientesOpen, setClientesOpen] = useState(false)
  const [layout, setLayout] = useState<FloorplanLayout>(() =>
    alignFloorplanToPhotos(record.draft ?? record.published ?? initialFloorplanLayout()))
  const [published, setPublished] = useState<FloorplanLayout|null>(() => record.published ? alignFloorplanToPhotos(record.published) : null)
  const [revision, setRevision] = useState(record.revision)
  const [editing, setEditing] = useState(!record.published && canEdit)
  const [selectedId, setSelectedId] = useState<string|null>(null)
  const [numberInput, setNumberInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [orderTable, setOrderTable] = useState<number|null>(null)
  const [orderClientCode, setOrderClientCode] = useState<number|undefined>(undefined)
  const [orderCustomer, setOrderCustomer] = useState<{table:number;name:string;code:number}|null>(null)
  // Una mesa es una pantalla hija del plano, no un estado sin historial.
  useEffect(()=>{
    const sync=()=>{
      const params=new URL(window.location.href).searchParams
      const raw=params.get('mesa')
      const number=raw&&/^\d+$/.test(raw)?Number(raw):0
      const code=Number(params.get('cliente'))
      setOrderClientCode(canOpenClientes&&bdpCustomerTable(code)===number?code:undefined)
      setOrderTable(Number.isSafeInteger(number)&&number>=1&&number<=9999?number:null)
    }
    sync()
    window.addEventListener('popstate',sync)
    return()=>window.removeEventListener('popstate',sync)
  },[canOpenClientes])
  const openTable=useCallback((number:number,clientCode?:number)=>{
    const url=new URL(window.location.href)
    const old=url.href
    url.searchParams.set('mesa',String(number))
    if(clientCode)url.searchParams.set('cliente',String(clientCode))
    else url.searchParams.delete('cliente')
    if(url.href!==old)window.history.pushState({bdpTable:number},'',url)
    setOrderClientCode(clientCode)
    setOrderTable(number)
  },[])
  const closeTable=useCallback(()=>{
    const url=new URL(window.location.href)
    if(window.history.state?.bdpTable===orderTable){window.history.back();return}
    url.searchParams.delete('mesa')
    url.searchParams.delete('cliente')
    setOrderClientCode(undefined)
    window.history.replaceState(null,'',url)
    setOrderTable(null)
  },[orderTable])
  const [catalog,setCatalog]=useState<MobileCatalog|null>(null)
  const [catalogError,setCatalogError]=useState('')
  const [catalogLoading,setCatalogLoading]=useState(true)
  const [catalogScope,setCatalogScope]=useState(0)
  const cachedCatalog=useRef(new Map<number,{data:MobileCatalog;at:number}>())
  const catalogFlight=useRef<{scope:number;controller:AbortController}|null>(null)
  const loadCatalog=useCallback(async(force=false)=>{
    const scope=orderClientCode??0
    if(catalogFlight.current?.scope===scope&&!force)return
    catalogFlight.current?.controller.abort()
    catalogFlight.current=null
    setCatalogScope(scope)
    setCatalogError('')
    const cached=cachedCatalog.current.get(scope)
    if(cached&&!force&&Date.now()-cached.at<30000){
      setCatalog(cached.data);setCatalogLoading(false);return
    }
    const controller=new AbortController()
    catalogFlight.current={scope,controller}
    setCatalogLoading(true)
    setCatalog(null)
    try{
      const res=await fetch('/api/staff/bdp?catalog=1'+(scope?'&cliente='+scope:''),{cache:'no-store',signal:controller.signal})
      const data=await res.json()
      if(!res.ok||!Array.isArray(data.products)||!Array.isArray(data.categories)||(scope&&!data.habitualPriceRevision))throw Error(data.error??'No se pudo cargar el catálogo')
      if(controller.signal.aborted)return
      cachedCatalog.current.set(scope,{data,at:Date.now()})
      setCatalog(data as MobileCatalog)
    }catch(e){
      if(!controller.signal.aborted)setCatalogError(e instanceof Error?e.message:'No se pudo cargar el catálogo')
    }finally{
      if(!controller.signal.aborted){catalogFlight.current=null;setCatalogLoading(false)}
    }
  },[orderClientCode])
  // Start while the floorplan is visible; share one request and one snapshot
  // across table changes instead of mounting a separate fetch per table.
  useEffect(()=>{if(!editing)void loadCatalog()},[editing,orderTable,loadCatalog])
  const [room, setRoom] = useState<{ openings: BdpTableOpenings | null; now: number; operationAllowed:boolean }>({ openings: null, now: 0, operationAllowed:canOperate })
  useEffect(()=>{if(!room.operationAllowed)setSalesPreview(null)},[room.operationAllowed])
  useEffect(() => {
    if (editing || orderTable !== null) return
    const controller = new AbortController()
    let loading = false
    const refresh = async () => {
      if (loading || document.visibilityState === 'hidden') return
      loading = true
      try {
        const res = await fetch('/api/staff/bdp?tables=1', { cache: 'no-store', signal: controller.signal })
        if (!res.ok) throw Error('Estado de mesas no disponible')
        const data = await res.json()
        if (!controller.signal.aborted) setRoom(data)
      } catch {
        if (!controller.signal.aborted) setRoom({ openings: null, now: 0, operationAllowed:false })
      } finally {
        loading = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 12_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [editing, orderTable])
  const [tableSearch, setTableSearch] = useState('')
  const [tableSearchFocused, setTableSearchFocused] = useState(false)
  const tableSearchRef = useRef<HTMLFormElement>(null)

  useEffect(()=>{
    if(!tableSearchFocused)return
    const dismissOutside = (event:PointerEvent) => {
      if(event.target instanceof Node && !tableSearchRef.current?.contains(event.target))setTableSearchFocused(false)
    }
    document.addEventListener('pointerdown',dismissOutside)
    return ()=>document.removeEventListener('pointerdown',dismissOutside)
  },[tableSearchFocused])
  const [salesPreview, setSalesPreview] = useState<SalesPreview|null>(null)

  const firstSetup = !published
  const displayed = editing ? layout : (published ?? layout)
  const query = tableSearch.replace(/^0+(?=\d)/, '')
  const publishedNumbers = [...new Set((published?.tables ?? []).flatMap(t=>t.number === null ? [] : [t.number]))].sort((a,b)=>a-b)
  const matchingNumbers = query ? publishedNumbers.filter(n=>String(n).startsWith(query)) : []
  const exactNumber = Number(query)
  // BDP's actual configured Terrassa range is 1..999; it accepts numeric
  // tables without a graphical position. Do not suggest arbitrary prefixes.
  const outsideNumber = query && Number.isSafeInteger(exactNumber) && exactNumber>=1 && exactNumber<=999 && !publishedNumbers.includes(exactNumber) ? exactNumber : null
  const openSearchedTable = (number:number) => {
    if(!publishedNumbers.includes(number) && number!==outsideNumber)return
    setTableSearch('')
    setTableSearchFocused(false)
    openTable(number)
  }
  const submitTableSearch = () => {
    if(matchingNumbers.includes(exactNumber))openSearchedTable(exactNumber)
    else if(outsideNumber!==null)openSearchedTable(outsideNumber)
    else toast.error('No existe una mesa con ese número.')
  }

  const selected = layout.tables.find(t=>t.id === selectedId) ?? null
  const missing = layout.tables.filter(t=>t.number === null).length

  const choose = (table: FloorplanTable) => {
    if (!editing) {
      if (table.number !== null) openTable(table.number)
      return
    }
    setSelectedId(table.id)
    setNumberInput(table.number === null ? '' : String(table.number))
  }

  const setNumber = () => {
    if (!selected) return
    const value = numberInput.trim()
    if (!value) {
      clearNumber()
      return
    }
    const num = Number(value)
    if (!Number.isSafeInteger(num) || num < 1 || num > 9999) {toast.error('Introduce un número entre 1 y 9999.');return}
    if (layout.tables.some(t=>t.id!==selected.id&&t.number===num)) {
      toast.error('El número de mesa ya existe en el plano.')
      return
    }
    setLayout(prev=>({...prev,tables:prev.tables.map(t=>t.id===selected.id?{...t,number:num}:t)}))
    setSelectedId(null)
  }

  const addIndividual = (requestedSlot?: number) => {
    const used = new Set(layout.tables.filter(t=>t.zone==='individuales').map(t=>t.id))
    const slot = requestedSlot ?? Array.from({length:INDIVIDUAL_SLOT_COUNT},(_,i)=>i).find(i=>!used.has('individual-'+i))
    if (slot === undefined || slot < 0 || slot >= INDIVIDUAL_SLOT_COUNT || used.has('individual-'+slot)) {toast.error('No quedan posiciones individuales disponibles.');return}
    const newTable = fixedIndividualTable(slot,null)
    setLayout(prev=>({...prev,tables:[...prev.tables,newTable]}))
    setSelectedId(newTable.id)
    setNumberInput('')
    toast.info('Asigna un número a la nueva mesa antes de guardar.')
  }

  const clearNumber = () => {
    if (!selected) return
    // Las posiciones fotografiadas se conservan. Una plaza individual vuelve a estar disponible.
    setLayout(prev=>({...prev,tables:selected.zone==='individuales'
      ? prev.tables.filter(t=>t.id!==selected.id)
      : prev.tables.map(t=>t.id===selected.id?{...t,number:null}:t)}))
    setSelectedId(null)
    setNumberInput('')
  }

  const save = async (publishNow:boolean) => {
    if (!canEdit) return
    const invalid=validateFloorplanLayout(layout,publishNow||!!published)
    if(invalid.length){toast.error(invalid[0]);return}
    setBusy(true)
    try {
      const result=await saveStaffFloorplanAction(layout,revision,publishNow)
      if(!result.ok){toast.error(result.error);return}
      setRevision(result.revision)
      if(publishNow){
        setPublished(cloneFloorplan(layout))
        setEditing(false)
        setSelectedId(null)
            toast.success('Numeración publicada.')
      }else toast.success('Borrador guardado.')
    }catch{toast.error('Error al guardar el plano.')}
    finally{setBusy(false)}
  }

  // Rehidrata campos únicamente cuando se abre una mesa concreta.
  useEffect(()=>{
    if(!selected) setNumberInput('')
  },[selectedId,selected])

  return (
    <main className="fixed inset-0 z-[120] isolate flex h-[100dvh] w-full flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,#153c65_0%,#06264c_45%,#031a39_100%)] px-2.5 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+12px)]">
      {orderTable !== null && !editing ? <BdpOrderView key={orderTable} tableNumber={orderTable} customerName={orderCustomer?.table===orderTable?orderCustomer.name:undefined} habitualClientCode={orderClientCode} storageScope={storageScope} onBack={closeTable} catalog={catalogScope===(orderClientCode??0)?catalog:null} catalogLoading={catalogLoading||catalogScope!==(orderClientCode??0)} catalogError={catalogScope===(orderClientCode??0)?catalogError:''} onRetryCatalog={()=>void loadCatalog(true)}/> : <>
      <header className="relative z-40 grid w-full shrink-0 grid-cols-[80px_minmax(0,1fr)_80px] items-center gap-1">
      <div className="flex min-w-0 items-center justify-start">
        <Link href={canEdit ? "/master/dashboard" : "/staff/dashboard"} aria-label="Volver al inicio" className="flex h-12 w-10 shrink-0 items-center justify-center text-white">
          <ArrowLeft size={22}/>
        </Link>
        <img src="/icons/bdp.svg" alt="Bdp" className="size-8 shrink-0 rounded-lg object-contain"/>
      </div>

      {!editing ? (
        <>
          <form ref={tableSearchRef} onSubmit={event=>{event.preventDefault();submitTableSearch()}} className="relative flex min-w-0 items-center justify-center">
            <div className="flex h-[var(--espacio-8)] w-full min-w-0 items-center gap-2 rounded-full border border-white/15 bg-[var(--buscador-global-fondo)] px-3 text-white/60 focus-within:ring-1 focus-within:ring-white/50">
              <Search aria-hidden size={14} className="shrink-0"/>
              <input type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="go" autoComplete="off" maxLength={4}
                aria-label="Buscar mesa" placeholder="Buscar mesa..." value={tableSearch}
                onFocus={()=>setTableSearchFocused(true)}
                onChange={event=>{setTableSearch(event.target.value.replace(/[^0-9]/g,'').slice(0,4));setTableSearchFocused(true)}}
                className="h-full w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder:text-white/60"/>
              {tableSearch && <button type="submit" aria-label="Abrir mesa" className="flex h-12 w-8 shrink-0 items-center justify-center text-white"><Check size={16}/></button>}
            </div>
            {tableSearchFocused && query && (
              <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[min(36dvh,240px)] overflow-y-auto rounded-xl border border-white/20 bg-[var(--color-envolvente-bajo)] p-1 text-white shadow-lg">
                {matchingNumbers.map(number=>(
                  <button key={number} type="button" onClick={()=>openSearchedTable(number)} className="flex min-h-12 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-white/10">
                    Mesa {number}
                  </button>
                ))}
                {outsideNumber!==null && (
                  <button type="button" onClick={()=>openSearchedTable(outsideNumber)} className="flex min-h-12 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-white/10">
                    Mesa {outsideNumber}
                  </button>
                )}
                {matchingNumbers.length===0 && outsideNumber===null && <p className="px-3 py-3 text-xs text-white/70">No existe esa mesa.</p>}
              </div>
            )}
          </form>
          <div className="flex items-center justify-center">
            {<Button disabled={!room.operationAllowed} variant="primary" instance="bdp-ventas" onClick={()=>setSalesPreview({mode:'current',date:formatYmdInMadrid(new Date())})}>Ventas</Button>}
          </div>
        </>
      ) : canEdit && (
        <div className="col-span-2 flex min-w-0 justify-end gap-1.5">
          {editing ? (
            <>
              <button type="button" onClick={()=>addIndividual()} aria-label="Añadir mesa individual"
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-white shadow-md">
                <Plus size={19}/>
              </button>
              {firstSetup && (
                <button type="button" disabled={busy} onClick={()=>void save(false)}
                  className="h-9 rounded-lg bg-white/15 px-2 text-xs font-bold text-white shadow-md disabled:opacity-50">Borrador</button>
              )}
              {!firstSetup && (
                <button type="button" onClick={()=>{
                  setLayout(cloneFloorplan(published!));setEditing(false);setSelectedId(null)
                }} aria-label="Cancelar edición"
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-white shadow-md">
                  <X size={19}/>
                </button>
              )}
              <button type="button" disabled={busy} onClick={()=>void save(true)}
                className="flex h-9 items-center gap-1 rounded-lg bg-[#0755f5] px-3 text-xs font-bold text-white shadow-lg disabled:opacity-50">
                <Save size={15}/>{firstSetup?'Publicar':'Guardar'}
              </button>
            </>
          ) : null}
        </div>
      )}

      </header>

      {/* Preserve each photo's intrinsic aspect ratio. In service mode the
          remaining vertical space is shared equally before, between and after
          the three blocks. Reserve four responsive gaps before sizing photos. */}
      <div className={'flex min-h-0 flex-1 items-center justify-center' + (editing ? ' py-3' : '')}>
        <div className="flex h-full w-full items-center justify-center" style={{containerType: 'size'}}>
          <div className={editing ? 'flex shrink-0 flex-col gap-4' : 'flex h-full shrink-0 flex-col justify-evenly'} style={{width: editing
            ? 'min(100cqw, calc((100cqh - 32px) * 0.66))'
            : 'min(100cqw, max(0px, calc((100cqh - clamp(32px, 12cqh, 112px)) * 0.66)))'}}>
            <ZonePhoto zone="alargadas" layout={displayed} openings={room.openings} now={room.now} editing={editing} selectedId={selectedId} onSelect={choose}/>
            <ZonePhoto zone="terraza" layout={displayed} openings={room.openings} now={room.now} editing={editing} selectedId={selectedId} onSelect={choose}/>
            <div className="grid min-h-0 grid-cols-2 items-center gap-2">
              <ZonePhoto zone="interior" layout={displayed} openings={room.openings} now={room.now} editing={editing} selectedId={selectedId} onSelect={choose}/>
              <ZonePhoto zone="individuales" layout={displayed} openings={room.openings} now={room.now} editing={editing} selectedId={selectedId} onSelect={choose} onEmptySlot={addIndividual}
                onOpenClientes={canOpenClientes ? () => setClientesOpen(true) : undefined}/>
            </div>
          </div>
        </div>
      </div>

      {editing && selected && (
        <div className="absolute right-2 top-[calc(env(safe-area-inset-top)+56px)] z-50
          w-[min(325px,calc(100vw-16px))] rounded-xl border border-white/80 bg-white/95 p-3
          shadow-[0_8px_30px_rgba(0,0,0,.32)] backdrop-blur-sm">
          <div className="mb-2 flex items-center justify-between text-xs font-bold">
            {(selected.number === null ? 'Asignar número' : 'Editar mesa ' + selected.number) + ' · ' + ZONE_LABELS[selected.zone]}
            <button type="button" aria-label="Cerrar" onClick={()=>{setSelectedId(null)}}>
              <X size={17}/>
            </button>
          </div>
              <div className="flex items-center gap-2">
                <input type="number" min={1} max={9999} inputMode="numeric" autoFocus
                  aria-label="Número de mesa" value={numberInput}
                  onChange={e=>setNumberInput(e.target.value)}
                  onKeyDown={e=>{if(e.key==='Enter')setNumber()}}
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-lg font-bold"/>
                <button type="button" onClick={setNumber} aria-label="Confirmar número"
                  className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#0755f5] text-white">
                  <Check size={20}/>
                </button>
                {selected.number !== null && (
                  <button type="button" aria-label="Quitar número de mesa" title="Quitar número" onClick={clearNumber}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700">
                    <Trash2 size={18}/>
                  </button>
                )}
              </div>
              {firstSetup && <p className="mt-2 text-[11px] text-slate-500">
                Puedes guardar el borrador sin terminar, pero no publicar con mesas sin número.
              </p>}
        </div>
      )}

      {editing && <footer className="flex h-7 shrink-0 items-center justify-center">
        {missing>0 && (
          <span className="rounded-lg bg-slate-900/80 px-3 py-1.5 text-[11px] font-semibold text-white">
            {missing} mesas por numerar
          </span>
        )}
      </footer>}
      </>}
      {canOpenClientes && <BdpHabitualesModal open={clientesOpen} onClose={() => setClientesOpen(false)} onOpenOrder={entry => {
        const table=bdpCustomerTable(entry.code)
        if(table===null)return
        setOrderCustomer({table,name:entry.name,code:entry.code})
        setClientesOpen(false)
        openTable(table,entry.code)
      }}/>}
      <SalesPreviewModal preview={salesPreview} onClose={()=>setSalesPreview(null)} salesOnly bdpSales/>
    </main>
  )
}
