import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSanilecNativeDelivery } from './sanilec-native-delivery.ts'
import type { NativePage, NativeRow } from './native-pdf-coordinate.ts'
const row=(y:number,...items:Array<[number,string]>):NativeRow=>({y,items:items.map(([x,text])=>({x,text,w:1}))})
function fixture():NativePage[]{
  return [{width:37.208,height:52.62,rows:[
    row(1.7,[7.5,'SANILEC, S.L.']),row(2.4,[7.5,'NIF: B64993975']),row(5.2,[22,'NIF: B-09761628']),
    row(7.7,[1.7,'Nº Albarán : A/12345'],[33,'Pág.: 1']),row(8.8,[1.7,'Fecha: 30/12/2026']),
    row(10.2,[1.9,'Artículo'],[16,'Alm.'],[17.6,'Lote'],[20.7,'Cant.'],[22.6,'Series'],[27.3,'Precio'],[30.1,'Dto.'],[33.4,'Total']),
    row(11.0,[1.9,'TW1234'],[7.2,'VASO CARTON'],[16.6,'00'],[21.1,'2,00'],[27.1,'5,0000'],[33.4,'10,00']),
    row(11.6,[7.2,'(Pak 50 uds)']),
    row(48.5,[1.9,'Portes pagados'],[26.7,'Total'],[32.5,'12,10'])
  ]}]
}
test('reconcilia neto, IVA y bruto; no infiere unidad facturada',()=>{
  const d=parseSanilecNativeDelivery(fixture())
  assert.equal(d.canonical.subtotal_raw,'10.00');assert.equal(d.canonical.tax_raw,'2.10');assert.equal(d.canonical.total_raw,'12.10')
  assert.equal(d.rows[0]?.billingUnit,null);assert.equal(d.inventoryEffects,false);assert.equal(d.rows[0]?.description,'VASO CARTON (Pak 50 uds)')
})
test('rechaza documento de dos páginas',()=>assert.throws(()=>parseSanilecNativeDelivery([...fixture(),...fixture()])))
test('rechaza proveedor incorrecto',()=>{const p=fixture();p[0]!.rows[1]!.items[0]!.text='NIF: B00000000';assert.throws(()=>parseSanilecNativeDelivery(p))})
test('rechaza bruto que no cuadra',()=>{const p=fixture();p[0]!.rows.at(-1)!.items.at(-1)!.text='12,12';assert.throws(()=>parseSanilecNativeDelivery(p))})
test('rechaza una línea sin reconciliar',()=>{const p=fixture();p[0]!.rows[6]!.items.at(-1)!.text='9,00';assert.throws(()=>parseSanilecNativeDelivery(p))})
test('rechaza descuento no interpretado',()=>{const p=fixture();p[0]!.rows[6]!.items.push({x:30.2,w:1,text:'5%'});assert.throws(()=>parseSanilecNativeDelivery(p))})
test('rechaza duplicación de código en la misma hoja',()=>{const p=fixture();p[0]!.rows.splice(8,0,{...p[0]!.rows[6]!,y:12});assert.throws(()=>parseSanilecNativeDelivery(p))})
