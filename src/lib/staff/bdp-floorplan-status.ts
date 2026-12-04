export type BdpTableOpenings = Record<number, number | null>
export type BdpTableStatus = 'unknown' | 'closed' | 'open' | 'overdue'

function absoluteTime(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function earliestProductTime(products: unknown): number | null {
  if (!Array.isArray(products)) return null
  let earliest: number | null = null
  for (const product of products) {
    if (!product || typeof product !== 'object') continue
    const openedAt = absoluteTime(product.hora ?? product.Hora)
    if (openedAt !== null && (earliest === null || openedAt < earliest)) earliest = openedAt
  }
  return earliest
}

export function readBdpTableOpenings(rows: unknown[]): BdpTableOpenings {
  const openings: BdpTableOpenings = {}
  for (const row of rows) {
    if (!row || typeof row !== 'object' || !('mesa' in row)) continue
    const table = Number(row.mesa)
    if (!Number.isSafeInteger(table) || table < 1 || table > 9999) continue
    const header = 'timestamp_tpv' in row ? absoluteTime(row.timestamp_tpv) : null
    const products = 'productos' in row ? row.productos : null
    const openedAt = header ?? earliestProductTime(products)
    const previous = openings[table]
    if (previous == null || (openedAt !== null && openedAt < previous)) openings[table] = openedAt
  }
  return openings
}

export function bdpTableStatus(openings: BdpTableOpenings | null, table: number | null, now: number): BdpTableStatus {
  if (openings === null || table === null) return 'unknown'
  if (!(table in openings)) return 'closed'
  const openedAt = openings[table]
  return openedAt !== null && now - openedAt > 60 * 60 * 1000 ? 'overdue' : 'open'
}
