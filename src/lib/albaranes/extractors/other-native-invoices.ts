import {cents,finishNative,isoDate,money,parseNumber,verifyMath,verifyVatBands,type NativeFinancialLine} from './native-financial-types.ts'
function requireIdentity(t:string,seller:string){const s=t.replace(/[-\s]/g,'').toUpperCase();if(!s.includes(seller)||!s.includes('B09761628'))throw Error('native_seller_buyer_identity')}
const lines=(text:string)=>text.split(/\r?\n/).map(x=>x.trim())
const decimal=(raw:string)=>String(parseNumber(raw))
export function parseFroneriNativeInvoice(text:string){
 requireIdentity(text,'B66800079');if(text.split('\f').length!==1||!text.includes('FRONERI IBERIA S.L.U. FACTURA'))throw Error('froneri_layout')
 const rows:NativeFinancialLine[]=[];let number='',date='',note='',delivery='',totalBase:number|null=null,totalTax:number|null=null,totalGross:number|null=null,codeVat='',vat:number|null=null
 let sumGross=0,sumDiscount=0,groupGross=0,groupDiscount=0,groupStart=0,groupClosed=true; const notes=new Set<string>()
 const ls=lines(text)
 for(let i=0;i<ls.length;i++){
 const l=ls[i]!
 const h=l.match(/^(\d{2}\/\d{2}\/\d{4})\s+\d+\s+(\d{10})\s+(\d{2}P\d+)$/)
 if(h){if(number)throw Error('froneri_multiple_header');date=isoDate(h[1]!);number=h[2]!;continue}
 const d=l.match(/^Albarán Nº\s+(\w+)\s+del\s+(\d{2}\/\d{2}\/\d{4})/)
 if(d){if(!groupClosed||notes.has(d[1]!))throw Error('froneri_delivery_group');note=d[1]!;delivery=isoDate(d[2]!);notes.add(note);groupStart=rows.length;groupGross=0;groupDiscount=0;groupClosed=false;continue}
 const m=l.match(/^(\d{9})\s+(.+?)\s+(\d+,\d+)\s+(\d+)\s+CJ\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s+(\d+)\s+(\d{13,14})\s+(\d+,\d{3})$/)
 if(m){
 if(!number||!note||groupClosed||parseNumber(m[3]!)!==parseNumber(m[4]!))throw Error('froneri_quantity_format')
 const qty=parseNumber(m[4]!),unit=parseNumber(m[10]!),gross=cents(m[6]!),net=cents(m[7]!)
 const disc=ls[++i]?.match(/^Dto\. Comercial\s+(\d+\.\d{2})\s+(\d+\.\d{2})$/)
 if(!disc||Math.abs(cents(m[5]!)*qty-gross)>1||gross-cents(disc[2]!)!==net||Math.abs(Math.round(gross*parseNumber(disc[1]!)/100)-cents(disc[2]!))>1)throw Error('froneri_discount_math')
 verifyMath(qty,unit,net,3);sumGross+=gross;sumDiscount+=gross-net;groupGross+=gross;groupDiscount+=gross-net
 if(codeVat&&codeVat!==m[8]!)throw Error('froneri_multiple_tax_code');codeVat=m[8]!
 rows.push({supplierProductCode:m[1]!,description:m[2]!,quantity:decimal(m[4]!),billingUnit:'caja',unitPrice:unit.toFixed(3),netAmount:money(net),vatRate:'',deliveryNoteNumber:note,deliveryNoteDate:delivery,pageIndex:0,priceBasis:'listed',rawDiscount:disc[1],grossAmount:money(gross)})
 continue
 }
 const subtotal=l.match(/^Total Albarán Nº\s+(\w+)\s+Artic\.:\s+(\d+)\s+Total Unid\.Vta:\s+(\d+)\s+(\d+\.\d{2})\s+(\d+\.\d{2})$/)
 if(subtotal){if(groupClosed||subtotal[1]!==note||+subtotal[2]!==rows.length-groupStart||+subtotal[3]!==rows.slice(groupStart).reduce((n,r)=>n+parseNumber(r.quantity),0)||cents(subtotal[4]!)!==groupGross||cents(subtotal[5]!)!==groupGross-groupDiscount)throw Error('froneri_delivery_subtotal');groupClosed=true;continue}
 const t=l.match(/^(\d+)\s+(\d+\.\d{2})%\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s+0\.00%\s+0\.00\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s+(\d+,\d{2})$/)
 if(t){if(t[1]!==codeVat||cents(t[3]!)!==sumGross-sumDiscount||cents(t[5]!)!==sumGross||cents(t[6]!)!==sumDiscount||cents(t[3]!)!==cents(t[7]!)||cents(t[4]!)!==cents(t[8]!))throw Error('froneri_footer');vat=parseNumber(t[2]!);totalBase=cents(t[3]!);totalTax=cents(t[4]!);const g=ls[++i];if(!g||!/^\d+\.\d{2}$/.test(g))throw Error('froneri_gross');totalGross=cents(g);break}
 }
 if(!number||!date||!note||!delivery||!groupClosed||totalBase==null||totalTax==null||totalGross==null||vat==null)throw Error('froneri_document_incomplete')
 rows.forEach(r=>r.vatRate=String(vat));verifyVatBands(rows,new Map([[vat,{base:totalBase,tax:totalTax}]]),totalBase,totalTax)
 return finishNative({profile:'froneri_financial_v1',supplierId:10,kind:'monthly_invoice',supplier:'FRONERI IBERIA S.L.U.',number,date,rows,base:totalBase,tax:totalTax,gross:totalGross,priceBasis:'listed',pageCount:1})
}
export function parseAbrilNativeInvoice(text:string){
 requireIdentity(text,'B08937781');if(text.split('\f').length!==1||!text.includes('FACTURA DATA'))throw Error('abril_layout')
 const ls=lines(text),rows:NativeFinancialLine[]=[];let number='',date='',note='',delivery='',base:number|null=null,gross:number|null=null,footer=false
 const bands=new Map<number,{base:number;tax:number}>()
 for(const l of ls){
 const h=l.match(/^(A\s+\d+)\s+(\d{2}\/\d{2}\/\d{4})$/);if(h){number=h[1]!;date=isoDate(h[2]!);continue}
 const d=l.match(/^Albarà Nº:\s*(\d+)\s+amb data:\s*(\d{2}\/\d{2}\/\d{4})$/);if(d){note=d[1]!;delivery=isoDate(d[2]!);continue}
 if(l.startsWith('SUB TOTAL')){footer=true;continue}
 if(!footer&&note){const m=l.match(/^(\d{4})\s+(?:(\d+)\s+)?(-?\d+,\d{2,3})\s+(.+?)\s+(\d+)\s+(\d+,\d{2})\s+(-?\d+,\d{2})$/)
 if(!m)throw Error('abril_unrecognized_row')
 const q=parseNumber(m[3]!),u=parseNumber(m[6]!),n=cents(m[7]!);if(q<0){if(n>=0||m[2])throw Error('abril_unverified_credit');verifyMath(-q,u,-n,2)}else verifyMath(q,u,n,2)
 rows.push({supplierProductCode:m[1]!,description:m[4]!,quantity:decimal(m[3]!),billingUnit:'kg',unitPrice:money(cents(m[6]!)),netAmount:money(n),vatRate:'',deliveryNoteNumber:note,deliveryNoteDate:delivery,pageIndex:0,priceBasis:'listed'});continue}
 if(footer){const b=l.match(/^(\d+,\d{2})\s+(\d+,\d{2})\s+(\d+,\d{2})$/);if(b){const rate=parseNumber(b[2]!);if(bands.has(rate))throw Error('abril_tax_duplicate');bands.set(rate,{base:cents(b[1]!),tax:cents(b[3]!)});continue}
 const t=l.match(/^(\d+,\d{2})\s+(\d+,\d{2})$/);if(t){base=cents(t[1]!);gross=cents(t[2]!);continue}
 if(l.startsWith('PES TOTAL'))break
 }
 }
 if(!number||!date||base==null||gross==null||bands.size!==2||rows.length>16)throw Error('abril_footer')
 // Tax bands are printed without a line-level rate. Find a unique assignment
 // from the exact printed amounts. Never infer the tax from a food name.
 const entries=[...bands.entries()];const [rate0,b0]=entries[0]!,[rate1,b1]=entries[1]!
 let matches:number[]=[];for(let mask=1;mask<(1<<rows.length)-1;mask++){let sum=0;rows.forEach((r,i)=>{if(mask&(1<<i))sum+=cents(r.netAmount)});if(sum===b0.base&&base-sum===b1.base)matches.push(mask)}
 if(matches.length!==1)throw Error('abril_tax_assignment_ambiguous')
 rows.forEach((r,i)=>r.vatRate=String(matches[0]!&(1<<i)?rate0:rate1))
 const tax=b0.tax+b1.tax;verifyVatBands(rows,bands,base,tax)
 return finishNative({profile:'abril_financial_v1',supplierId:5,kind:'monthly_invoice',supplier:'ABRIL DISTRIBUCIONES CARNICAS S.L.',number,date,rows,base,tax,gross,priceBasis:'listed',pageCount:1})
}
export function parseSantAniolNativeInvoice(text:string,supplierId:number){
 requireIdentity(text,'B17831140');if(text.split('\f').length!==1||!text.includes('FACTURA'))throw Error('sant_aniol_layout')
 const ls=lines(text),rows:NativeFinancialLine[]=[];let number='',date='',note='',delivery='',base:number|null=null,gross:number|null=null,tax:number|null=null,rate:number|null=null
 for(const l of ls){
 const h=l.match(/^Número factura\s+(A\s*\/\s*\d+)$/);if(h){number=h[1]!.replace(/\s+/g,'');continue}
 const dt=l.match(/^Data factura\s+(\d{2}\/\d{2}\/\d{4})$/);if(dt){date=isoDate(dt[1]!);continue}
 const d=l.match(/^ALBARÀ\s+(\d+)\s+- data:\s+(\d{2}\/\d{2}\/\d{4})\s+-\s+(\S+)$/);if(d){note=d[1]!;delivery=isoDate(d[2]!);continue}
 const m=l.match(/^([A-Z0-9-]+)\s+(.+?CX(\d+))\s+(\d+)\s+(\d+,\d{3})\s+(\d+,\d{3})\s+(\d+,\d{2})$/)
 if(m){if(!note||parseNumber(m[4]!)*parseNumber(m[3]!)!==parseNumber(m[5]!))throw Error('sant_aniol_pack_math')
 verifyMath(parseNumber(m[5]!),parseNumber(m[6]!),cents(m[7]!),3)
 rows.push({supplierProductCode:m[1]!,description:m[2]!,quantity:decimal(m[5]!),billingUnit:'ud',unitPrice:parseNumber(m[6]!).toFixed(3),netAmount:money(cents(m[7]!)),vatRate:'',deliveryNoteNumber:note,deliveryNoteDate:delivery,pageIndex:0,priceBasis:'listed'});continue}
 const t=l.match(/^Base IVA\s+(\d+,\d{2})$/);if(t){base=cents(t[1]!);continue}
 const b=l.match(/^(\d+,\d{2})\s+(\d+,\d{2})\s+(\d+,\d{2})\s+0,00\s+0,00$/)
 if(b){if(base!==cents(b[1]!))throw Error('sant_aniol_base');rate=parseNumber(b[2]!);tax=cents(b[3]!);continue}
 const total=l.match(/^Aportació SCRAP\s+\d+,\d{4}\s+Total factura\s+(\d+,\d{2})$/);if(total){gross=cents(total[1]!);break}
 }
 if(!number||!date||base==null||tax==null||rate==null||gross==null)throw Error('sant_aniol_footer')
 rows.forEach(r=>r.vatRate=String(rate));verifyVatBands(rows,new Map([[rate,{base,tax}]]),base,tax)
 return finishNative({profile:'sant_aniol_financial_v1',supplierId,kind:'monthly_invoice',supplier:'Aigua de Sant Aniol SLU',number,date,rows,base,tax,gross,priceBasis:'listed',pageCount:1})
}

