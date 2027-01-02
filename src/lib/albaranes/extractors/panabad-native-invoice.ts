import {finishNative,isoDate,money,parseNumber,verifyVatBands,type NativeFinancialLine} from './native-financial-types.ts'
function amount(raw:string){return parseNumber(raw.replace(/\.(?=\d{3}(?:[.,]|$))/g,''))}
function euroCents(raw:string){return Math.round(amount(raw)*100)}
/** Single-page, discounted Panabad monthly invoice. Discounts are explicitly
 * printed percentages. Preserve the listed price and the net line amount. */
export function parsePanabadNativeInvoice(text:string){
 const pages=text.split('\f').filter(p=>p.trim())
 if(pages.length!==1)throw Error('panabad_page_count')
 const lines=pages[0]!.split('\n').map(l=>l.trim().replace(/\s+/g,' ')).filter(Boolean)
 const all=lines.join(' ').replace(/[-\s]/g,'').toUpperCase()
 if(!all.includes('PANABADS.A.U')||!all.includes('A08649741')||!all.includes('B09761628'))
   throw Error('panabad_identity')
 let number='',date='',note='',delivery='',header=false,footer=false,base:number|null=null,gross:number|null=null
 const rows:NativeFinancialLine[]=[];const bands=new Map<number,{base:number;tax:number}>()
 let continuationAllowed=false
 for(const line of lines){
  if(!header){
   const inv=line.match(/^\d{5,8}\s+(\d+\/\d[\d.]*)\s+(\d{2}\/\d{2}\/\d{4})\s+CEM MARBELLA\b/i)
   if(inv){if(number)throw Error('panabad_duplicate_number');number=inv[1]!;date=isoDate(inv[2]!);continue}
   if(/^Artículo Descripción %IVA Unidades Precio Dto\. Importe$/i.test(line)){if(!number)throw Error('panabad_header');header=true}
   continue
  }
  if(/^Total Importe %Dto P\.Pago Base Imponible %Iva Total Iva %Rec Recargo Total$/i.test(line)){footer=true;continue}
  if(footer){
   const total=line.match(/^TOTAL FACTURA\s*:\s*([\d.]+,\d{2})$/i)
   if(total){if(gross!==null)throw Error('panabad_multiple_total');gross=euroCents(total[1]!);break}
   const b=line.match(/^(?:([\d.]+,\d{2})\s+)?([\d.]+,\d{2})\s+(\d{1,2},\d{2})\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})$/)
   if(!b)throw Error('panabad_footer_row')
   if(b[1]){if(base!==null)throw Error('panabad_multiple_base');base=euroCents(b[1])}
   const bnet=euroCents(b[2]!),rate=amount(b[3]!),tax=euroCents(b[4]!),btot=euroCents(b[5]!)
   if(bands.has(rate)||bnet+tax!==btot)throw Error('panabad_tax_band')
   bands.set(rate,{base:bnet,tax});continue
  }
  const group=line.match(/^Albaran nº\s+(\d+)\s*\/\s*(\d[\d.]*)\s+de fecha\s+(\d{2}-\d{2}-\d{4})\s+Su Pedido Nº\s*:/i)
  if(group){note=group[1]+'/'+group[2];delivery=isoDate(group[3]!.replace(/-/g,'/'));continuationAllowed=false;continue}
  const item=line.match(/^(\d{7,8})\s+(.+?)\s+(\d{1,2},\d{2})\s+(\d+(?:,\d{1,4})?)\s+(CAJA|UD|UN|KG)\s+([\d.]+,\d{4})\s+(\d{1,3},\d{2})\s+([\d.]+,\d{2})$/i)
  if(!item){
   if(continuationAllowed&&/^\d{4,13}$/.test(line)){continuationAllowed=false;continue}
   throw Error('panabad_unrecognized_row')
  }
  if(!note||!delivery||delivery>date)throw Error('panabad_delivery_reference')
  const q=amount(item[4]!),price=amount(item[6]!),discount=amount(item[7]!),net=euroCents(item[8]!),vat=amount(item[3]!)
  if(q<=0||price<=0||discount<0||discount>100||net<0||Math.abs(q*price*(1-discount/100)*100-net)>1.00001)
   throw Error('panabad_discount_math')
  rows.push({supplierProductCode:item[1]!,description:item[2]!,quantity:String(q),billingUnit:item[5]!.toLowerCase(),
    unitPrice:price.toFixed(4),netAmount:money(net),vatRate:String(vat),deliveryNoteNumber:note,deliveryNoteDate:delivery,
    pageIndex:0,priceBasis:'line_net',rawDiscount:discount.toFixed(2),rawDiscountIsPercent:true})
  continuationAllowed=true
 }
 if(!header||!footer||!number||!date||base===null||gross===null||!rows.length)throw Error('panabad_document_incomplete')
 const tax=[...bands.values()].reduce((sum,b)=>sum+b.tax,0)
 verifyVatBands(rows,bands,base,tax)
 return finishNative({profile:'panabad_financial_v1',supplierId:2,kind:'monthly_invoice',supplier:'PANABAD S.A.U',number,date,rows,base,tax,gross,priceBasis:'line_net',pageCount:1})
}
