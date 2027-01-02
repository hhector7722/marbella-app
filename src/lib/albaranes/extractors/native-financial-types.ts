import type { CanonicalDocument } from './canonical.ts'
type CanonicalLine=CanonicalDocument['lines'][number]
export type FinancialKind='monthly_invoice'|'other'
export type NativeFinancialLine={
 supplierProductCode:string|null;description:string;quantity:string;billingUnit:string|null;
 unitPrice:string;netAmount:string;vatRate:string;deliveryNoteNumber:string|null;deliveryNoteDate:string|null;
 pageIndex:number;priceBasis:'listed'|'line_net';rawDiscount?:string|null;rawDiscountIsPercent?:boolean;grossAmount?:string|null;printedUnitPrice?:string;financialPeriodStart?:string;financialPeriodEnd?:string
}
export type VerifiedNativeFinancial={profile:string;supplierId:number;kind:FinancialKind;inventoryEffects:false;canonical:CanonicalDocument;rows:NativeFinancialLine[];pageCount:number;deliveryCount:number;priceBasis:'listed'|'line_net'}
export function canonicalNativeLine(r:NativeFinancialLine):CanonicalLine{
 return {page_index:r.pageIndex,supplier_product_code_raw:r.supplierProductCode,description_raw:r.description,quantity_raw:r.quantity,
 billing_unit_raw:r.billingUnit,package_count_raw:null,units_per_package_raw:null,content_per_unit_raw:null,content_unit_raw:null,
 unit_price_raw:r.unitPrice,discount_raw:r.rawDiscountIsPercent ? r.rawDiscount??null : null,discount_header_raw:r.rawDiscountIsPercent ? 'Dto. %' : null,other_charge_raw:null,other_charge_header_raw:null,
 net_unit_price_raw:null,line_total_raw:r.netAmount,tax_rate_raw:r.vatRate}
}
export const money=(c:number)=>(c/100).toFixed(2)
export function parseNumber(raw:string):number{
 const v=raw.trim().replace(/\s/g,'')
 if(!/^-?\d+(?:[.,]\d+)?$/.test(v))throw Error('native_number')
 const n=Number(v.replace(',','.'));if(!Number.isFinite(n)||Math.abs(n)>1e8)throw Error('native_number')
 return n
}
export function isoDate(raw:string):string{
 const m=raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(!m)throw Error('native_date');const v=m[3]+'-'+m[2]+'-'+m[1];const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)throw Error('native_date');return v
}
export const cents=(r:string)=>Math.round(parseNumber(r)*100)
export function verifyMath(q:number,p:number,net:number,precision:number):void{
 if(q<=0||p<0||net<0||Math.abs(q*p*100-net)>q*50/10**precision+1.00001)throw Error('native_line_math')
}
export function finishNative(params:{profile:string;supplierId:number;kind:FinancialKind;supplier:string;number:string;date:string|null;rows:NativeFinancialLine[];base:number;tax:number;gross:number;priceBasis:'listed'|'line_net';pageCount:number}):VerifiedNativeFinancial{
 const {rows,base,tax,gross}=params
 if(!rows.length||rows.length>10000||base+tax!==gross||rows.reduce((n,r)=>n+cents(r.netAmount),0)!==base)throw Error('native_document_reconciliation')
 return {profile:params.profile,supplierId:params.supplierId,kind:params.kind,inventoryEffects:false,canonical:{supplier_name_raw:params.supplier,document_number_raw:params.number,document_date_raw:params.date,currency_raw:'EUR',subtotal_raw:money(base),tax_raw:money(tax),total_raw:money(gross),lines:rows.map(canonicalNativeLine)},rows,pageCount:params.pageCount,deliveryCount:new Set(rows.map(r=>r.deliveryNoteNumber).filter(Boolean)).size,priceBasis:params.priceBasis}
}
export function verifyVatBands(rows:NativeFinancialLine[],bands:Map<number,{base:number;tax:number}>,base:number,tax:number):void{
 const sums=new Map<number,number>();for(const r of rows){const rate=parseNumber(r.vatRate);sums.set(rate,(sums.get(rate)??0)+cents(r.netAmount))}
 if(bands.size!==sums.size)throw Error('native_vat_bands')
 for(const [rate,net]of sums){const b=bands.get(rate);if(!b||b.base!==net||Math.abs(b.tax-Math.round(net*rate/100))>1)throw Error('native_vat_math')}
 if([...bands.values()].reduce((s,b)=>s+b.base,0)!==base||[...bands.values()].reduce((s,b)=>s+b.tax,0)!==tax)throw Error('native_vat_total')
}

