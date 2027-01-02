import test from 'node:test'
import assert from 'node:assert/strict'
import { applyNativeCartaVariants, nativeCartaRowKey, type CartaNativeVariant } from './carta-native-variants.ts'
import { mergeEnteroMedioForCartaDisplay } from './carta-medio-merge.ts'
import type { DigitalMenuRow } from '../components/staff/MenuAccordion'

const row = (articulo_id:number,recipe_id:string,precio:number,hidden=false) => ({
  articulo_id,recipe_id,precio,editor_is_hidden:hidden,category_parent_name:'Tapas',
  carta_nombre:'Legacy',carta_nombre_es:'Legacy',photo_url:null,sort_order:15,tpv_factor_porcion:1
} as DigitalMenuRow)
const variants: CartaNativeVariant[] = [
  [1,'oil',2.5,null],[2,'tomato',2.6,22],[3,'ham',3.5,null]
].map(([n,id,price,alias]) => ({
  articulo_id:21,native_proportion:n as number,recipe_id:id as string,
  native_label:id as string,price_carta:price as number,title_es:id as string,
  title_ca:id as string,title_en:id as string,legacy_articulo_id:alias as number|null,photo_url:null
}))
test('three real native identities, no fictitious PLU and no alias duplicate',()=>{
  const result=applyNativeCartaVariants([row(21,'oil',2.5),row(22,'tomato',2.8),row(80,'bikini',4.8)],variants)
  assert.deepEqual(result.map(nativeCartaRowKey),['21:1','21:2','21:3','80'])
  assert.deepEqual(result.map(r=>r.precio),[2.5,2.6,3.5,4.8])
  assert.deepEqual(result.map(r=>r.recipe_id),['oil','tomato','ham','bikini'])
  assert.equal(mergeEnteroMedioForCartaDisplay(result).length,4)
  assert.ok(result.slice(0,3).every(r=>r.tpv_factor_porcion===1&&!r.carta_dual_racion_enabled))
})
test('unavailable or changed base never publishes variants',()=>{
  assert.equal(applyNativeCartaVariants([row(21,'oil',2.5,true)],variants).length,1)
  assert.equal(applyNativeCartaVariants([row(21,'other',2.5)],variants).length,1)
})
test('changed legacy alias never hidden',()=>{
  const rows=[row(21,'oil',2.5),row(22,'other',2.8)]
  assert.deepEqual(applyNativeCartaVariants(rows,variants),rows)
})
test('fallback preserves existing items when variants unavailable',()=>{
  const rows=[row(21,'oil',2.5),row(22,'tomato',2.8)]
  assert.deepEqual(applyNativeCartaVariants(rows,[]),rows)
})

test('independent visibility never resurrects the legacy alias',()=>{
  const rows=[row(21,'oil',2.5),row(22,'tomato',2.8),row(80,'bikini',4.8)]
  assert.deepEqual(applyNativeCartaVariants(rows,variants.map(v=>({...v,visible_on_carta:v.native_proportion!==2}))).map(nativeCartaRowKey),['21:1','21:3','80'])
  assert.deepEqual(applyNativeCartaVariants(rows,variants.map(v=>({...v,visible_on_carta:false}))).map(nativeCartaRowKey),['80'])
  assert.deepEqual(applyNativeCartaVariants(rows.slice(1),variants).map(nativeCartaRowKey),['80'])
})
