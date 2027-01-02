import type { NativePage, NativeRow } from './native-pdf-coordinate.ts'
import { canonicalNativeLine, cents, isoDate, money, parseNumber, verifyMath, type NativeFinancialLine } from './native-financial-types.ts'
import type { CanonicalDocument } from './canonical.ts'

export const SANILEC_DELIVERY_PROFILE='sanilec_delivery_v1'
export type VerifiedSanilecDelivery={
  profile:typeof SANILEC_DELIVERY_PROFILE; supplierId:9; kind:'delivery_note';
  inventoryEffects:false; canonical:CanonicalDocument; rows:NativeFinancialLine[];
  pageCount:1; deliveryCount:1; priceBasis:'listed'
}
function cell(row:NativeRow,a=0,b=Infinity){return row.items.filter(x=>x.x>=a&&x.x<b).map(x=>x.text.trim()).filter(Boolean).join(' ')}
/** Single-page, positive Sanilec delivery note. Refuse unrecognised layout,
 *  discounts/credits or additional charges rather than assuming quantities.
 *  Tax is identified from the printed gross and all net rows at the supplier's
 *  evidenced standard rate, not compared to the net as if it were the same. */
export function parseSanilecNativeDelivery(pages:NativePage[]):VerifiedSanilecDelivery{
  if(pages.length!==1)throw Error('sanilec_delivery_page_count')
  const page=pages[0]!
  if(Math.abs(page.width-37.208)>.06||Math.abs(page.height-52.62)>.06)throw Error('sanilec_delivery_layout')
  const identity=page.rows.filter(r=>r.y<6).map(r=>cell(r)).join('').replace(/[-\s]/g,'').toUpperCase()
  if(!identity.includes('SANILEC,S.L.')||!identity.includes('B64993975')||!identity.includes('B09761628'))
    throw Error('sanilec_delivery_identity')
  let number='', date='', header=false, footer=false, gross:number|null=null
  const rows:NativeFinancialLine[]=[]
  let current:{code:string;description:string;q:number;p:number;net:number}|null=null
  const codes=new Set<string>()
  const push=()=>{
    if(!current)return
    if(!current.description.trim())throw Error('sanilec_delivery_description')
    rows.push({supplierProductCode:current.code,description:current.description.trim().replace(/\s+/g,' '),
      quantity:String(current.q),billingUnit:null,unitPrice:current.p.toFixed(4),
      netAmount:money(current.net),vatRate:'21',deliveryNoteNumber:number,deliveryNoteDate:date,
      pageIndex:0,priceBasis:'listed'})
    current=null
  }
  for(const row of page.rows){
    const t=cell(row)
    if(!t)continue
    if(row.y<6)continue
    const h=t.match(/^Nº Albarán\s*:\s*(A\/\d+)\s+Pág\.:\s*1$/)
    if(h){if(number||header)throw Error('sanilec_delivery_number');number=h[1]!;continue}
    const d=t.match(/^Fecha:\s*(\d{2}\/\d{2}\/\d{4})$/)
    if(d){if(date||header)throw Error('sanilec_delivery_date');date=isoDate(d[1]!);continue}
    if(t==='Artículo Alm. Lote Cant. Series Precio Dto. Total'){
      if(header||!number||!date)throw Error('sanilec_delivery_header')
      header=true;continue
    }
    if(!header)throw Error('sanilec_delivery_unexpected_header')
    if(row.y>=45){
      push();footer=true
      if(/^Transportista$|^Bultos\/ Kgs\.$|^Observaciones:$/.test(t))continue
      const total=t.match(/^Portes pagados Total (\d+,\d{2})$/)
      if(!total||gross!==null)throw Error('sanilec_delivery_footer')
      gross=cents(total[1]!);continue
    }
    if(footer)throw Error('sanilec_delivery_after_footer')
    const code=cell(row,0,6.5),desc=cell(row,6.5,15.5)
    const wh=cell(row,15.5,19.5),quantity=cell(row,19.5,22.4),series=cell(row,22.4,26.5)
    const price=cell(row,26.5,29.9),discount=cell(row,29.9,32),net=cell(row,32)
    if(code){
      push()
      if(!/^[A-Z]{2}\d{4}[A-Z]?$/.test(code)||codes.has(code)||wh!=='00'||!desc||!quantity||series||!price||discount||!net)
        throw Error('sanilec_delivery_row')
      const q=parseNumber(quantity),p=parseNumber(price),n=cents(net)
      if(q<=0||p<=0||n<=0)throw Error('sanilec_delivery_positive_only')
      verifyMath(q,p,n,4);codes.add(code)
      current={code,description:desc,q,p,net:n}
    }else{
      if(!current||!desc||wh||quantity||series||price||discount||net)throw Error('sanilec_delivery_unexpected_row')
      current.description+=' '+desc
    }
  }
  push()
  if(!number||!date||!header||!footer||gross==null||!rows.length||rows.length>100)throw Error('sanilec_delivery_incomplete')
  const base=rows.reduce((n,r)=>n+cents(r.netAmount),0),tax=Math.round(base*21/100)
  if(base+tax!==gross)throw Error('sanilec_delivery_tax_not_reconciled')
  return {profile:SANILEC_DELIVERY_PROFILE,supplierId:9,kind:'delivery_note',inventoryEffects:false,
    canonical:{supplier_name_raw:'SANILEC, S.L.',document_number_raw:number,document_date_raw:date,currency_raw:'EUR',
      subtotal_raw:money(base),tax_raw:money(tax),total_raw:money(gross),lines:rows.map(canonicalNativeLine)},rows,pageCount:1,deliveryCount:1,priceBasis:'listed'}
}
