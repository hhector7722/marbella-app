import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePanabadNativeInvoice } from './panabad-native-invoice.ts'
const fixture=[
 'PANABAD S.A.U NIF.: A08649741 NIF: B09761628',
 '060621 30/1.001 30/11/2026 CEM MARBELLA (FOGO TORRAT)',
 'Artículo Descripción %IVA Unidades Precio Dto. Importe',
 'Albaran nº 30 / 100.001 de fecha 06-11-2026 Su Pedido Nº :',
 '1500001 PAN 40 uds. 4,00 1,0000 CAJA 40,0000 25,00 30,00',
 '17000001 BOLLO 10,00 2,0000 CAJA 10,0000 20,00 16,00',
 '0101',
 'Total Importe %Dto P.Pago Base Imponible %Iva Total Iva %Rec Recargo Total',
 '46,00 16,00 10,00 1,60 17,60',
 '30,00 4,00 1,20 31,20',
 'TOTAL FACTURA : 48,80',
].join('\n')
test('Panabad preserves listed price, explicit discount and exact net/tax totals',()=>{
 const d=parsePanabadNativeInvoice(fixture);assert.equal(d.kind,'monthly_invoice');assert.equal(d.inventoryEffects,false)
 assert.equal(d.rows[0]!.unitPrice,'40.0000');assert.equal(d.rows[0]!.netAmount,'30.00')
 assert.equal(d.canonical.lines[0]!.discount_raw,'25.00');assert.equal(d.canonical.lines[0]!.discount_header_raw,'Dto. %')
 assert.equal(d.canonical.total_raw,'48.80');assert.equal(d.rows[0]!.priceBasis,'line_net')
})
test('Panabad rejects conflicting price, discount, tax and supplier',()=>{
 for(const t of [fixture.replace('25,00 30,00','26,00 30,00'),fixture.replace('1,60 17,60','1,61 17,60'),fixture.replace('A08649741','A00000000'),fixture.replace('48,80','48,81')]) assert.throws(()=>parsePanabadNativeInvoice(t))
})
test('Panabad rejects an unrecognised priced row and incomplete receipt references',()=>{
 assert.throws(()=>parsePanabadNativeInvoice(fixture.replace('0101','unknown 2,00 10,00')))
 assert.throws(()=>parsePanabadNativeInvoice(fixture.replace('Albaran nº 30 / 100.001 de fecha 06-11-2026 Su Pedido Nº :','')))
})
