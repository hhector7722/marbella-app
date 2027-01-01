import assert from 'node:assert/strict'
import test from 'node:test'
import {parseAmetllerNativeInvoice} from './ametller-native-pair.ts'
import {validateObservedDocument} from '../pipeline/validate.ts'
const parties={sellerTaxId:'SELLER123',buyerTaxId:'BUYER456'}
const sample=`AMETLLER ORIGEN HORECA, S.L.
NIF. SELLER123
Página : 1/ 1
FACTURA
0100000001 Fecha: 31/12/2026 Cif / Nif : BUYER456
Artículo Descripción Cantidad Tipo Unidad Precio Importe Dto. Neto % IVA
Albarán: 2026/01/0000001 Fecha: 30/12/2026 S/Pedido: 123
123 Artículo de prueba 2.790 KG 0.770 2.14 2.15 (4.00%)
2.790 2.15 EUR
Imp. Bruto Descuentos Bases IVA % IVA Cuotas IVA %R.E. Cuotas R.E. TOTAL FACTURA
2.15 EUR 2.15 EUR 4.00% 0.09 EUR
2.24 EUR
Condiciones de Pago Vencimiento Importe`
test('native price and Neto are distinct, and verified invoice is never a physical delivery',()=>{
 const r=parseAmetllerNativeInvoice(sample,parties)
 assert.equal(r.kind,'monthly_invoice')
 assert.equal(r.inventoryEffects,false)
 assert.equal(r.canonical.lines[0]?.unit_price_raw,'0.770')
 assert.equal(r.canonical.lines[0]?.net_unit_price_raw,null)
 assert.equal(r.canonical.lines[0]?.line_total_raw,'2.15')
 assert.deepEqual(validateObservedDocument(r.canonical,1).reasons,[])
 assert.deepEqual(validateObservedDocument(r.canonical,1).lines[0]?.reasons,[])
})
test('unverified identity, delivery, discount and aggregate amounts keep parser closed',()=>{
 for(const bad of [
   sample.replace('SELLER123','OTHER'),
   sample.replace('BUYER456','OTHER'),
   sample.replace('Página : 1/ 1','Página : 1/ 2'),
   sample.replace('Albarán:','Sin albarán:'),
   sample.replace('2.790 2.15 EUR','2.790 2.16 EUR'),
   sample.replace('0.770 2.14 2.15','0.770 2.14 5.00 2.15'),
   sample.replace('2.24 EUR','2.23 EUR'),
   sample.replace('2.15 EUR 4.00%','2.16 EUR 4.00%'),
 ])assert.throws(()=>parseAmetllerNativeInvoice(bad,parties))
})
