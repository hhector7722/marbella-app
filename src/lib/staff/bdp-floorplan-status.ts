export type BdpTableOpenings = Record<number, number | null>
export type BdpTableStatus = 'unknown' | 'closed' | 'open' | 'overdue'

export function readBdpTableOpenings(rows: unknown[]): BdpTableOpenings {
  const openings: BdpTableOpenings = {}
  for (const row of rows) {
    if (!row || typeof row !== 'object' || !('mesa' in row)) continue
    const table = Number(row.mesa)
    if (!Number.isSafeInteger(table) || table < 1 || table > 9999) continue
    const raw = 'timestamp_tpv' in row ? row.timestamp_tpv : null
    const parsed = typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
      ? Date.parse(raw)
      : NaN
    const openedAt = Number.isFinite(parsed) ? parsed : null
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
