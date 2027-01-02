import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { eventOrderCartKey, parseEventOrderCartKey, normalizeLegacyEventProductId, eventOrderItemsToStartingPack, qtyByIdToSubmitItems, formatPlatoMarbellaItemNotes, parsePlatoMarbellaItemNotes } from './event-order-carta.ts'
import { quantityForProduct } from './event-orders-matrix.ts'

describe('notas del pedido cliente', () => {
  it('envía las notas de líneas enteras y medias sin mezclarlas', () => {
    assert.deepEqual(
      qtyByIdToSubmitItems({ '12': 2, '12:medio': 1 }, { '12': 'Sin sal', '12:medio': 'Poco hecho' }),
      [
        { product_id: '12', quantity: 2, notes: 'Sin sal' },
        { product_id: '12', quantity: 1, is_half: true, notes: 'Poco hecho' },
      ]
    )
  })

  it('recupera las notas al reabrir y no presenta el marcador legado de media ración como nota', () => {
    assert.deepEqual(
      eventOrderItemsToStartingPack([
        { product_id: '12', quantity: 2, notes: 'Sin sal' },
        { product_id: '12', quantity: 1, is_half: true, notes: 'Poco hecho' },
        { product_id: '13', quantity: 1, notes: '1/2' },
      ]),
      [
        { product_id: '12', quantity: 2, notes: 'Sin sal' },
        { product_id: '12:medio', quantity: 1, notes: 'Poco hecho' },
        { product_id: '13:medio', quantity: 1, notes: null },
      ]
    )
  })
})

describe('Plato Marbella personalizado', () => {
  const platoA = {
    entrante: 'BERENJENA A LA PARMESANA',
    principal: 'POLLO',
    guarnicion: 'PATATAS PANADERA',
  }
  const platoB = {
    entrante: 'PASTA AL PESTO',
    principal: 'ENTRAÑA',
    guarnicion: 'VERDURAS AL HORNO',
  }

  it('mantiene los tres ingredientes y las indicaciones en un formato legible por el personal', () => {
    const note = formatPlatoMarbellaItemNotes(platoA, 'Sin sal')
    assert.match(note, /Entrante: BERENJENA A LA PARMESANA/)
    assert.match(note, /Principal: POLLO/)
    assert.match(note, /Guarnición: PATATAS PANADERA/)
    assert.deepEqual(parsePlatoMarbellaItemNotes(note), { choices: platoA, note: 'Sin sal' })
    assert.equal(parsePlatoMarbellaItemNotes('Sin sal'), null)
    assert.ok(note.length <= 400)
  })

  it('no fusiona dos platos con las mismas referencias de TPV y diferentes ingredientes', () => {
    const a = formatPlatoMarbellaItemNotes(platoA)
    const b = formatPlatoMarbellaItemNotes(platoB)
    const input = [
      { product_id: '136', name: 'PLAT.MARBELLA', quantity: 1, notes: a },
      { product_id: '136', name: 'PLAT.MARBELLA', quantity: 1, notes: b },
      { product_id: '12', quantity: 2, notes: 'Sin sal' },
    ]
    assert.deepEqual(eventOrderItemsToStartingPack(input), [
      { product_id: '12', quantity: 2, notes: 'Sin sal' },
      { product_id: '136', quantity: 1, notes: a },
      { product_id: '136', quantity: 1, notes: b },
    ])
    assert.equal(quantityForProduct({ id: 'event', responsible_name: 'Cliente', items: input.map((it) => ({
      ...it,
      name: it.name ?? 'Producto',
      unit_price: 12.9,
    })) }, '136'), 2)
  })
})


describe('native BDP preparations in orders',()=>{
  it('keeps the three variants separate across save and reopening',()=>{
    const draft={'21:1':1,'21:2':2,'21:3':3,'80:medio':1}
    const items=qtyByIdToSubmitItems(draft,{'21:3':'Sin sal'})
    assert.deepEqual(items,[{product_id:'21:1',quantity:1},{product_id:'21:2',quantity:2},{product_id:'21:3',quantity:3,notes:'Sin sal'},{product_id:'80',quantity:1,is_half:true}])
    const reopened=eventOrderItemsToStartingPack(items)
    assert.deepEqual(reopened.map(x=>[x.product_id,x.quantity]),Object.entries(draft))
    assert.deepEqual(parseEventOrderCartKey('21:3'),{articuloId:21,portion:'entero',nativeProportion:3})
    assert.equal(eventOrderCartKey(21,'entero',3),'21:3')
  })
  it('only translates the verified legacy aliases, never grants ham implicitly',()=>{
    assert.equal(normalizeLegacyEventProductId('21',['21:1','21:2','21:3']),'21:1')
    assert.equal(normalizeLegacyEventProductId('22',['21:1','21:2','21:3']),'21:2')
    assert.equal(normalizeLegacyEventProductId('21',['21:3']),'21')
    assert.equal(normalizeLegacyEventProductId('80',['21:1']),'80')
  })
})
