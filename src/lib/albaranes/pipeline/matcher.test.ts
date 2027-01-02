import assert from 'node:assert/strict'
import test from 'node:test'
import { matchSupplierProduct, normalizeSupplierText, type SupplierProductMemory } from './matcher.ts'

const memory: SupplierProductMemory[] = [
  { supplierId: 7, ingredientId: 'cola', supplierProductCode: 'C12', observedName: 'COCA COLA ZERO', mappingVersionId: 'm1', trustedPresentation: true },
  { supplierId: 7, ingredientId: 'beer', supplierProductCode: null, observedName: 'ESTRELLA LATA DAMM', mappingVersionId: 'm2', trustedPresentation: true },
  { supplierId: 7, ingredientId: 'beer-alt', supplierProductCode: null, observedName: 'ESTRELLA BOTELLA DAMM', mappingVersionId: 'm3', trustedPresentation: true },
]

test('prioriza código de proveedor único incluso con OCR imperfecto', () => {
  const match = matchSupplierProduct({ supplierId: 7, productCode: 'C12', description: 'GOCA COLA ZERO', memory })
  assert.equal(match.ingredientId, 'cola')
  assert.equal(match.source, 'code')
})

test('recupera alias con un carácter OCR errado y conserva la presentación validada', () => {
  const match = matchSupplierProduct({ supplierId: 7, productCode: null, description: 'GOCA COLA ZERO', memory })
  assert.equal(match.ingredientId, 'cola')
  assert.equal(match.mappingVersionId, 'm1')
  assert.equal(match.source, 'fuzzy')
})

test('el mismo código no reutiliza una presentación con otra cantidad', () => {
  const match = matchSupplierProduct({ supplierId: 7, productCode: 'C12',
    description: 'COCA COLA ZERO CAJA 12',
    memory: [{ ...memory[0]!, observedName: 'COCA COLA ZERO CAJA 6' }] })
  assert.equal(match.ingredientId, null)
})

test('dos presentaciones verificadas con el mismo nombre quedan ambiguas', () => {
  const match = matchSupplierProduct({ supplierId: 7, productCode: 'C12',
    description: 'COCA COLA ZERO', memory: [
      { ...memory[0]!, presentationSignature: '6|caja|6|ud' },
      { ...memory[0]!, mappingVersionId: 'm4', presentationSignature: '12|caja|12|ud' },
    ] })
  assert.equal(match.source, 'ambiguous')
  assert.equal(match.ingredientId, 'cola')
  assert.equal(match.mappingVersionId, null)
})

test('la variación del código legal RPP no exige mapear otra vez', () => {
  const confirmed: SupplierProductMemory = {
    supplierId: 9, ingredientId: 'desengrasante', supplierProductCode: null,
    observedName: 'MULTIGRAS PLANCHAS Env. 6 kg. dm RPP: ENV/2023/00',
    mappingVersionId: 'version-confirmada', trustedPresentation: true,
    presentationSignature: '1|kg|1|kg',
  }
  const match = matchSupplierProduct({ supplierId: 9, productCode: null,
    description: 'MULTIGRAS PLANCHAS Env. 6 kg. dm RPP: ENV/2023/000',
    memory: [confirmed] })
  assert.equal(match.source, 'exact_name')
  assert.equal(match.mappingVersionId, 'version-confirmada')
})

test('un tamaño distinto sigue impidiendo reutilizar la presentación', () => {
  const confirmed: SupplierProductMemory = {
    supplierId: 9, ingredientId: 'desengrasante', supplierProductCode: null,
    observedName: 'MULTIGRAS PLANCHAS Env. 6 kg. dm RPP: ENV/2023/00',
    mappingVersionId: 'version-confirmada', trustedPresentation: true,
    presentationSignature: '1|kg|1|kg',
  }
  const match = matchSupplierProduct({ supplierId: 9, productCode: null,
    description: 'MULTIGRAS PLANCHAS Env. 12 kg. dm RPP: ENV/2023/000',
    memory: [confirmed] })
  assert.notEqual(match.source, 'exact_name')
})

test('normaliza cero y letra O en códigos de presentación', () => {
  assert.equal(normalizeSupplierText('1OOun'), normalizeSupplierText('100un'))
})

test('no selecciona un producto cuando dos ingredientes tienen el mismo alias', () => {
  const ambiguous = [...memory, { ...memory[0]!, ingredientId: 'another', mappingVersionId: 'm4' }]
  assert.equal(matchSupplierProduct({ supplierId: 7, productCode: 'C12', description: 'GOCA COLA ZERO', memory: ambiguous }).source, 'ambiguous')
})

test('otro proveedor no hereda identidades', () => {
  assert.equal(matchSupplierProduct({ supplierId: 8, productCode: 'C12', description: 'COCA COLA ZERO', memory }).ingredientId, null)
})

test('detecta conflicto real entre alias simple y alias con lote técnico', () => {
  const conflicting: SupplierProductMemory[] = [
    { supplierId: 1, ingredientId: 'aquarius', supplierProductCode: null,
      observedName: 'Naranja Postre', mappingVersionId: 'legacy-import', trustedPresentation: true },
    { supplierId: 1, ingredientId: 'naranja', supplierProductCode: null,
      observedName: 'A4051260915 Naranja Postre', mappingVersionId: 'confirmed', trustedPresentation: true },
  ]
  const match = matchSupplierProduct({ supplierId: 1, productCode: null,
    description: 'Naranja Postre', memory: conflicting })
  assert.equal(match.source, 'ambiguous')
  assert.equal(match.ingredientId, null)
})

test('factured format selects only a confirmed presentation of the same ingredient', () => {
  const rows = [
    {supplierId:1,ingredientId:'eggs',supplierProductCode:'A0803',observedName:'Huevos Camperos 12 uds',mappingVersionId:'unit',trustedPresentation:true,presentationSignature:'12|ud|12|ud',lineBillingUnit:'ud'},
    {supplierId:1,ingredientId:'eggs',supplierProductCode:'A0803',observedName:'Huevos Camperos 12 uds',mappingVersionId:'pack',trustedPresentation:true,presentationSignature:'12|pack|12|ud',lineBillingUnit:'pack'},
  ]
  const input={supplierId:1,productCode:'A0803',description:'Huevos Camperos 12 uds',memory:rows}
  assert.equal(matchSupplierProduct({...input,billedUnit:'PAC'}).mappingVersionId,'pack')
  assert.equal(matchSupplierProduct({...input,billedUnit:'UNI'}).mappingVersionId,'unit')
  assert.equal(matchSupplierProduct({...input,billedUnit:'KG'}).mappingVersionId,null)
  assert.equal(matchSupplierProduct({...input,billedUnit:'PAC',memory:[...rows,{...rows[1],ingredientId:'other'}]}).ingredientId,null)
})


test('la fecha de caducidad explícita no cambia la presentación del SKU',()=>{
  const remembered={supplierId:8,ingredientId:'film',supplierProductCode:'54664',observedName:'FILM TRANSP.WRAP 0,45X300m C3 CAD.: 31/08/31',mappingVersionId:'film-map',trustedPresentation:true,presentationSignature:'1|ud|1|ud'}
  const result=matchSupplierProduct({supplierId:8,productCode:'54664',description:'FILM TRANSP.WRAP 0,45X300m C3',memory:[remembered],billedUnit:'ud'})
  assert.equal(result.ingredientId,'film');assert.equal(result.source,'code')
  const mismatch=matchSupplierProduct({supplierId:8,productCode:'54664',description:'FILM TRANSP.WRAP 0,45X150m C3',memory:[remembered],billedUnit:'ud'})
  assert.notEqual(mismatch.mappingVersionId,'film-map')
})
