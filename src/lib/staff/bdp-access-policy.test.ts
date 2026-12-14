import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bdpAccessReason, bdpEntryAfterFailedAuth, canBdpOperation } from './bdp-access-policy.ts'
test('sin fichaje, solo consultas', () => {
  const reason=bdpAccessReason(false,null)
  assert.equal(reason,'clock-in')
  assert.equal(canBdpOperation(reason,'inspect'),true)
  for(const operation of [undefined,'cancel-line','cancel-all','change-quantity','transfer-line','print-account','unknown'])
    assert.equal(canBdpOperation(reason,operation),false)
})
test('entrada abierta permite operar todos los días; salida vuelve a consulta', () => {
  assert.equal(bdpAccessReason(false,{clock_out:null}),null)
  assert.equal(canBdpOperation(null,undefined),true)
  const reason=bdpAccessReason(false,{clock_out:'2026-12-04T10:00:00Z'})
  assert.equal(reason,'clock-out')
  assert.equal(canBdpOperation(reason,'inspect'),true)
  assert.equal(canBdpOperation(reason,'print-account'),false)
})
test('master sin restricciones; error de fichaje solo consulta', () => {
  assert.equal(bdpAccessReason(true,null),null)
  assert.equal(bdpAccessReason(true,{clock_out:'2026-12-04T10:00:00Z'}),null)
  assert.equal(canBdpOperation('unavailable','inspect'),true)
  assert.equal(canBdpOperation('unavailable',undefined),false)
})

test('si al entrar falla Auth, una sesión aparente o un error temporal mantiene BDP abierto',()=>{
  assert.equal(bdpEntryAfterFailedAuth(true,true),'retry')
  assert.equal(bdpEntryAfterFailedAuth(true,false),'retry')
  assert.equal(bdpEntryAfterFailedAuth(false,true),'retry')
  assert.equal(bdpEntryAfterFailedAuth(false,false),'login')
})
