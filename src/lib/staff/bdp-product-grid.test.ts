import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calculateBdpGrid,calculateBdpFourByFour} from './bdp-product-grid.ts'

test('pocas referencias tienen cards mayores y caben sin scroll',()=>{
  const small=calculateBdpGrid(6,369,550)
  const dense=calculateBdpGrid(20,369,650)
  assert.equal(small.fits,true)
  assert.ok(small.photoHeight>dense.photoHeight)
  assert.ok(small.columns<dense.columns)
  assert.equal(dense.visibleCount,20)
  assert.equal(dense.fits,true)
})
test('selecciona por capacidad, sin desbordamiento ni recortar filas al calcular',()=>{
  for(const w of [320,369,390,500,672]){
    for(const h of [250,400,550,680]){
      for(const count of [1,6,9,16,21,64]){
        for(const dual of [false,true]){
          const g=calculateBdpGrid(count,w,h,dual)
          assert.ok(g.columns>=1&&g.columns<=6)
          assert.ok(g.nameSize>=11&&g.controlsHeight>=(dual?38:18)&&g.controlsHeight<=(dual?42:20)&&g.priceSize<=11&&g.dualPriceSize>=10&&g.dualPriceSize<=11)
          assert.equal(g.rowHeight,g.photoHeight+g.controlsHeight+g.controlsGap+g.infoHeight)
          assert.ok(g.photoHeight>=20&&g.controlsGap>=2)
          assert.ok(g.columns*g.rowHeight+(g.columns-1)*g.gap<=w)
          assert.equal(g.visibleCount,Math.min(count,Math.floor((h+g.gap)/(g.rowHeight+g.gap))*g.columns))
          if(g.fits)assert.ok(Math.ceil(count/g.columns)*g.rowHeight+(Math.ceil(count/g.columns)-1)*g.gap<=h)
        }
      }
    }
  }
})
test('rotación y teclado: la cuadrícula se ajusta al área disponible',()=>{
  const narrow=calculateBdpGrid(21,320,600,true)
  const wide=calculateBdpGrid(21,672,600,true)
  assert.ok(wide.visibleCount>=narrow.visibleCount)
  assert.ok(calculateBdpGrid(21,369,300).visibleCount<=calculateBdpGrid(21,369,600).visibleCount)
})

test('la acción principal conserva una ficha amplia y el precio es secundario',()=>{
  const grid=calculateBdpGrid(21,369,550,true)
  assert.ok(grid.rowHeight-grid.controlsHeight>=48)
  assert.ok(grid.controlsHeight>=38&&grid.controlsHeight<=42)
  assert.ok(grid.priceSize<=12)
})

test('19 productos: las dos filas de ración conservan altura suficiente para la fotografía',()=>{
  const g=calculateBdpGrid(19,369,650,true)
  assert.ok(g.visibleCount>0&&g.visibleCount<=19)
  assert.ok(g.photoHeight>=33)
  assert.ok(g.photoHeight>0)
  assert.ok(g.controlsHeight>=38&&g.controlsHeight<=42)
})

test('el selector tiene un espacio independiente incluso cuando es necesario hacer scroll',()=>{
  const g=calculateBdpGrid(19,369,320,true)
  assert.ok(g.visibleCount>0&&g.visibleCount<=19)
  assert.ok(g.photoHeight>=33)
  assert.equal(g.rowHeight,g.photoHeight+g.controlsHeight+g.controlsGap+g.infoHeight)
})

test('vista 4×4: las dieciséis bebidas caben, también en móvil',()=>{
  for(const [w,h] of [[310,290],[350,370],[640,580]]){
    const g=calculateBdpFourByFour(16,w,h)
    assert.equal(g.columns,4)
    assert.equal(g.visibleCount,16)
    assert.ok(4*g.rowHeight+3*g.gap<=h)
    assert.ok(g.photoHeight>=12)
  }
  assert.equal(calculateBdpFourByFour(17,350,380).visibleCount,16)
})


test('4×4 has square cards and does not stretch to fill tall viewports',()=>{
  const full=calculateBdpFourByFour(16,360,600)
  const shorter=calculateBdpFourByFour(16,360,290)
  assert.equal(full.rowHeight,Math.floor((360-3*full.gap)/4))
  assert.ok(shorter.rowHeight<full.rowHeight)
  assert.ok(4*shorter.rowHeight+3*shorter.gap<=290)
  assert.equal(shorter.rowHeight,shorter.photoHeight+shorter.infoHeight+shorter.controlsGap+shorter.controlsHeight)
})

test('Platos, Cafetería and dense sections use different square sizes without stretching',()=>{
  const dishes=calculateBdpGrid(6,672,600)
  const cafe=calculateBdpGrid(18,672,600)
  const many=calculateBdpGrid(52,672,600)
  assert.ok(dishes.rowHeight>cafe.rowHeight&&cafe.rowHeight>many.rowHeight)
  assert.ok(dishes.rowHeight<=184)
  assert.equal(cafe.rowHeight,cafe.photoHeight+cafe.infoHeight+cafe.controlsHeight+cafe.controlsGap)
})
