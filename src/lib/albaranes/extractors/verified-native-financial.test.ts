import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseFroneriNativeInvoice,parseAbrilNativeInvoice,parseSantAniolNativeInvoice} from './other-native-invoices.ts'
import {parseSerhsNativeInvoice} from './serhs-native-invoice.ts'
import {parseSanilecNativeInvoice} from './sanilec-native-invoice.ts'
import type {NativePage,NativeRow} from './native-pdf-coordinate.ts'
const row=(y:number,items:Array<[number,string]>):NativeRow=>({y,items:items.map(([x,text])=>({x,y,w:1,text}))})
test('SERHS reconciles the already-net rounded unit value and retains informational discount without posting stock',()=>{
 const p:NativePage={width:37.188,height:52.625,rows:[
 row(1,[[1,'ESB08485005 B09761628 FACTURA']]),row(2,[[1,'Nº DOCUMENTO:FV827/123']]),row(3,[[1,'FECHA:01/01/2027']]),row(15,[[1,'Código Descripción Cantidad']]),
 row(16.57,[[3,'00001'],[20,'8'],[21.5,'Cajas'],[24,'11,02'],[27,'0'],[29,'52,38'],[31,'4,00'],[33,'88,18']]),
 row(16.83,[[3,'PRODUCTO 1,5L C/6']]),row(18,[[2,'SL 0,00 SP 0,00']]),
 row(20,[[1,'Impuesto Base Imponible % IVA Importe IVA']]),row(21,[[8.9,'IVA'],[12,'88,18'],[15.4,'4,00%'],[19,'3,53'],[22.8,'0.00%'],[27,'0,00'],[33,'91,71']]),row(22,[[12,'88,18'],[19,'3,53'],[33,'91,71']])]
 }
 const d=parseSerhsNativeInvoice([p]);assert.equal(d.kind,'other');assert.equal(d.inventoryEffects,false);assert.equal(d.rows[0]!.netAmount,'88.18');assert.equal(d.rows[0]!.rawDiscount,'52,38');assert.equal(d.canonical.lines[0]!.discount_raw,null);assert.throws(()=>parseSerhsNativeInvoice([{...p,rows:p.rows.map(r=>r.y===16.57?row(r.y,[[3,'00001'],[20,'8'],[21.5,'Cajas'],[24,'11,02'],[27,'0'],[29,'52,38'],[31,'4,00'],[33,'100,00']]):r)}]))
})
test('Froneri reads carton quantities and explicit net prices across years, rejects discordant discount',()=>{
 const text=['FRONERI IBERIA S.L.U. FACTURA B66800079 B09761628','01/01/2027 8436575290010 0000000001 27P0001','Albarán Nº 27P0001 del 01/01/2027 (Rep. 59 | Vend. 26)','031000001 PRODUCTO 20x70ml 1,0 1 CJ 27.00 27.00 21.60 3 8436615684793 21,600','Dto. Comercial 20.00 5.40','Total Albarán Nº 27P0001 Artic.: 1 Total Unid.Vta: 1 27.00 21.60','3 10.00% 21.60 2.16 0.00% 0.00 27.00 5.40 21.60 2,16','23.76'].join('\n')
 const p=parseFroneriNativeInvoice(text);assert.equal(p.rows[0]!.quantity,'1');assert.equal(p.rows[0]!.unitPrice,'21.600');assert.equal(p.canonical.total_raw,'23.76');assert.throws(()=>parseFroneriNativeInvoice(text.replace('5.40','5.41')))
})
test('Sant Aniol verifies case count and exact bottle quantity',()=>{
 const t=['FACTURA B17831140 B09761628','Número factura A / 1','Data factura 01/01/2027','ALBARÀ 1 - data: 01/01/2027 - REF','PN2155CT-1 0,5L PET NATURAL CX24 2 48,000 0,274 13,15','Base IVA 13,15','13,15 10,00 1,32 0,00 0,00','Aportació SCRAP 0,1234 Total factura 14,47'].join('\n')
 const p=parseSantAniolNativeInvoice(t,11);assert.equal(p.rows[0]!.quantity,'48');assert.equal(p.rows[0]!.billingUnit,'ud');assert.throws(()=>parseSantAniolNativeInvoice(t.replace('48,000','47,000'),11))
})
test('Abril uses unique exact tax-band assignment, not a guessed category',()=>{
 const t=['FACTURA DATA B08937781 B09761628','A 1 01/01/2027','Albarà Nº: 1 amb data: 01/01/2027','1001 2,00 UNO 123 10,00 20,00','1002 1 3,00 DOS 456 10,00 30,00','SUB TOTAL','20,00 10,00 2,00','50,00 53,20','30,00 4,00 1,20','PES TOTAL'].join('\n')
 const p=parseAbrilNativeInvoice(t);assert.equal(p.rows[0]!.vatRate,'10');assert.equal(p.rows[1]!.vatRate,'4');assert.throws(()=>parseAbrilNativeInvoice(t.replace('30,00 4,00 1,20','29,99 4,00 1,20')))
})
test('Sanilec preserves a genuine credit and never treats it as inventory',()=>{
 const p:NativePage={width:37.188,height:52.625,rows:[
 row(1,[[1,'SANILEC B64993975 B09761628']]),row(3,[[1,'Nº Factura : A/1']]),row(4,[[1,'Fecha: 01/01/2027']]),row(13.17,[[2,'Artículo'],[24,'Cantidad'],[28,'Precio']]),
 row(14.16,[[5.47,'ALBARAN:2027-A/1 01/01/2027']]),row(15.08,[[2,'TW0001'],[5.47,'ITEM PAQUETE'],[24,'2'],[27,'3,0000'],[33,'6,00']]),
 row(17.16,[[5.47,'ALBARAN:2027-A/2 01/01/2027']]),row(18.08,[[2,'TW0001'],[5.47,'Abono del siguiente género'],[24,'-1'],[27,'3,0000'],[33,'-3,00']]),
 row(41.90,[[5.47,'3,00 21,00% 0,63 5,20%']]),row(46.09,[[30,'3,63']])]}
 const d=parseSanilecNativeInvoice([p]);assert.equal(d.rows.length,2);assert.equal(d.rows[1]!.quantity,'-1');assert.equal(d.inventoryEffects,false);assert.equal(d.canonical.total_raw,'3.63')
})

test('Sanilec retains physical delivery reference without counting an explicitly unpriced pending-delivery line as another invoice row',()=>{
 const p:NativePage={width:37.188,height:52.625,rows:[
 row(1,[[1,'SANILEC B64993975 B09761628']]),row(3,[[1,'Nº Factura : A/1']]),row(4,[[1,'Fecha: 01/01/2027']]),row(13.17,[[2,'Artículo'],[24,'Cantidad'],[28,'Precio']]),
 row(14.16,[[5.47,'ALBARAN:2027-A/1 01/01/2027']]),row(15.08,[[2,'TW0001'],[5.47,'ITEM PAQUETE'],[24,'2'],[27,'3,0000'],[33,'6,00']]),
 row(17.16,[[5.47,'ALBARAN:2027-A/2 01/01/2027']]),row(18.08,[[2,'TW0001'],[5.47,'Entrega de género pendiente correspondiente a n/tro Alb. A/ 1 ITEM PAQUETE']]),
 row(41.90,[[5.47,'6,00 21,00% 1,26 5,20%']]),row(46.09,[[30,'7,26']])]}
 const d=parseSanilecNativeInvoice([p]);assert.equal(d.rows.length,1);assert.equal(d.canonical.total_raw,'7.26');assert.equal(d.inventoryEffects,false)
 assert.throws(()=>parseSanilecNativeInvoice([{...p,rows:p.rows.map(r=>r.y===18.08?row(r.y,[[2,'TW0001'],[5.47,'otro producto sin precio']]):r)}]))
})

test('Abril retains signed weight credit with exact arithmetic, not stock',()=>{
 const t=['FACTURA DATA B08937781 B09761628','A 1 01/01/2027','Albarà Nº: 1 amb data: 01/01/2027','1001 -1,10 PRODUCTO 123 13,52 -14,87','1002 1 3,00 DOS 456 10,00 30,00','SUB TOTAL','-14,87 10,00 -1,49','15,13 14,84','30,00 4,00 1,20','PES TOTAL'].join('\n')
 // A positive overall tax band is normal; test the genuine negative row
 // alongside a separate positive food line in that same band.
 const valid=t.replace('-14,87 10,00 -1,49','5,13 10,00 0,51').replace('15,13 14,84','35,13 36,84').replace('1002 1 3,00','1003 2,00 OTRO 124 10,00 20,00\n1002 1 3,00')
 const p=parseAbrilNativeInvoice(valid);assert.equal(p.rows[0]!.quantity,'-1.1');assert.equal(p.rows[0]!.netAmount,'-14.87');assert.equal(p.inventoryEffects,false)
 assert.throws(()=>parseAbrilNativeInvoice(valid.replace('-14,87','14,87')))
 assert.throws(()=>parseAbrilNativeInvoice(valid.replace('-14,87','-14,60')))
})
