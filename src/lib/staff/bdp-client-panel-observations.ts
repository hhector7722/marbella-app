export type BdpClientTableObservation = { open: true; pager: number | null }
export type BdpClientTableObservations = Record<number, BdpClientTableObservation>

// A note is what BDP shows, not proof that the hardware is still in use.
export function readBdpClientTableObservations(rows: unknown): BdpClientTableObservations {
  const observations: BdpClientTableObservations = {}
  if (!Array.isArray(rows)) return observations
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    const table = Number(row.mesa)
    if (!Number.isSafeInteger(table) || table < 501 || table > 999 ||
      String(row.numero_documento ?? row.id_ticket ?? '').startsWith('DIRECTO-')) continue
    const note = typeof row.notas_comanda === 'string' ? row.notas_comanda.trim() : ''
    const pager = /^(?:[1-9]|[1-3][0-9]|40)$/.test(note) ? Number(note) : null
    if (observations[table] && observations[table].pager !== pager) {
      observations[table] = {open:true,pager:null}
    } else observations[table] = {open:true,pager}
  }
  return observations
}
