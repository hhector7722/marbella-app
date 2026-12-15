import test from 'node:test'
import assert from 'node:assert/strict'
import {bdpClientProductBorder,readBdpClientTableObservations} from './bdp-client-panel-observations.ts'

test('only mapped tables and exact pager notes, not recent closed-direct tickets', () => {
  assert.deepEqual(readBdpClientTableObservations([
    {mesa:502,notas_comanda:' 7 '},
    {mesa:'541',notas_comanda:'Terraza 13'},
    {mesa:543,notas_comanda:'12',numero_documento:'DIRECTO-235'},
    {mesa:8,notas_comanda:'3'},
    {mesa:555,notas_comanda:'40'},
    {mesa:556,notas_comanda:'41'},
  ]), {502:{open:true,pager:7,productCount:0,firstProductAt:null},541:{open:true,pager:null,productCount:0,firstProductAt:null},555:{open:true,pager:40,productCount:0,firstProductAt:null},556:{open:true,pager:null,productCount:0,firstProductAt:null}})
})
test('ambiguity never invents a pager',()=>{
  assert.deepEqual(readBdpClientTableObservations([{mesa:502,notas_comanda:'7'},{mesa:502,notas_comanda:'8'}]), {502:{open:true,pager:null,productCount:0,firstProductAt:null}})
  assert.deepEqual(readBdpClientTableObservations(null),{})
})

test('counts units, not pack choices, and uses the oldest remaining product for the yellow border', () => {
  const now=Date.parse('2026-12-15T19:00:00Z')
  const rows=readBdpClientTableObservations([
    {mesa:502,productos:[]},
    {mesa:503,productos:[
      {unidades:2,hora:'2026-12-15T18:50:00Z'},
      {unidades:1,nombre:'↳ Incluido',hora:'2026-12-15T05:30:00Z'},
      {unidades:-1,hora:'2026-12-15T05:30:00Z'},
    ]},
    {mesa:504,productos:[{unidades:1.5,hora:'2026-12-15T17:59:59Z'}]},
    {mesa:505,productos:[{unidades:1,hora:'2026-12-15T18:00:00Z'}]},
    {mesa:506,productos:[{unidades:1,hora:'18:00'}]},
  ])
  assert.equal(rows[502].open,true)
  assert.equal(bdpClientProductBorder(rows[502],now),undefined)
  assert.equal(rows[503].productCount,2)
  assert.equal(bdpClientProductBorder(rows[503],now),'products')
  assert.equal(rows[504].productCount,1.5)
  assert.equal(bdpClientProductBorder(rows[504],now),'overdue')
  assert.equal(bdpClientProductBorder(rows[505],now),'products')
  assert.equal(bdpClientProductBorder(rows[506],now),'products')
})
test('TPV2 may read the order observation without adopting pager state', () => {
  const row=readBdpClientTableObservations([
    {mesa:503,notas_comanda:'7',productos:[{unidades:2}]},
  ],false)[503]
  assert.equal(row.pager,null)
  assert.equal(row.productCount,2)
})
