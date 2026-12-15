export type BdpClientTableObservation = {
  open: true
  pager: number | null
  productCount: number
  firstProductAt: number | null
}
export type BdpClientTableObservations = Record<number, BdpClientTableObservation>

function productTime(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

function first(a: number | null, b: number | null) {
  return a === null ? b : b === null ? a : Math.min(a, b)
}

function productTotals(products: unknown) {
  let productCount = 0
  let firstProductAt: number | null = null
  for (const raw of Array.isArray(products) ? products : []) {
    if (!raw || typeof raw !== 'object') continue
    // The BDP mirror prefixes included menu/pack components with ↳. Count the
    // purchased product once, not its included choices.
    if (typeof raw.nombre === 'string' && raw.nombre.trim().startsWith('\u21b3')) continue
    const quantity = typeof raw.unidades === 'number' || typeof raw.unidades === 'string'
      ? Number(raw.unidades) : NaN
    if (!Number.isFinite(quantity) || quantity <= 0) continue
    productCount += quantity
    firstProductAt = first(firstProductAt, productTime(raw.hora ?? raw.Hora))
  }
  return {productCount, firstProductAt}
}

export function bdpClientProductBorder(row: BdpClientTableObservation | undefined, now: number) {
  if (!row || row.productCount <= 0) return undefined
  return row.firstProductAt !== null && now - row.firstProductAt > 60 * 60 * 1000 ? 'overdue' : 'products'
}

// A note is what BDP shows, not proof that the hardware is still in use.
export function readBdpClientTableObservations(rows: unknown, includePager = true): BdpClientTableObservations {
  const observations: BdpClientTableObservations = {}
  if (!Array.isArray(rows)) return observations
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    const table = Number(row.mesa)
    if (!Number.isSafeInteger(table) || table < 501 || table > 999 ||
      String(row.numero_documento ?? row.id_ticket ?? '').startsWith('DIRECTO-')) continue
    const note = typeof row.notas_comanda === 'string' ? row.notas_comanda.trim() : ''
    const pager = includePager && /^(?:[1-9]|[1-3][0-9]|40)$/.test(note) ? Number(note) : null
    const previous = observations[table]
    const totals = productTotals(row.productos)
    observations[table] = {
      open: true, pager: previous && previous.pager !== pager ? null : pager,
      productCount: (previous?.productCount ?? 0) + totals.productCount,
      firstProductAt: first(previous?.firstProductAt ?? null, totals.firstProductAt),
    }
  }
  return observations
}
