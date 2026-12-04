import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bdpAccessReason, isBdpWeekday } from './bdp-access-policy.ts'
const friday = new Date('2026-12-04T10:00:00Z')
const saturdayMadrid = new Date('2026-12-04T23:00:00Z')
const mondayMadrid = new Date('2026-12-06T23:00:00Z')
test('Madrid: viernes y lunes, no sábado ni domingo', () => {
  assert.equal(isBdpWeekday(friday), true)
  assert.equal(isBdpWeekday(saturdayMadrid), false)
  assert.equal(isBdpWeekday(new Date('2026-12-06T11:00:00Z')), false)
  assert.equal(isBdpWeekday(mondayMadrid), true)
})
test('sin fichaje, jornada activa y salida', () => {
  assert.equal(bdpAccessReason(friday, false, null), 'clock-in')
  assert.equal(bdpAccessReason(friday, false, { clock_out: null }), null)
  assert.equal(bdpAccessReason(friday, false, { clock_out: '2026-12-04T10:00:00Z' }), 'clock-out')
  assert.equal(bdpAccessReason(saturdayMadrid, false, { clock_out: null }), 'weekend')
})
test('master tiene acceso permanente', () => {
  assert.equal(bdpAccessReason(saturdayMadrid, true, null), null)
  assert.equal(bdpAccessReason(friday, true, { clock_out: '2026-12-04T10:00:00Z' }), null)
})
