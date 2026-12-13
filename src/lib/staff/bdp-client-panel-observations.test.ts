import test from 'node:test'
import assert from 'node:assert/strict'
import {readBdpClientTableObservations} from './bdp-client-panel-observations.ts'

test('only mapped tables and exact pager notes, not recent closed-direct tickets', () => {
  assert.deepEqual(readBdpClientTableObservations([
    {mesa:502,notas_comanda:' 7 '},
    {mesa:'541',notas_comanda:'Terraza 13'},
    {mesa:543,notas_comanda:'12',numero_documento:'DIRECTO-235'},
    {mesa:8,notas_comanda:'3'},
    {mesa:555,notas_comanda:'40'},
    {mesa:556,notas_comanda:'41'},
  ]), {502:{open:true,pager:7},541:{open:true,pager:null},555:{open:true,pager:40},556:{open:true,pager:null}})
})
test('ambiguity never invents a pager',()=>{
  assert.deepEqual(readBdpClientTableObservations([{mesa:502,notas_comanda:'7'},{mesa:502,notas_comanda:'8'}]), {502:{open:true,pager:null}})
  assert.deepEqual(readBdpClientTableObservations(null),{})
})
