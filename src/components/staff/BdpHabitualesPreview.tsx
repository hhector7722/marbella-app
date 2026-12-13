'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Notice } from '@/components/ui/Notice'
import { SearchField } from '@/components/ui/SearchField'
import { bdpCustomerTable, canPrepareDirectoryCustomer, parseBdpCustomerDirectory, type BdpCustomerDirectoryEntry } from '@/lib/staff/bdp-customer-directory'
import { asignarAvisador, AVISADORES, devolverAvisador, normalizarBusqueda, type ReservasAvisadores } from '@/lib/staff/bdp-habituales-preview'

const clientes = [
  'Albert', 'Anna', 'Carles', 'Elena', 'Eva', 'Jana', 'Joan', 'Jordi', 'Laia', 'Marc', 'Marta', 'Núria',
  'Oriol', 'Pau', 'Roger', 'Sílvia', 'Toni', 'Víctor',
].map((nombre, index) => ({ nombre, mesa: 150 + index }))

const cuentasAbiertas = new Set(['Anna', 'Marc', 'Núria'])
const inicial: ReservasAvisadores = { 3: 'Anna', 12: 'Marc', 24: 'Núria' }
const localKey = 'marbella-bdp-avisadores-preview-v1'
const wall = 'bg-[var(--color-envolvente-bajo)] text-[var(--color-texto-invertido)]'
const tile = 'flex min-h-12 min-w-0 items-center justify-center rounded-[var(--espacio-2)] border border-current/20 text-center font-semibold focus-visible:outline-2 focus-visible:outline-offset-2'
const porPagina = 12

function leerReservas(): ReservasAvisadores {
  try {
    const raw = window.localStorage.getItem(localKey)
    if (!raw) return inicial
    const entries = Object.entries(JSON.parse(raw)).filter(([number, owner]) =>
      AVISADORES.includes(Number(number)) && clientes.some(({ nombre }) => nombre === owner),
    )
    return Object.fromEntries(entries) as ReservasAvisadores
  } catch {
    return inicial
  }
}

export function BdpHabitualesPreview({ pantallaCompleta = false }: { pantallaCompleta?: boolean }) {
  const [busqueda, setBusqueda] = useState('')
  const [pagina, setPagina] = useState(0)
  const [seleccion, setSeleccion] = useState<(typeof clientes)[number] | null>(null)
  const [reservas, setReservas] = useState<ReservasAvisadores>(inicial)
  const [mensaje, setMensaje] = useState('')
  useEffect(() => {
    setReservas(leerReservas())
    function sincronizar(event: StorageEvent) {
      if (event.key === localKey) setReservas(leerReservas())
    }
    window.addEventListener('storage', sincronizar)
    return () => window.removeEventListener('storage', sincronizar)
  }, [])

  function actualizar(transformar: (valor: ReservasAvisadores) => ReservasAvisadores) {
    const actual = leerReservas()
    const siguiente = transformar(actual)
    setReservas(siguiente)
    try { window.localStorage.setItem(localKey, JSON.stringify(siguiente)) } catch { /* Sin persistencia en este navegador. */ }
    return actual !== siguiente
  }

  const consulta = normalizarBusqueda(busqueda)
  const filtrados = clientes.filter(({ nombre }) => normalizarBusqueda(nombre).includes(consulta))
  const visibles = consulta ? filtrados : filtrados.slice(pagina * porPagina, (pagina + 1) * porPagina)
  const ocupados = Object.keys(reservas).length
  const propios = seleccion ? AVISADORES.filter((numero) => reservas[numero] === seleccion.nombre) : []

  function elegirNumero(numero: number) {
    if (!seleccion) return
    if (!actualizar((actual) => asignarAvisador(actual, numero, seleccion.nombre))) {
      setMensaje(`El avisador ${numero} está ocupado o el cliente ya tiene uno.`)
      return
    }
    setMensaje(`${seleccion.nombre} · Mesa ${seleccion.mesa} · Nota simulada: AVISADOR ${numero}`)
    setSeleccion(null)
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-[var(--espacio-4)]">
      <Notice instance="bdp-clientes-modo-prueba" variant="info">Modo prueba · Nombres y estados de ejemplo. No abre mesas ni envía a cocina.</Notice>
      <p aria-live="polite" className="text-sm text-white/85">
        {mensaje || `${40 - ocupados} avisadores libres · ${ocupados} ocupados`}
      </p>
      {seleccion ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">{seleccion.nombre}</h2>
              <p className="text-sm text-white/70">Mesa {seleccion.mesa} · {propios.length ? `Avisador activo: ${propios.join(', ')}. Libéralo cuando te lo devuelvan.` : 'Elige un avisador libre'}</p>
            </div>
            <Button variant="secondary" instance="bdp-clientes-volver" onClick={() => { setSeleccion(null); setMensaje('') }}>Volver</Button>
          </div>
          <div aria-label="Avisadores del 1 al 40" className="grid grid-cols-5 gap-2 sm:grid-cols-8">
            {AVISADORES.map((numero) => {
              const propietario = reservas[numero]
              return <button key={numero} type="button" disabled={!!propietario || propios.length > 0} onClick={() => elegirNumero(numero)}
                aria-label={propietario ? `Avisador ${numero}, ocupado` : propios.length ? `Avisador ${numero}, libre, no asignable hasta devolver el actual` : `Avisador ${numero}, libre`}
                className={`${tile} ${(propietario || propios.length > 0) ? 'bg-white/5 text-white/40' : 'bg-white/10 text-white hover:bg-white/20'}`}>
                {numero}
              </button>
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" instance="bdp-clientes-sin-avisador" onClick={() => {
              setMensaje(`${seleccion.nombre} · Mesa ${seleccion.mesa} · Sin avisador`)
              setSeleccion(null)
            }}>Sin avisador</Button>
            {propios.map((numero) => (
              <Button key={numero} variant="secondary" instance="bdp-clientes-devolver" onClick={() => {
                if (actualizar((actual) => devolverAvisador(actual, numero, seleccion.nombre))) setMensaje(`Avisador ${numero} libre de nuevo.`)
              }}>Liberar {numero}</Button>
            ))}
          </div>
          <p className="text-sm text-white/70">Libera el avisador cuando te lo devuelvan, aunque la cuenta siga abierta.</p>
        </>
      ) : (
        <>
          <SearchField instance="bdp-clientes-buscar" value={busqueda} placeholder="Buscar cliente…" onChange={(valor) => { setBusqueda(valor); setPagina(0) }} />
          {visibles.length === 0 && <p>No hay clientes con ese nombre.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {visibles.map((cliente) => {
              const abierta = cuentasAbiertas.has(cliente.nombre)
              const pagers = AVISADORES.filter((numero) => reservas[numero] === cliente.nombre)
              return (
                <button type="button" key={cliente.nombre} onClick={() => { setSeleccion(cliente); setMensaje('') }}
                  className={`${tile} flex-col gap-1 px-2 py-2 ${abierta ? 'bg-[var(--color-positivo)] text-[var(--color-texto-invertido)]' : 'bg-white/10 hover:bg-white/20'}`}>
                  <span className="max-w-full truncate">{cliente.nombre}</span>
                  <span className="text-xs font-normal">{abierta ? 'Cuenta abierta' : 'Sin cuenta abierta'}{pagers.length ? ` · ${pagers.join(', ')}` : ''}</span>
                </button>
              )
            })}
          </div>
          {!consulta && <nav className="flex flex-wrap items-center justify-between gap-2" aria-label="Páginas de clientes">
            <Button variant="secondary" instance="bdp-clientes-anterior" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</Button>
            <span className="text-sm">{pagina + 1} / {Math.ceil(clientes.length / porPagina)}</span>
            <Button variant="secondary" instance="bdp-clientes-siguiente" disabled={(pagina + 1) * porPagina >= clientes.length} onClick={() => setPagina(pagina + 1)}>Siguiente</Button>
          </nav>}
          {!pantallaCompleta && <Link className="inline-flex min-h-12 items-center self-start underline underline-offset-4" href="/staff/mesas/clientes">Abrir en pantalla completa</Link>}
        </>
      )}
    </section>
  )
}

export function BdpHabitualesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [started, setStarted] = useState(open)
  useEffect(() => { if (open) setStarted(true) }, [open])
  return <Modal open={open} onClose={onClose} title="Clientes" instance="bdp-clientes" scheme="dark" variant="work" keepMounted={started}>
    {started && <BdpHabitualesPiloto active={open} />}
  </Modal>
}

function BdpHabitualesPiloto({ active = true }: { active?: boolean }) {
  const [picked, setPicked] = useState<BdpCustomerDirectoryEntry | null>(null)
  const [directory, setDirectory] = useState<BdpCustomerDirectoryEntry[] | null>(null)
  const [directoryStatus, setDirectoryStatus] = useState<'loading'|'ready'|'unavailable'>('loading')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const endpoint = '/api/staff/bdp/habituales'
  useEffect(() => {
    if (!active) return
    const signaler = new AbortController()
    async function refresh() {
      try {
        const response = await fetch(endpoint,{cache:'no-store',signal:signaler.signal})
        if (!response.ok) throw Error()
        const data = await response.json()
        const list = parseBdpCustomerDirectory(data.clients)
        if (!list) throw Error()
        if (!signaler.signal.aborted) {
          setDirectory(list)
          setDirectoryStatus('ready')
        }
      } catch {
        if (!signaler.signal.aborted) setDirectoryStatus('unavailable')
      }
    }
    void refresh()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 60_000)
    return () => {signaler.abort();window.clearInterval(timer)}
  }, [active, endpoint])
  const filtered = (directory ?? []).filter(({name,code}) =>
    normalizarBusqueda(name).includes(normalizarBusqueda(query)) || String(code).includes(query.trim()))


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
      setMessage(job.detail || 'No se preparó la cuenta. Revisa el TPV1.')
      return
    }
    throw Error()
  }

  async function prepare(pager: number | null) {
    if (!picked || busy || pendingKey) return
    const key = crypto.randomUUID()
    setPendingKey(key)
    setBusy(true)
    setMessage('Preparando TPV1. Si BDP muestra un aviso, revísalo en caja.')
    try {
      const r = await fetch(endpoint, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestKey:key,code:picked.code,pager})})
      if (!r.ok) {
        const body = await r.json().catch(() => null)
        if (r.status < 500 || body?.notQueued === true) {
          setPendingKey(null)
          setMessage(body?.error || 'No se pudo preparar la cuenta.')
          return
        }
      }
      await check(key)
    } catch {
      setMessage('Resultado no confirmado. Consulta el estado; no envíes otra solicitud.')
    } finally {setBusy(false)}
  }

  return <section className="mx-auto flex w-full max-w-4xl flex-col gap-[var(--espacio-4)]">
    <Notice instance="bdp-clientes-modo-prueba" variant="info">Clientes de BDP. Prepara la cuenta en TPV1 sin enviar a cocina ni cobrar.</Notice>
    <p aria-live="polite">{message}</p>
    {pendingKey && !busy && <Button variant="secondary" instance="bdp-clientes-volver" onClick={async () => {
      setBusy(true)
      try { await check(pendingKey) } catch { setMessage('Resultado no confirmado. Revisa TPV1.') }
      finally { setBusy(false) }
    }}>Consultar estado</Button>}
    {!picked ? <>
      {directoryStatus === 'loading' && <p>Cargando clientes de BDP…</p>}
      {directoryStatus === 'unavailable' && <p>No se pudo actualizar el directorio de BDP.</p>}
      {directory && <>
        <SearchField instance="bdp-clientes-buscar" value={query} placeholder="Buscar..." onChange={setQuery} />
        {filtered.length === 0 && <p>No hay clientes con ese nombre o código.</p>}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {filtered.map(entry => <li key={entry.code} className="min-w-0">
            {canPrepareDirectoryCustomer(entry) ?
              <Button variant="secondary" instance="bdp-clientes-volver" className="min-h-12 w-full whitespace-normal" disabled={busy || !!pendingKey}
                onClick={() => {setPicked(entry);setMessage('')}}><span>{entry.name}</span><span className="text-xs">Mesa {bdpCustomerTable(entry.code)}</span></Button> :
              <div className="flex min-h-12 min-w-0 flex-col justify-center break-words rounded-[var(--espacio-2)] border border-white/15 px-2">
                <span>{entry.name}</span>
                <span className="text-xs text-white/70">{entry.inactive ? 'Inactivo en BDP' : 'Sin mesa vinculada'}</span>
              </div>}
          </li>)}
        </ul>
      </>}
    </> : <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{picked.name}</h2>
        <Button variant="secondary" instance="bdp-clientes-sin-avisador" disabled={busy || !!pendingKey} onClick={() => prepare(null)}>Sin avisador</Button>
        <Button variant="secondary" instance="bdp-clientes-volver" disabled={busy || !!pendingKey} onClick={() => setPicked(null)}>Volver</Button>
      </div>
      <div aria-label="Avisadores del 1 al 40" className="grid grid-cols-5 gap-2 sm:grid-cols-8">
        {AVISADORES.map(numero => <button key={numero} type="button" className={tile} aria-label={`Avisador ${numero}`} disabled={busy || !!pendingKey} onClick={() => prepare(numero)}>{numero}</button>)}
      </div>
    </>}
  </section>
}

export function BdpHabitualesPantalla({ piloto = false }: { piloto?: boolean }) {
  return <main className={`${wall} min-h-[100dvh] p-[var(--espacio-4)]`}>
    <header className="mx-auto mb-[var(--espacio-4)] flex w-full max-w-4xl items-center justify-between gap-2">
      <h1 className="text-xl font-semibold">Clientes</h1>
      <Link href="/staff/mesas" className="inline-flex min-h-12 items-center underline underline-offset-4">Volver al plano</Link>
    </header>
    {piloto ? <BdpHabitualesPiloto /> : <BdpHabitualesPreview pantallaCompleta />}
  </main>
}
