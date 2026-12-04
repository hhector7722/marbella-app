import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bdpTableStatus, readBdpTableOpenings } from './bdp-floorplan-status.ts'

test('uses BDP occupation and turns overdue only after an hour', () => {
  const now = Date.parse('2026-12-04T15:00:00Z')
  const rows = readBdpTableOpenings([
    { mesa: '011', timestamp_tpv: '2026-12-04T14:00:00Z', nombre_cliente: 'No se devuelve' },
    { mesa: 12, timestamp_tpv: '2026-12-04T13:59:59Z' },
    { mesa: 13, timestamp_tpv: 'invalid' },
  ])
  assert.deepEqual(rows, { 11: now - 3_600_000, 12: now - 3_601_000, 13: null })
  assert.equal(bdpTableStatus(rows, 11, now), 'open')
  assert.equal(bdpTableStatus(rows, 11, now + 1), 'overdue')
  assert.equal(bdpTableStatus(rows, 12, now), 'overdue')
  assert.equal(bdpTableStatus(rows, 13, now), 'open')
  assert.equal(bdpTableStatus(rows, 14, now), 'closed')
  assert.equal(bdpTableStatus(null, 14, now), 'unknown')
})

test('normalizes table numbers and keeps the oldest active opening when a table has multiple accounts', () => {
  const earlier = '2026-12-04T13:50:00Z'
  const rows = readBdpTableOpenings([
    { mesa: 11 },
    { mesa: '011', timestamp_tpv: earlier },
    { mesa: 11, timestamp_tpv: '2026-12-04T14:00:00Z' },
    { mesa: 11, timestamp_tpv: null },
    { mesa: '2A' },
  ])
  assert.deepEqual(rows, { 11: Date.parse(earlier) })
})

test('falls back to the earliest product time when the bridge omits the header opening', () => {
  const oldest = '2026-12-04T10:51:51.000Z'
  const openings = readBdpTableOpenings([
    { mesa: 9, timestamp_tpv: null, productos: [{ hora: '2026-12-04T14:00:00Z' }, { hora: oldest }] },
    { mesa: 12, timestamp_tpv: '2026-12-04T14:00:00Z', productos: [{ Hora: oldest }] },
  ])
  assert.equal(openings[9], Date.parse(oldest))
  assert.equal(openings[12], Date.parse('2026-12-04T14:00:00Z'))
  assert.equal(bdpTableStatus(openings, 9, Date.parse('2026-12-04T14:30:00Z')), 'overdue')
})
