import {glyphCell,type NativePage} from './native-pdf-coordinate.ts'
import {cents,finishNative,isoDate,money,parseNumber,verifyMath,verifyVatBands,type NativeFinancialLine} from './native-financial-types.ts'
/** SERHS invoice form, not a physical delivery note. Printed unit price is rounded;
 * the displayed net line amount is authoritative. Dte is already reflected in it. */
export function parseSerhsNativeInvoice(pages:NativePage[]){
 if(pages.length!==1)throw Error('serhs_page_count')
 const p=pages[0]!;if(Math.abs(p.width-37.188)>.05||Math.abs(p.height-52.625)>.05)throw Error('serhs_layout')
 const rows=p.rows,full=rows.map(r=>glyphCell(r).replace(/\s/g,'')).join('\n')
 if(!full.includes('B08485005')||!full.includes('B09761628')||!full.includes('FACTURA')||!full.includes('CódigoDescripciónCantidad'))throw Error('serhs_identity')
 const num=full.match(/NºDOCUMENTO:(FV\d+\/\d+)/)?.[1];const day=full.match(/FECHA:(\d{2}\/\d{2}\/\d{4})/)?.[1]
 if(!num||!day)throw Error('serhs_header');const date=isoDate(day)
 const result:NativeFinancialLine[]=[];let footer=false,bandHeader=false,base:number|null=null,tax:number|null=null,gross:number|null=null
 const bands=new Map<number,{base:number;tax:number}>()
 for(let n=0;n<rows.length;n++){
  const r=rows[n]!, compact=glyphCell(r).replace(/\s/g,'')
  if(r.y<16)continue
  if(/^SL0,00SP0,00$/.test(compact)){footer=true;continue}
  if(!footer){
   const code=glyphCell(r,0,6.6);if(!/^\d{5,12}$/.test(code))throw Error('serhs_unrecognized_row')
   const quantity=glyphCell(r,19.5,21.3),billed=glyphCell(r,21.3,23.8),unit=glyphCell(r,23.8,26),green=glyphCell(r,26,28),discount=glyphCell(r,28,30),rate=glyphCell(r,30,32.2),net=glyphCell(r,32.2,36)
   if(!['Unidades','Cajas'].includes(billed)||parseNumber(green)!==0||parseNumber(discount)<0||![4,10,21].includes(parseNumber(rate)))throw Error('serhs_row_format')
   const nameRow=rows[++n];if(!nameRow||nameRow.y-r.y>.4||nameRow.y-r.y<.1||nameRow.items.some(t=>t.x>19.5))throw Error('serhs_name')
   const description=glyphCell(nameRow);if(!description||description.length>180)throw Error('serhs_name')
   verifyMath(parseNumber(quantity),parseNumber(unit),cents(net),2)
   result.push({supplierProductCode:code,description,quantity:String(parseNumber(quantity)),billingUnit:billed==='Cajas'?'caja':'ud',unitPrice:money(cents(unit)),netAmount:money(cents(net)),vatRate:String(parseNumber(rate)),deliveryNoteNumber:null,deliveryNoteDate:null,pageIndex:0,priceBasis:'line_net',rawDiscount:discount})
  }else if(!bandHeader) {if(!compact.includes('BaseImponible')||!compact.includes('ImporteIVA'))throw Error('serhs_footer');bandHeader=true}
  else if(compact.startsWith('IVA')){
   const b=cents(glyphCell(r,10.5,14)),rate=parseNumber(glyphCell(r,14.5,17.4).replace('%','')),v=cents(glyphCell(r,18,21)),re=parseNumber(glyphCell(r,22,24.5).replace('%','')),rei=cents(glyphCell(r,26,28.5)),total=cents(glyphCell(r,32.2,36))
   if(re!==0||rei!==0||b+v!==total||bands.has(rate))throw Error('serhs_tax');bands.set(rate,{base:b,tax:v})
  }else {base=cents(glyphCell(r,10.5,14));tax=cents(glyphCell(r,18,21));gross=cents(glyphCell(r,32.2,36));break}
 }
 if(!footer||base==null||tax==null||gross==null)throw Error('serhs_footer')
 verifyVatBands(result,bands,base,tax)
 return finishNative({profile:'serhs_financial_v1',supplierId:8,kind:'other',supplier:'SERHS Distribució i Logística, S.L.',number:num,date,rows:result,base,tax,gross,priceBasis:'line_net',pageCount:1})
}
