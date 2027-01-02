import {cents,finishNative,isoDate,money,parseNumber,verifyVatBands,type NativeFinancialLine} from './native-financial-types.ts'

/** One-line Hielo Fenix monthly statement. Its displayed cost is truncated
 * and its line total includes VAT; the exact economic unit cost is the
 * independently printed subtotal divided by the explicit quantity.
 * Preserve both printed values and the billing period. Do not invent an
 * issue date or a physical delivery/bag unit from the invoice. */
export function parseHieloNativeInvoice(text:string){
 const ls=text.split(/\r?\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean)
 if(text.includes('\f')||!ls.includes('Factura Número: Client:')||!ls.includes('HIELO FENIX S.L.U.')
 ||!ls.some(l=>/^B-65203267\b/.test(l))||!ls.includes('Av. Litoral 86-96')
 ||!ls.includes('Descripció Cost Unitari Quantitat Taxes Preu'))throw Error('hielo_identity_layout')
 const one=(r:RegExp)=>{const a=ls.flatMap(l=>{const m=l.match(r);return m?[m]:[]});if(a.length!==1)throw Error('hielo_field_missing');return a[0]!}
 const invoice=one(/^(A\d{7}) Pabellon de la Mar Bella$/)[1]!
 const period=one(/^Període de Facturació del (\d{2}\/\d{2}\/\d{2}) al (\d{2}\/\d{2}\/\d{2})$/)
 const expand=(v:string)=>isoDate(v.slice(0,6)+'20'+v.slice(6))
 const start=expand(period[1]!),end=expand(period[2]!)
 const next=new Date(start+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0)
 if(!start.endsWith('-01')||next.toISOString().slice(0,10)!==end)throw Error('hielo_period')
 const idx=ls.indexOf('Descripció Cost Unitari Quantitat Taxes Preu'),bi=ls.findIndex(x=>/^Base € /.test(x))
 if(bi!==idx+2)throw Error('hielo_multiple_or_unknown_rows')
 const l=ls[idx+1]!.match(/^(Glaçons \d{2}gr) € (\d+,\d{2}) (\d+) IVA (\d+)% € (\d+,\d{2})$/)
 if(!l)throw Error('hielo_row')
 const q=parseNumber(l[3]!),printed=cents(l[2]!),taxRate=parseNumber(l[4]!),printedGross=cents(l[5]!)
 const base=cents(one(/^Base € (\d+,\d{2})$/)[1]!),subtotal=cents(one(/^Subtotal € (\d+,\d{2})$/)[1]!)
 const tax=cents(one(/^Taxes € (\d+,\d{2})$/)[1]!),gross=cents(one(/^Total € (\d+,\d{2})$/)[1]!)
 if(q<=0||!Number.isInteger(q)||base<=0||base!==subtotal||base+tax!==gross
 ||Math.abs(printedGross-gross)>1||Math.floor(base/q+1e-8)!==printed||Math.abs(tax-Math.round(base*taxRate/100))>1)
 throw Error('hielo_totals')
 const row:NativeFinancialLine={supplierProductCode:null,description:l[1]!,quantity:String(q),billingUnit:null,
  unitPrice:(base/100/q).toFixed(6),netAmount:money(base),vatRate:String(taxRate),deliveryNoteNumber:null,deliveryNoteDate:null,
  pageIndex:0,priceBasis:'line_net',printedUnitPrice:money(printed),grossAmount:money(printedGross),financialPeriodStart:start,financialPeriodEnd:end}
 verifyVatBands([row],new Map([[taxRate,{base,tax}]]),base,tax)
 return finishNative({profile:'hielo_financial_v1',supplierId:13,kind:'monthly_invoice',supplier:'HIELO FENIX S.L.U.',
  number:invoice,date:null,rows:[row],base,tax,gross,priceBasis:'line_net',pageCount:1})
}
