'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { Notice } from '@/components/ui/Notice'
import { bdpCustomerTable, canPrepareDirectoryCustomer, parseBdpCustomerDirectory, type BdpCustomerDirectoryEntry } from '@/lib/staff/bdp-customer-directory'
import { bdpClientProductBorder, type BdpClientTableObservations } from '@/lib/staff/bdp-client-panel-observations'
import { AVISADORES, clienteVisibleEnSelector, nombreClienteEnSelector, normalizarBusqueda } from '@/lib/staff/bdp-habituales-preview'
import styles from './BdpHabituales.module.css'

const PAGE_SIZE = 12
const PANEL_PAGERS = AVISADORES.slice(0, 20)
function directoryPage(count: number, columns: number, capacity: number, requestedPage: number, balance: boolean) {
  const pages = Math.max(1, Math.ceil(count / capacity))
  const index = Math.min(requestedPage, pages - 1)
  if (!balance || pages === 1) return { pages, index, start: index * capacity, end: (index + 1) * capacity }
  const totalRows = Math.ceil(count / columns)
  const rowsPerPage = Math.floor(totalRows / pages)
  const extra = totalRows % pages
  const start = (index * rowsPerPage + Math.min(index, extra)) * columns
  return { pages, index, start, end: start + (rowsPerPage + Number(index < extra)) * columns }
}
const panelNameOrder = new Intl.Collator('ca-ES', { sensitivity: 'base' })
const productQuantity = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })

function Avisador({ number, mini = false }: { number: number; mini?: boolean }) {
  return <span aria-hidden="true" className={`${styles.pagerArt}${mini ? ' ' + styles.mini : ''}`}>
    <img src="/images/bdp/avisador.webp" alt="" width={247} height={464} draggable={false} decoding="async" />
    <span className={styles.pagerNumber}>{number}</span>
  </span>
}

export function BdpHabitualesModal({ open, onClose, onOpenOrder }: { open: boolean; onClose: () => void; onOpenOrder: (entry: BdpCustomerDirectoryEntry) => void }) {
  const [started, setStarted] = useState(open)
  useEffect(() => { if (open) setStarted(true) }, [open])
  return <Modal open={open} onClose={onClose} title="Clientes" instance="bdp-clientes" scheme="dark" variant="work" panelHostClassName="h-full" className="h-full" hideHeaderDivider keepMounted={started} headerTrailing={<Link href="/staff/mesas/clientes" onClick={onClose} className="inline-flex h-full items-center px-2 text-sm text-white">Panel</Link>}>
    {started && <BdpClientesPanel active={open} onOpenOrder={onOpenOrder} />}
  </Modal>
}

export function BdpClientesPanel({ active = true, onOpenOrder, kioskTerminal }: { active?: boolean; onOpenOrder?: (entry: BdpCustomerDirectoryEntry) => void; kioskTerminal?: 1|2 }) {
  const [picked, setPicked] = useState<BdpCustomerDirectoryEntry | null>(null)
  const [directory, setDirectory] = useState<BdpCustomerDirectoryEntry[] | null>(null)
  const [directoryStatus, setDirectoryStatus] = useState<'loading'|'ready'|'unavailable'>('loading')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [layout, setLayout] = useState({ capacity: PAGE_SIZE, columns: 4 })
  const directorySpace = useRef<HTMLDivElement>(null)
  const directoryGrid = useRef<HTMLUListElement>(null)
  const compact = !!onOpenOrder
  const [tables, setTables] = useState<BdpClientTableObservations | null>(null)
  const [confirm, setConfirm] = useState<{pager:number; other?: string; current?: number} | null>(null)
  const [ready, setReady] = useState(false)
  const readinessVersion = useRef(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const endpoint = kioskTerminal ? '/api/panel-clientes/habituales' : '/api/staff/bdp/habituales'
  useEffect(() => {
    if (!active) return
    const signaler = new AbortController()
    let reconnect: number | undefined
    let requested = 0

    async function refresh(initial = false) {
      const current = ++requested
      const version = ++readinessVersion.current
      try {
        const response = await fetch(endpoint,{cache:'no-store',signal:signaler.signal})
        if (!response.ok) throw Error()
        const data = await response.json()
        const list = parseBdpCustomerDirectory(data.clients)
        if (!list) throw Error()
        if (signaler.signal.aborted || current !== requested) return
        setDirectory(list)
        setTables(data.tables ?? null)
        setDirectoryStatus('ready')
        if (version !== readinessVersion.current) return
        setReady(data.ready === true)
        if (initial && kioskTerminal === 2 && data.enabled === true && data.ready !== true) {
          reconnect = window.setTimeout(async () => {
            if (signaler.signal.aborted || version !== readinessVersion.current || document.visibilityState !== 'visible') return
            try {
              const check = await fetch(endpoint + '?connection=1',{cache:'no-store',signal:signaler.signal})
              if (!check.ok) return
              const state = await check.json()
              if (!signaler.signal.aborted && version === readinessVersion.current && typeof state.ready === 'boolean') setReady(state.ready)
            } catch { /* Leave the last known state in place. */ }
          }, 7_000)
        }
      } catch {
        if (!signaler.signal.aborted && current === requested) {
          setDirectoryStatus('unavailable')
          if (version === readinessVersion.current) setReady(false)
          if (kioskTerminal) setDirectory(null)
        }
      }
    }
    void refresh(true)
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    const timer = window.setInterval(onVisible, 60_000)
    if (!compact) document.addEventListener('visibilitychange', onVisible)
    return () => {
      signaler.abort()
      window.clearInterval(timer)
      if (reconnect !== undefined) window.clearTimeout(reconnect)
      if (!compact) document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, compact, endpoint, kioskTerminal])
  const normalizedQuery = normalizarBusqueda(query)
  const isListed = (code: number) => clienteVisibleEnSelector(code) && (compact || code !== 53)
  const displayNameFor = (name: string, code: number) => nombreClienteEnSelector(name, code, !compact)
  const visibleCustomerCount = (directory ?? []).filter(({code}) => isListed(code)).length
  const filtered = (directory ?? []).filter(({name,code}) =>
    isListed(code) && (normalizarBusqueda(name).includes(normalizedQuery) ||
      normalizarBusqueda(displayNameFor(name, code)).includes(normalizedQuery) ||
      String(code).includes(query.trim())))
  if (!compact) filtered.sort((a, b) => panelNameOrder.compare(displayNameFor(a.name, a.code), displayNameFor(b.name, b.code)) || a.code - b.code)
  useEffect(() => {
    const space = directorySpace.current
    const grid = directoryGrid.current
    if (!active || !space || !grid || !directory) return
    const resize = () => {
      if (!space.clientHeight) return
      const style = getComputedStyle(space)
      const row = parseFloat(style.getPropertyValue('--customer-row-height'))
      const gap = parseFloat(style.getPropertyValue('--customer-row-gap'))
      const padding = parseFloat(style.getPropertyValue('--customer-grid-padding')) * 2
      const controls = parseFloat(style.getPropertyValue('--customer-pagination-height'))
      const columns = Number(getComputedStyle(grid).getPropertyValue('--customer-columns'))
      if (!Number.isInteger(columns) || columns < 1) return
      const capacity = (reserved: number) => Math.max(1, Math.floor((space.clientHeight - padding - reserved + gap) / (row + gap))) * columns
      const withoutControls = capacity(0)
      const available = visibleCustomerCount <= withoutControls ? withoutControls : capacity(controls)
      setLayout(previous => previous.capacity === available && previous.columns === columns ? previous : { capacity: available, columns })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(space)
    resize()
    return () => observer.disconnect()
  }, [active, directory, picked, visibleCustomerCount])
  const { pages, index: pageIndex, start, end } = directoryPage(filtered.length, layout.columns, layout.capacity, page, !compact)
  const visible = normalizedQuery ? filtered : filtered.slice(start, end)
  const observation = (entry: BdpCustomerDirectoryEntry) => {
    const table = bdpCustomerTable(entry.code)
    return table === null ? undefined : tables?.[table]
  }
  const statusTime = Date.now()
  const pickedInfo = picked ? observation(picked) : undefined
  const pickedPager = pickedInfo?.pager ?? null
  const pickedBorder = bdpClientProductBorder(pickedInfo, statusTime)
  const pickedQuantity = pickedInfo && pickedBorder ? productQuantity.format(pickedInfo.productCount) : null
  const locked = busy || !!pendingKey
  const destination = 'TPV' + (kioskTerminal ?? 1)
  // TPV2 readiness is checked by the server on this tap, not by the minute-old directory snapshot.
  const cannotPrepare = kioskTerminal === 1 && !ready


  async function check(key: string) {
    for (let i = 0; i < 32; i++) {
      const result = await fetch(endpoint + '?requestKey=' + encodeURIComponent(key), { cache: 'no-store' })
      if (result.status === 404) {
        await new Promise(resolve => setTimeout(resolve, 1500))
        continue
      }
      if (!result.ok) throw Error()
      const {job} = await result.json()
      if (job?.status === 'queued' || job?.status === 'executing') {
        await new Promise(resolve => setTimeout(resolve, 1500))
        continue
      }
      if (!job) throw Error()
      setPendingKey(null)
      setPicked(null)
      setMessage(!compact && job.status === 'confirmed' ? '' : job.detail || 'No se preparó la cuenta. Revisa ' + destination + '.')
      return
    }
    throw Error()
  }

  async function prepare(pager: number | null) {
    if (!picked || busy || pendingKey || cannotPrepare) return
    const key = crypto.randomUUID()
    setPendingKey(key)
    setBusy(true)
    setMessage('Preparando ' + destination + '. Si BDP muestra un aviso, revísalo en caja.')
    try {
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(endpoint, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:key,code:picked.code,pager})})
        if (r.ok) {
          if (kioskTerminal === 2) { readinessVersion.current++; setReady(true) }
          break
        }
        const body = await r.json().catch(() => null)
        // Retry only when the server explicitly confirms it never queued anything.
        const waitingForTpv2 = kioskTerminal === 2 && r.status === 503 &&
          body?.notQueued === true && body.error === 'TPV2 no está listo'
        if (waitingForTpv2 && attempt < 2) {
          setMessage('Comprobando si el TPV2 está libre…')
          await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 1200 : 2400))
          continue
        }
        if (r.status < 500 || body?.notQueued === true) {
          setPendingKey(null)
          if (waitingForTpv2) { readinessVersion.current++; setReady(false) }
          setMessage(waitingForTpv2 ? 'TPV2 no está disponible. Si está en Ventas, deja libre la pantalla y vuelve a pulsar.' :
            body?.error || 'No se pudo preparar la cuenta.')
          return
        }
        break
      }
      setMessage('Preparando ' + destination + '…')
      await check(key)
    } catch {
      setMessage('Resultado no confirmado. Consulta el estado; no envíes otra solicitud.')
    } finally {setBusy(false)}
  }


  function choosePager(pager: number) {
    if (!picked || locked) return
    const otherEntry = directory?.find(entry => entry.code !== picked.code && observation(entry)?.pager === pager)
    const other = otherEntry ? displayNameFor(otherEntry.name, otherEntry.code) : undefined
    if (other || pickedPager) setConfirm({pager,other,current:pickedPager ?? undefined})
    else void prepare(pager)
  }

  const search = <input type="search" className={styles.search} aria-label="Buscar" placeholder="Buscar..." autoComplete="off"
    value={query} disabled={!directory} onChange={event => { setQuery(event.target.value); setPage(0) }} />
  const recover = pendingKey && !busy && <Button variant="secondary" instance="bdp-clientes-consultar"
    aria-label={!compact ? 'Consultar estado' : undefined} onClick={async () => {
      setBusy(true)
      try { await check(pendingKey) } catch { setMessage('Resultado no confirmado. Revisa ' + destination + '.') }
      finally { setBusy(false) }
    }}>{compact ? 'Consultar estado' : <RefreshCw size={17} aria-hidden="true" />}</Button>
  const operationalNotice = compact && <>
    {message && <p className={styles.status} role="status">{message}</p>}
    {recover}
  </>
  const dismiss = <Button variant="secondary" instance="bdp-clientes-volver" disabled={locked}
    onClick={() => setPicked(null)}>{compact ? 'Volver' : 'Cancelar'}</Button>
  const withoutPager = <Button variant="secondary" instance="bdp-clientes-sin-avisador" disabled={locked || cannotPrepare}
    onClick={() => void prepare(null)}>{pickedPager ? 'Liberar ' + pickedPager : 'Sin avisador'}</Button>
  const pagerButtons = picked ? (compact ? AVISADORES : PANEL_PAGERS).map(numero => {
    const note = directory?.find(entry => observation(entry)?.pager === numero)
    return <button key={numero} type="button" className={styles.pager} data-annotated={!!note || undefined}
      data-design-exception="native-business-button:foto-real-del-avisador-como-superficie-tactil"
      aria-label={'Avisador ' + numero + (note ? ', anotado en ' + displayNameFor(note.name, note.code) : '')}
      disabled={locked || cannotPrepare || pickedPager === numero} onClick={() => choosePager(numero)}>
      <Avisador number={numero} />
    </button>
  }) : null
  return <section className={`${styles.panel}${!picked ? ` ${styles.directoryPanel}` : ''}${compact ? ` ${styles.compactModal}` : ` ${styles.standalonePanel}${picked ? ` ${styles.pagerPanel}` : ''}`}`} aria-label="Panel de clientes de BDP">
    {operationalNotice}
    {!picked ? <>
      {!compact && <div className={styles.panelToolbar}>
        {search}
        <span className={styles.panelConnection} role="status"
          aria-label={ready ? 'Conexión: TPV disponible' : 'Conexión: TPV no disponible'}>
          Conexión
          <span className={styles.panelConnectionIcon} data-ready={ready} aria-hidden="true">
            {ready ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}
          </span>
        </span>
      </div>}
      {compact && directoryStatus === 'loading' && <p role="status">Cargando clientes de BDP…</p>}
      {compact && directoryStatus === 'unavailable' && <p role="status">No se pudo actualizar el directorio de BDP.</p>}
      {directory && <>
        {compact && search}
        {compact && visible.length === 0 && <p className={styles.status}>No hay clientes con ese nombre o código.</p>}
        <div ref={directorySpace} className={styles.directorySpace}>
        <ul ref={directoryGrid} className={styles.customers} aria-label="Clientes">
          {visible.map(entry => {
            const info = observation(entry)
            const usable = canPrepareDirectoryCustomer(entry)
            const border = bdpClientProductBorder(info, statusTime)
            const quantity = info && border ? productQuantity.format(info.productCount) : null
            const detail = entry.inactive ? 'inactivo en BDP' : !usable ? 'sin mesa fija' :
              info?.open ? 'cuenta abierta' : tables ? 'sin cuenta abierta' : ''
            const displayName = displayNameFor(entry.name, entry.code)
            const label = [displayName, detail, quantity ? quantity + ' productos' : '', border === 'overdue' ? 'más de una hora' : '', info?.pager ? 'avisador ' + info.pager + ' anotado en BDP' : ''].filter(Boolean).join(', ')
            return <li key={entry.code} className="min-w-0">
              <button type="button" className={styles.customer} data-open={info?.open || undefined} data-pager={info?.pager != null || undefined} data-products={border}
                data-design-exception="native-business-button:tarjeta-del-panel-clientes-con-miniatura"
                aria-label={label} disabled={!usable || locked} title={compact ? label : undefined}
                onClick={() => { if (onOpenOrder) { onOpenOrder(entry); return }; setPicked(entry); setMessage('') }}>
                <span className={styles.customerName}>{displayName}</span>
                {quantity && <span className={styles.productBadge} aria-hidden="true">{quantity}</span>}
                {info?.pager != null && <Avisador number={info.pager} mini />}
              </button>
            </li>
          })}
        </ul>
        {!normalizedQuery && pages > 1 && <nav aria-label="Páginas de clientes" className={styles.pagination}>
          <Button variant="secondary" instance="bdp-clientes-anterior" aria-label="Página anterior" disabled={pageIndex === 0 || locked}
            onClick={() => setPage(pageIndex - 1)}><ChevronLeft size={18} aria-hidden="true" /></Button>
          <span className="tabular-nums">{pageIndex + 1} / {pages}</span>
          <Button variant="secondary" instance="bdp-clientes-siguiente" aria-label="Página siguiente" disabled={pageIndex + 1 >= pages || locked}
            onClick={() => setPage(pageIndex + 1)}><ChevronRight size={18} aria-hidden="true" /></Button>
        </nav>}
        </div>
      </>}
    </> : <section aria-label="Elegir un avisador" aria-busy={busy || undefined}
      className={compact ? undefined : styles.pagerSelector}>
      {compact ? <div className={styles.bar}>
        <div className={styles.heading}>
          <h2>{displayNameFor(picked.name, picked.code)}</h2>
          {withoutPager}
        </div>
        {dismiss}
      </div> : <div className={styles.pagerActions} data-has-pager={pickedPager != null || undefined}>
        {dismiss}
        {withoutPager}
      </div>}
      {compact ? <div aria-label="Avisadores del 1 al 40" className={styles.pagers}>
        {pagerButtons}
      </div> : pagerButtons}
      {!compact && <div className={styles.pagerCustomerRow}>
        <div className={`${styles.customer} ${styles.pagerCustomer}`} data-open={pickedInfo?.open || undefined}
          data-pager={pickedPager != null || undefined} data-products={pickedBorder}>
          <h2 className={styles.customerName}>{displayNameFor(picked.name, picked.code)}</h2>
          {pickedQuantity && <span className={styles.productBadge} aria-hidden="true">{pickedQuantity}</span>}
          {pickedPager != null && <Avisador number={pickedPager} mini />}
        </div>
        {recover && <div className={styles.pagerRecover}>{recover}</div>}
      </div>}
    </section>}
    <ConfirmModal open={active && !!confirm} onClose={() => setConfirm(null)} instance="bdp-clientes-confirmar-avisador"
      scheme="dark" confirmVariant="primary" confirmLabel="Confirmar"
      title={confirm?.other ? 'Avisador ' + confirm.pager + ' anotado en ' + confirm.other + '.' :
        picked ? displayNameFor(picked.name, picked.code) + ' tiene el avisador ' + confirm?.current + ' anotado.' : 'Confirmar avisador'}
      onConfirm={() => { const pager = confirm?.pager; setConfirm(null); if (pager) void prepare(pager) }}>
      <p>{confirm?.other ? 'Confirma que tienes el avisador físicamente antes de asignarlo.' :
        'Confirma para asignarle el avisador ' + confirm?.pager + '.'}</p>
    </ConfirmModal>
  </section>
}

export function BdpHabitualesPantalla({ piloto = false }: { piloto?: boolean }) {
  return <main className={`${styles.page} p-[var(--espacio-4)] text-white`}>
    {piloto ? <BdpClientesPanel /> : <Notice instance="bdp-clientes-no-activo" variant="info">Clientes no está habilitado.</Notice>}
    <footer className={styles.panelFooter}>
      <Link href="/staff/mesas" className="inline-flex min-h-10 items-center text-sm underline underline-offset-4">Volver al plano</Link>
    </footer>
  </main>
}
