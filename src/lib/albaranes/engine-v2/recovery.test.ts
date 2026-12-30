import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recoverIntake, corroboratedRecovery } from './recovery.ts'
import type { Intake, Observation } from './engine.ts'
import type { PresentationMemory } from '../pipeline/assess.ts'
const h='a'.repeat(64)
const p:PresentationMemory={
 supplierId:1,ingredientId:'rice',supplierProductCode:'001',observedName:'ARROZ 1 KG',mappingVersionId:'m1',
 trustedPresentation:true,presentationSignature:'1|kg|1|kg',status:'confirmed',conversionFactor:'1',
 lineBillingUnit:'kg',lineContentQty:'1',lineContentUnit:'kg',purchaseUnit:'kg',baseUnit:'g'
}
const good:Observation={document_kind:'delivery_note',supplier_name_raw:'Proveedor SL',document_number_raw:'A/123',
 document_date_raw:'04/12/2026',currency_raw:'EUR',subtotal_raw:'10,00',tax_raw:'1,00',total_raw:'11,00',
 lines:[{page_index:0,description_raw:'ARROZ 1 KG',supplier_product_code_raw:'001',quantity_raw:'2',billing_unit_raw:'kg',
 package_count_raw:null,units_per_package_raw:null,content_per_unit_raw:null,content_unit_raw:null,unit_price_raw:'5,00',
 net_unit_price_raw:null,discount_raw:null,discount_header_raw:null,other_charge_raw:null,other_charge_header_raw:null,line_total_raw:'10,00',tax_rate_raw:'10'}]}
const bad={...good,tax_raw:'0,40'}
const input=(primary:Observation):Intake=>({supplierId:1,sourceVerified:true,policy:'delivery',expectedHashes:[h],evidence:[{hash:h,ordinal:1,primary}],memory:{identities:[p],presentations:[p]},knownDocumentKeys:[]})
const run=(a:Observation,b:Observation,hash=h)=>recoverIntake(input(a),[{hash,source:'focused_mistral',observation:b}])
test('recovery reconciles misread VAT only when line amounts and gross agree',()=>{
 const r=run(bad,good)
 assert.equal(r.initial.documents[0]?.status,'retry')
 assert.equal(r.final.documents[0]?.status,'ready',JSON.stringify(r))
 assert.deepEqual(r.decisions[0]?.changes,['tax_raw'])
 assert.equal(bad.tax_raw,'0,40')
})
test('unrelated source hash cannot repair a document',()=>assert.equal(run(bad,good,'b'.repeat(64)).decisions.length,0))
test('quantity disagreement is never resolved by arithmetically plausible candidate',()=>{
 const changed={...good,lines:[{...good.lines[0]!,quantity_raw:'1',unit_price_raw:'10'}]}
 assert.equal(corroboratedRecovery(bad,changed),null)
})
test('line total and gross conflicts are not resolved by retry selection',()=>{
 assert.equal(corroboratedRecovery(bad,{...good,total_raw:'12'}),null)
 assert.equal(corroboratedRecovery(bad,{...good,lines:[{...good.lines[0]!,line_total_raw:'9'}]}),null)
})
test('supplier code conflict cannot be replaced even when description matches',()=>{
 assert.equal(corroboratedRecovery(bad,{...good,lines:[{...good.lines[0]!,supplier_product_code_raw:'002'}]}),null)
})
test('different issuer or document number cannot repair an existing document',()=>{
 assert.equal(corroboratedRecovery(bad,{...good,supplier_name_raw:'Otro SL'}),null)
 assert.equal(corroboratedRecovery(bad,{...good,document_number_raw:'A/124'}),null)
})
test('candidate cannot omit a physical line or combine repeated SKU rows',()=>{
 assert.equal(corroboratedRecovery(bad,{...good,lines:[]}),null)
 const repeated={...good,lines:[...good.lines,...good.lines]}
 assert.equal(corroboratedRecovery(repeated,repeated),null)
})
test('candidate clarifies a printed date timestamp without changing date',()=>{
 const stamp={...good,document_date_raw:'04/12/2026 10:34'}
 const r=run(stamp,good);assert.equal(r.final.documents[0]?.status,'ready',JSON.stringify(r))
 assert.ok(r.decisions[0]?.changes.includes('document_date_raw'))
})
test('pack sizes cannot be contradicted by a second reading',()=>{
 const a={...bad,lines:[{...bad.lines[0]!,units_per_package_raw:'24'}]}
 const b={...good,lines:[{...good.lines[0]!,units_per_package_raw:'12'}]}
 assert.equal(corroboratedRecovery(a,b),null)
})
test('already ready document does not change just because another model disagrees',()=>{
 const r=run(good,{...good,tax_raw:'2'})
 assert.equal(r.final.documents[0]?.status,'ready')
 assert.equal(r.decisions.length,0)
})
