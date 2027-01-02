import type {NativePage,NativeRow} from './native-pdf-coordinate.ts'
import {cents,finishNative,isoDate,money,parseNumber,verifyMath,verifyVatBands,type NativeFinancialLine} from './native-financial-types.ts'
function cell(row:NativeRow,a=0,b=Infinity){return row.items.filter(x=>x.x>=a&&x.x<b).map(x=>x.text.trim()).filter(Boolean).join(' ')}
function setOnce(o:Record<string,string>,k:string,v:string){if(!v)return;if(o[k]&&o[k]!==v)throw Error('sanilec_duplicate_cell');o[k]=v}
export function parseSanilecNativeInvoice(pages:NativePage[]){
 const rows:NativeFinancialLine[]=[];let number='',date='',note='',delivery='',current:Record<string,string>|null=null,currentPage=0,base:number|null=null,tax:number|null=null,gross:number|null=null,taxRate:number|null=null
 const push=()=>{
  if(!current)return
  const c=current;current=null
  if(!c.quantity&&!c.price&&!c.net){
   if(/^Retirar para su postior abono\b/i.test(c.description??'')
      || /^Entrega de género pendiente correspondiente a n\/tro Alb\.\s*A\/\s*\d+\s+/i.test(c.description??''))return
   throw Error('sanilec_unpriced_row')
  }
  if(!c.quantity||!c.price||!c.net||!c.code||!c.description||!note)throw Error('sanilec_row_incomplete')
  const q=parseNumber(c.quantity),price=parseNumber(c.price),net=cents(c.net)
  if(q<0){if(!/^Abono del siguiente género/i.test(c.description)||net>=0)throw Error('sanilec_unverified_credit');verifyMath(-q,price,-net,4)}
  else verifyMath(q,price,net,4)
  // Billing format is not labelled in this invoice. The separately printed
  // series/pack data is preserved, not silently turned into a quantity.
  rows.push({supplierProductCode:c.code,description:c.description,quantity:String(q),billingUnit:null,unitPrice:price.toFixed(4),netAmount:money(net),vatRate:'',deliveryNoteNumber:note,deliveryNoteDate:delivery,pageIndex:currentPage,priceBasis:'listed',rawDiscount:c.discount||null})
 }
 for(const [idx,page] of pages.entries()){
 const full=page.rows.map(r=>cell(r)).join('\n').replace(/[-\s]/g,'').toUpperCase()
 if(!full.includes('B64993975')||!full.includes('B09761628')||!full.includes('NºFACTURA:'))throw Error('sanilec_identity')
 if(Math.abs(page.width-37.188)>.06||Math.abs(page.height-52.625)>.06)throw Error('sanilec_layout')
 let header=false
 for(const r of page.rows){
 const text=cell(r)
 const h=text.match(/^Nº Factura\s*:\s*(A\/\d+)/)
 if(h){if(number&&number!==h[1])throw Error('sanilec_invoice_mismatch');number=h[1]!;continue}
 const d=text.match(/^Fecha:\s*(\d{2}\/\d{2}\/\d{4})/)
 if(d){const v=isoDate(d[1]!);if(date&&date!==v)throw Error('sanilec_date_mismatch');date=v;continue}
 if(text.startsWith('Artículo')&&text.includes('Cantidad')&&text.includes('Precio')){header=true;continue}
 if(!header)continue
 if(r.y>=39){push()
 const b=text.match(/^(\d+,\d{2})\s+(\d+,\d{2})%\s+(\d+,\d{2})\s+\d+,\d{2}%$/)
 if(b){if(base!=null)throw Error('sanilec_multiple_tax');base=cents(b[1]!);taxRate=parseNumber(b[2]!);tax=cents(b[3]!)}
 if(text.startsWith('Total ')&&/\d+,\d{2}$/.test(text))gross=cents(text.match(/(\d+,\d{2})$/)![1]!)
 // The final amount lives directly above the Total label in this layout.
 const x=cell(r,29.9,36.5);if(r.y>45&&r.y<47&&/^\d+,\d{2}$/.test(x))gross=cents(x)
 continue}
 if(r.y>37.8){push();continue}
 const a=cell(r,4.7,20.5),code=cell(r,0,4.7)
 const group=a.match(/^ALBARAN:(2026|\d{4})-(A\/\d+)\s+(\d{2}\/\d{2}\/\d{4})$/)
 if(group){push();note=group[2]!;delivery=isoDate(group[3]!);continue}
 if(code){push();if(!/^[A-Z]{2}\d{4}[A-Z]?$/.test(code)||!note)throw Error('sanilec_code');current={code,description:a};currentPage=idx}
 else if(current&&a)current.description=(current.description+' '+a).trim()
 else if(!current&&(a||cell(r,23.2,36.5)))throw Error('sanilec_unrecognized_row')
 if(current){setOnce(current,'quantity',cell(r,23.2,25.8));setOnce(current,'price',cell(r,25.8,29.9));setOnce(current,'discount',cell(r,29.9,31.3));setOnce(current,'net',cell(r,31.3,36.5))}
 }
 push()
 }
 if(!number||!date||base==null||taxRate==null||tax==null||gross==null)throw Error('sanilec_footer')
 rows.forEach(r=>r.vatRate=String(taxRate));verifyVatBands(rows,new Map([[taxRate,{base,tax}]]),base,tax)
 return finishNative({profile:'sanilec_financial_v1',supplierId:9,kind:'monthly_invoice',supplier:'SANILEC, S.L.',number,date,rows,base,tax,gross,priceBasis:'listed',pageCount:pages.length})
}

