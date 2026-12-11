import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planIntake, type Intake, type Observation } from './engine.ts'
import { resolveTableEvidence, type TableSource } from './table-evidence.ts'
import type { PresentationMemory } from '../pipeline/assess.ts'
const h='a'.repeat(64)
const p:PresentationMemory={supplierId:11,ingredientId:'water',observedName:'SANT ANIOL PET 0,50 CC (24)',supplierProductCode:'097-003',mappingVersionId:'map',trustedPresentation:true,presentationSignature:'24|caja|24|ud',status:'confirmed',conversionFactor:'24',lineBillingUnit:'caja',lineContentQty:'24',lineContentUnit:'ud',purchaseUnit:'ud',baseUnit:'ud'}
const line:Observation['lines'][number]={page_index:0,description_raw:p.observedName,supplier_product_code_raw:'097-003',quantity_raw:'288',billing_unit_raw:null,package_count_raw:'12',units_per_package_raw:null,content_per_unit_raw:null,content_unit_raw:null,unit_price_raw:'0',net_unit_price_raw:null,discount_raw:null,discount_header_raw:null,other_charge_raw:null,other_charge_header_raw:null,line_total_raw:'0',tax_rate_raw:null}
const water:Observation={document_kind:'delivery_note',supplier_name_raw:'Prat Munne SL',document_number_raw:'7033276/26',document_date_raw:'19/10/2026',currency_raw:null,subtotal_raw:null,tax_raw:null,total_raw:null,lines:[line]}
const input=(o=water,supplierId=11):Intake=>({supplierId,sourceVerified:true,policy:'delivery',expectedHashes:[h],evidence:[{hash:h,ordinal:1,primary:o}],memory:{identities:[p],presentations:[p]},knownDocumentKeys:[]})
const source:TableSource={sha256:h,pages:[{markdown:'Prat Munne SL SANT ANIOL Nº Documento 7033276/26 NO FACTURACION NO COBRAMOS',tables:[{content:'| Cod. | Descripcion | Cajas | Ibee | Precio | Unid. | Bonif. | Dto 1 | Abon. | Dto 2 | Dto Porte | Base |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n| 097-003 | SANT ANIOL PET 0,50 CC (24) | 12 | 0,00 | 0,000 | 288 | 0 | 0,000 | 0 | 0,000 | 0,000 | 0,00 |'}]}]}
const run=(i=input(),s=source)=>resolveTableEvidence(i,planIntake(i),[s])
test('unvalued water yields a quantity-only plan, never a zero price update',()=>{
 const r=run();assert.equal(r.length,1);assert.equal(r[0]?.kind,'physical_only');assert.equal(r[0]?.physicalLines?.[0]?.physicalQuantity,'288');assert.equal(Object.hasOwn(r[0]!.physicalLines![0]!,'normalizedUnitPrice'),false)
})
test('unvalued water without source table is never normal priced ready',()=>{
 const o={...water,subtotal_raw:'0',tax_raw:'0',total_raw:'0'}
 assert.equal(planIntake(input(o)).documents[0]?.status,'retry')
})
test('wrong supplier cannot be reassigned to Sant Aniol by the OCR',()=>assert.equal(run(input(water,1)).length,0))
test('wrong source hash or no explicit no-billing statement blocks physical plan',()=>{
 assert.equal(run(input(),{...source,sha256:'b'.repeat(64)}).length,0)
 assert.equal(run(input(),{...source,pages:[{...source.pages[0]!,markdown:'Prat Munne SL SANT ANIOL Nº Documento 7033276/26'}]}).length,0)
})
test('count contradiction and already registered identity are blocked',()=>{
 assert.equal(run(input({...water,lines:[{...line,quantity_raw:'999'}]})).length,0)
 const i=input(),key=planIntake(i).documents[0]!.documentKey
 assert.equal(run({...i,knownDocumentKeys:[key]}).length,0)
})
test('a nonzero billing field does not enter the no-price path',()=>{
 const s={...source,pages:[{...source.pages[0]!,tables:[{content:source.pages[0]!.tables![0]!.content.replace('| 0,00 | 0,000 | 288','| 1,00 | 0,000 | 288')}]}]}
 assert.equal(run(input(),s).length,0)
})
const inv:Observation={...water,document_kind:'invoice',supplier_name_raw:'SERHS Distribució SL',document_number_raw:'FV826/089340',subtotal_raw:'86,39',tax_raw:'6,42',total_raw:'92,81',lines:[
 {...line,description_raw:'RAM SENCERA 1,5L C/6',supplier_product_code_raw:'05087',quantity_raw:'4,00',package_count_raw:null,billing_unit_raw:'CA',unit_price_raw:'17,57',discount_raw:'6,55',discount_header_raw:'DTO.',net_unit_price_raw:'11,02',line_total_raw:'44,09',tax_rate_raw:'4,00'},
 {...line,description_raw:'BEG.CIVADA BARISTA YOSOY 1L C6',supplier_product_code_raw:'30502',quantity_raw:'4,00',package_count_raw:null,billing_unit_raw:'CA',unit_price_raw:'16,28',discount_raw:'6,68',discount_header_raw:'DTO.',net_unit_price_raw:'9,60',line_total_raw:'38,40',tax_rate_raw:'10,00'}
]}
const invoiceTable:TableSource={sha256:h,pages:[{markdown:'SERHS Distribució SL FV826/089340',tables:[
 {content:'| CÓDIGO | DESCRIPCIÓN | CANTIDAD | PRECIO | IMPORTE |\n| --- | --- | --- | --- | --- |\n| 05087 | RAM SENCERA 1,5L C/6 | 4,00 | 17,57 | 44,09 |\n| 30502 | BEG.CIVADA BARISTA YOSOY 1L C6 | 4,00 | 16,28 | 38,40 |'},
 {content:'| BRUTO | SL | BASE | % IVA | IMP. IVA | TOTAL |\n| --- | --- | --- | --- | --- | --- |\n| 65,12 | | 38,40 | 10,00 | 3,84 | |\n| | 3,9 | 3,90 | 21,00 | 0,82 | |\n| 44,09 | | 44,09 | 4,00 | 1,76 | |\n| 109,21 | | 86,39 | | 6,42 | 92,81 |'}
]}]}
test('separate printed SERHS service charge reconciles without creating stock',()=>{
 const r=run(input(inv,8),invoiceTable);assert.equal(r[0]?.kind,'economic_only');assert.deepEqual(r[0]?.charges,[{kind:'service',net:3.9,tax:.82}]);assert.equal(r[0]?.physicalLines,undefined)
})
test('an unexplained difference is not turned into a fictional service charge',()=>{
 const s={...invoiceTable,pages:[{...invoiceTable.pages[0]!,tables:invoiceTable.pages[0]!.tables!.map(t=>({content:t.content.replace('| | 3,9 | 3,90','| | | 3,90')}))}]}
 assert.equal(run(input(inv,8),s).length,0)
})
