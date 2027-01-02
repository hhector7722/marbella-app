import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseHieloNativeInvoice} from './hielo-native-invoice.ts'
test('Hielo invoice uses independently printed pre-tax base, preserves gross/truncated unit and no issue date',()=>{
 const t=['Factura Número: Client:','A2700001 Pabellon de la Mar Bella','Av. Litoral 86-96','Període de Facturació del 01/01/27 al 31/01/27','Descripció Cost Unitari Quantitat Taxes Preu','Glaçons 60gr € 1,04 20 IVA 10% € 22,99','Base € 20,91','Subtotal € 20,91','Taxes € 2,09','Total € 23,00','HIELO FENIX S.L.U.','B-65203267 http://example.invalid'].join('\n')
 const p=parseHieloNativeInvoice(t)
 assert.equal(p.canonical.document_date_raw,null);assert.equal(p.rows[0]!.financialPeriodEnd,'2027-01-31')
 assert.equal(p.rows[0]!.printedUnitPrice,'1.04');assert.equal(p.rows[0]!.grossAmount,'22.99')
 assert.equal(p.rows[0]!.unitPrice,'1.045500');assert.equal(p.rows[0]!.billingUnit,null);assert.equal(p.inventoryEffects,false)
 for(const x of [t.replace('22,99','22,90'),t.replace('Subtotal € 20,91','Subtotal € 21,91'),t.replace('31/01/27','30/01/27'),t.replace('Av. Litoral 86-96','Otra dirección'),t.replace('1,04','1,05'),t.replace('Base €','Otro producto\nBase €')])assert.throws(()=>parseHieloNativeInvoice(x))
})
