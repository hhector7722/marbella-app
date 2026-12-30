import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planIntake, fillMissingEvidence, type Intake, type Observation } from './engine.ts'
import type { PresentationMemory } from '../pipeline/assess.ts'

const h=(n:number)=>n.toString(16).padStart(64,'0')
const presentation:PresentationMemory={
 supplierId:1,ingredientId:'ingredient-a',supplierProductCode:'001',observedName:'ARROZ 1 KG',
 mappingVersionId:'map-a',trustedPresentation:true,presentationSignature:'1|kg|1|kg',
 status:'confirmed',conversionFactor:'1',lineBillingUnit:'kg',lineContentQty:'1',lineContentUnit:'kg',
 purchaseUnit:'kg',baseUnit:'g'
}
const observation=(number='A/001', overrides:Partial<Observation>={}):Observation=>({
 document_kind:'delivery_note',supplier_name_raw:'Proveedor SL',document_number_raw:number,
 document_date_raw:'04/12/2026',currency_raw:'EUR',subtotal_raw:'10,00',tax_raw:'1,00',total_raw:'11,00 EUR',
 lines:[{page_index:0,description_raw:'ARROZ 1 KG',supplier_product_code_raw:'001',
 quantity_raw:'2',billing_unit_raw:'kg',package_count_raw:null,units_per_package_raw:null,
 content_per_unit_raw:null,content_unit_raw:null,unit_price_raw:'5,00',net_unit_price_raw:null,
 discount_raw:null,discount_header_raw:null,other_charge_raw:null,other_charge_header_raw:null,
 line_total_raw:'10,00',tax_rate_raw:'10'}],...overrides
})
const input=(evidence:Intake['evidence']=[{hash:h(1),ordinal:1,primary:observation()}],patch:Partial<Intake>={}):Intake=>({
 supplierId:1,sourceVerified:true,policy:'delivery',expectedHashes:evidence.map(e=>e.hash),evidence,
 memory:{identities:[presentation],presentations:[presentation]},knownDocumentKeys:[],...patch
})
test('known supplier, valid arithmetic and trusted presentation produce a complete receipt plan',()=>{
 const r=planIntake(input());assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
 assert.equal(r.documents[0]?.lines[0]?.normalized?.physicalQuantity,'2000')
})
test('different document numbers in one scan become separate documents',()=>{
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:observation('A/001')},{hash:h(2),ordinal:2,primary:observation('A/002')}]))
 assert.equal(r.documents.length,2);assert.ok(r.documents.every(d=>d.status==='ready'));assert.notEqual(r.documents[0]!.documentKey,r.documents[1]!.documentKey)
})
test('two pages of one document combine without discarding the first page',()=>{
 const one=observation('A/001',{subtotal_raw:null,tax_raw:null,total_raw:null})
 const two=observation('A/001',{subtotal_raw:'25,00',tax_raw:'2,50',total_raw:'27,50',lines:[{...one.lines[0]!,quantity_raw:'3',line_total_raw:'15,00'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:one},{hash:h(2),ordinal:2,primary:two}]))
 assert.equal(r.documents.length,1);assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r));assert.equal(r.documents[0]?.lines.length,2)
})
test('manifest missing a page never yields a receipt',()=>{
 const r=planIntake(input(undefined,{expectedHashes:[h(1),h(2)]}))
 assert.equal(r.status,'retry');assert.equal(r.documents.length,0)
})
test('unknown document number never joins the preceding page',()=>{
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:observation()},{hash:h(2),ordinal:2,primary:observation('PROCESANDO…')}]))
 assert.equal(r.status,'retry');assert.equal(r.documents.length,0)
})
test('duplicate document identity produces no economic effects',()=>{
 const first=planIntake(input()).documents[0]!
 const r=planIntake(input(undefined,{knownDocumentKeys:[first.documentKey]}))
 assert.equal(r.documents[0]?.status,'duplicate');assert.equal(r.documents[0]?.lines.length,0)
})
test('duplicate-looking page from another image is held',()=>{
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:observation()},{hash:h(2),ordinal:2,primary:observation()}]))
 assert.equal(r.documents[0]?.status,'retry');assert.ok(r.documents[0]?.reasons.includes('duplicate_page_suspected'))
})
test('unknown supplier or unresolved mapping cannot create stock',()=>{
 assert.equal(planIntake(input(undefined,{sourceVerified:false})).documents[0]?.status,'retry')
 assert.equal(planIntake(input(undefined,{memory:{identities:[],presentations:[]}})).documents[0]?.status,'retry')
})
test('supplier presentation collision is not silently selected',()=>{
 const conflict={...presentation,ingredientId:'ingredient-b',mappingVersionId:'map-b'}
 const r=planIntake(input(undefined,{memory:{identities:[presentation,conflict],presentations:[presentation,conflict]}}))
 assert.equal(r.documents[0]?.status,'retry')
})
test('invoice is economic-only, never creates a physical receipt',()=>{
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:observation('F/001',{document_kind:'invoice'})}]))
 assert.equal(r.documents[0]?.status,'economic_only');assert.equal(r.documents[0]?.lines.length,0)
})
test('a document of a manual-stock supplier cannot duplicate stock',()=>{
 const r=planIntake(input(undefined,{policy:'economic_only'}))
 assert.equal(r.documents[0]?.status,'economic_only');assert.equal(r.documents[0]?.lines.length,0)
})
test('a contradictory total cannot be posted',()=>{
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:observation('A/001',{subtotal_raw:null,total_raw:'99,00'})}]))
 assert.equal(r.documents[0]?.status,'retry')
})
test('secondary observation may fill a missing quantity without overwriting existing evidence',()=>{
 const full=observation(),partial={...full,lines:[{...full.lines[0]!,quantity_raw:null}]}
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:partial,alternative:full}]))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r));assert.equal(r.documents[0]?.secondaryUsed,true)
})
test('secondary observation cannot replace conflicting values',()=>{
 const full=observation(),conflict={...full,lines:[{...full.lines[0]!,quantity_raw:'200'}]}
 assert.equal(fillMissingEvidence(full,conflict),null)
 const missing={...full,lines:[{...full.lines[0]!,quantity_raw:null}]}
 assert.equal(fillMissingEvidence(missing,{...conflict,document_number_raw:'A/002'}),null)
})
test('invalid date cannot silently become received date',()=>{
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:observation('A/001',{document_date_raw:'31/02/2026'})}]))
 assert.equal(r.documents[0]?.status,'retry')
})
test('zero-cost explicitly documented delivery stays eligible for stock',()=>{
 const o=observation('A/001',{subtotal_raw:'0',tax_raw:'0',total_raw:'0',lines:[{...observation().lines[0]!,unit_price_raw:'0',line_total_raw:'0'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:o}]))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
})

test('explicit 12 boxes and 288 bottles never become 6912 bottles',()=>{
 const pack:PresentationMemory={...presentation,observedName:'AGUA 24 UDS',lineBillingUnit:'caja',lineContentUnit:'ud',lineContentQty:'24',conversionFactor:'24',purchaseUnit:'ud',baseUnit:'ud',presentationSignature:'24|caja|24|ud'}
 const o=observation('A/001',{subtotal_raw:'0',tax_raw:'0',total_raw:'0',lines:[{...observation().lines[0]!,description_raw:'AGUA 24 UDS',quantity_raw:'288',billing_unit_raw:null,package_count_raw:'12',unit_price_raw:'0',line_total_raw:'0'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:o}],{memory:{identities:[pack],presentations:[pack]}}))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
 assert.equal(r.documents[0]?.lines[0]?.normalized?.physicalQuantity,'288')
 assert.equal(r.documents[0]?.packageAdjustments?.[0]?.to,'12')
 assert.equal(o.lines[0]?.quantity_raw,'288')
})
test('conflicting explicit package size is never overwritten',()=>{
 const pack:PresentationMemory={...presentation,observedName:'AGUA 24 UDS',lineBillingUnit:'caja',lineContentUnit:'ud',lineContentQty:'24',conversionFactor:'24',purchaseUnit:'ud',baseUnit:'ud'}
 const o=observation('A/001',{subtotal_raw:'0',tax_raw:'0',total_raw:'0',lines:[{...observation().lines[0]!,description_raw:'AGUA 24 UDS',quantity_raw:'288',billing_unit_raw:null,package_count_raw:'12',units_per_package_raw:'12',unit_price_raw:'0',line_total_raw:'0'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:o}],{memory:{identities:[pack],presentations:[pack]}}))
 assert.equal(r.documents[0]?.status,'retry')
})
test('printed quantity with its unit and multiple VAT bases reconciles',()=>{
 const o=observation('A/001',{subtotal_raw:'4,00 / 6,00',tax_raw:'0,40 + 0,60',lines:[{...observation().lines[0]!,quantity_raw:'2,000 KG'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:o}]))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
})
test('legal suffix on a second page does not create a different supplier',()=>{
 const one=observation('A/001',{supplier_name_raw:'Proveedor S.L.',subtotal_raw:null,tax_raw:null,total_raw:null})
 const two=observation('A/001',{supplier_name_raw:'Proveedor',subtotal_raw:'25,00',tax_raw:'2,50',total_raw:'27,50',lines:[{...one.lines[0]!,quantity_raw:'3',line_total_raw:'15,00'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:one},{hash:h(2),ordinal:2,primary:two}]))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
})

test('Fritz Ravich units and boxes disambiguate trusted presentations without multiplying twice',()=>{
 const unit:PresentationMemory={...presentation,ingredientId:'oreo',observedName:'OREO 66G 20U',mappingVersionId:'u',purchaseUnit:'ud',baseUnit:'ud',lineBillingUnit:'ud',lineContentUnit:'ud',lineContentQty:'1',conversionFactor:'1',presentationSignature:'1|ud|1|ud'}
 const box:PresentationMemory={...unit,mappingVersionId:'b',lineBillingUnit:'caja',lineContentQty:'20',conversionFactor:'20',presentationSignature:'20|caja|20|ud'}
 const o=observation('A/001',{subtotal_raw:'34,40',tax_raw:'3,44',total_raw:'37,84',lines:[{...observation().lines[0]!,description_raw:'OREO 66G 20U',quantity_raw:'40',billing_unit_raw:null,package_count_raw:'2',unit_price_raw:'0,860',line_total_raw:'34,40'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:o}],{memory:{identities:[unit,box],presentations:[unit,box]}}))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
 assert.equal(r.documents[0]?.lines[0]?.normalized?.physicalQuantity,'40')
 assert.equal(r.documents[0]?.lines[0]?.mappingVersionId,'u')
})
test('pack disambiguation cannot resolve two different ingredients',()=>{
 const a:PresentationMemory={...presentation,mappingVersionId:'a',observedName:'OREO 66G 20U',purchaseUnit:'ud',baseUnit:'ud',lineBillingUnit:'ud',lineContentUnit:'ud',conversionFactor:'1',lineContentQty:'1'}
 const b:PresentationMemory={...a,mappingVersionId:'b',ingredientId:'another',lineBillingUnit:'caja',lineContentQty:'20',conversionFactor:'20'}
 const o=observation('A/001',{lines:[{...observation().lines[0]!,description_raw:'OREO 66G 20U',billing_unit_raw:null,quantity_raw:'20',package_count_raw:'1',unit_price_raw:'0,50'}]})
 const r=planIntake(input([{hash:h(1),ordinal:1,primary:o}],{memory:{identities:[a,b],presentations:[a,b]}}))
 assert.equal(r.documents[0]?.status,'retry')
})
test('billing unit and equivalent decimal spellings distinguish no real conversion difference',()=>{
 const same:PresentationMemory={...presentation,mappingVersionId:'other',lineBillingUnit:'KG',lineContentQty:'1.0000',conversionFactor:'1.0000',presentationSignature:'1.0000|KG|1.0000|kg'}
 const r=planIntake(input(undefined,{memory:{identities:[presentation,same],presentations:[presentation,same]}}))
 assert.equal(r.documents[0]?.status,'ready',JSON.stringify(r))
})
test('unproven box ratio does not authorize either of the competing presentations',()=>{
 const one:PresentationMemory={...presentation,observedName:'OREO 66G 20U',mappingVersionId:'u',purchaseUnit:'ud',baseUnit:'ud',lineBillingUnit:'ud',lineContentUnit:'ud',lineContentQty:'1',conversionFactor:'1',presentationSignature:'1|ud|1|ud'}
 const box:PresentationMemory={...one,mappingVersionId:'b',lineBillingUnit:'caja',lineContentQty:'20',conversionFactor:'20',presentationSignature:'20|caja|20|ud'}
 const o=observation('A/001',{lines:[{...observation().lines[0]!,description_raw:'OREO 66G 20U',quantity_raw:'25',package_count_raw:'1',billing_unit_raw:null,unit_price_raw:'0,40'}]})
 assert.equal(planIntake(input([{hash:h(1),ordinal:1,primary:o}],{memory:{identities:[one,box],presentations:[one,box]}})).documents[0]?.status,'retry')
})
