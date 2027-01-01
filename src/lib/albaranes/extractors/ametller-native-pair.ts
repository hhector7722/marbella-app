type FacturaeLine = {description:string;quantity:string;unitPrice:string;netAmount:string;vatRate:string;deliveryNoteNumber:string;deliveryNoteDate:string}
import type { CanonicalDocument } from './canonical.ts'
export type SourceRow = FacturaeLine & {supplierProductCode: string; billingUnit: string; pageIndex: number; bruto: string}
function decimal(s:string) {if(!/^\d{1,12}(?:\.\d{1,6})?$/.test(s))throw Error('ametller_invalid_decimal');const [w,f='']=s.split('.');return BigInt(w!)*BigInt(1000000)+BigInt(f.padEnd(6,'0'))}
function cents(s:string) {const v=decimal(s);if(v%BigInt(10000))throw Error('ametller_invalid_money');return v/BigInt(10000)}
function money(c:bigint){return (c/BigInt(100)).toString()+'.'+(c%BigInt(100)).toString().padStart(2,'0')}
function abs(s:bigint){return s<BigInt(0)?-s:s}
function date(s:string){const [d,m,y]=s.split('/');const iso=y+'-'+m+'-'+d;if(!Number.isFinite(Date.parse(iso))||new Date(iso).toISOString().slice(0,10)!==iso)throw Error('ametller_date');return iso}
function key(line: FacturaeLine) {
  const name=line.description.normalize('NFKC').trim().toLocaleLowerCase('es').replace(/\s+/g,' ')
  return JSON.stringify([line.deliveryNoteNumber,line.deliveryNoteDate,name,decimal(line.quantity).toString(),decimal(line.unitPrice).toString(),decimal(line.netAmount).toString(),decimal(line.vatRate).toString()])
}

/** Parse the existing Ametller native PDF layout without using OCR. Financial
 * invoice profile only: reconcile all page group subtotals and VAT bands.
 * Unsupported layouts are rejected for fallback, not guessed.
 */
export function parseAmetllerNativeInvoice(text:string, parties:{sellerTaxId:string;buyerTaxId:string}) {
  if(text.length>2000000)throw Error('ametller_pdf_size')
  const pages=text.split('\f').filter(p=>p.trim())
  if(!pages.length||pages.length>50)throw Error('ametller_pdf_page_count')
  const rows:SourceRow[]=[]
  let note:string|null=null, deliveryDate:string|null=null, invoiceNumber:string|null=null, invoiceDate:string|null=null
  const noteAmounts=new Map<string,bigint>(), noteSummaries=new Map<string,bigint>(), vatBases=new Map<string,bigint>()
  const rowPattern=/^\s*([A-Z0-9]+)\s+(.+?)\s+(\d+\.\d{3})\s+([A-Z]+)\s+(\d+\.\d{3})\s+(\d+\.\d{2})\s+(?:(\d+(?:\.\d+)?)\s+)?(\d+\.\d{2})\s*\((\d+\.\d{2})%\)\s*$/
  let fullBase:bigint|null=null,total:bigint|null=null,tax=BigInt(0),footer=false
  const taxSeen=new Set<string>()
  for(const [pageIndex,page] of pages.entries()){
    if(!/^AMETLLER\s+ORIGEN\s+HORECA/im.test(page)||!/^FACTURA\s*$/m.test(page)
      ||!page.includes(parties.sellerTaxId)||!page.includes(parties.buyerTaxId)
      ||!/^Artículo\s+Descripción\s+Cantidad\s+Tipo Unidad\s+Precio\s+Importe\s+Dto\.\s+Neto\s+% IVA\s*$/m.test(page))
      throw Error('ametller_pdf_identity')
    const pageRef=page.match(/Página\s*:\s*(\d+)\/\s*(\d+)/)
    if(!pageRef||Number(pageRef[1])!==pageIndex+1||Number(pageRef[2])!==pages.length)throw Error('ametller_pdf_page_identity')
    const identity=page.match(/^(\d{10})\s+Fecha:\s*(\d{2}\/\d{2}\/\d{4})\s+Cif\s*\/\s*Nif\s*:/m)
    if(!identity)throw Error('ametller_invoice_header')
    if(invoiceNumber&&invoiceNumber!==identity[1])throw Error('ametller_invoice_number')
    if(invoiceDate&&invoiceDate!==date(identity[2]!))throw Error('ametller_invoice_date')
    invoiceNumber=identity[1]!;invoiceDate=date(identity[2]!)
    for(const line of page.split(/\r?\n/)){
      if(/^Imp\. Bruto\s+Descuentos\s+Bases IVA\s+% IVA\s+Cuotas IVA\s+%R\.E\.\s+Cuotas R\.E\.\s+TOTAL FACTURA\s*$/.test(line)){
        if(footer||pageIndex!==pages.length-1)throw Error('ametller_pdf_footer')
        footer=true;continue
      }
      if(footer){
        const full=line.match(/^(\d+\.\d{2}) EUR\s+(\d+\.\d{2}) EUR\s+(\d+\.\d{2})%\s+(\d+\.\d{2}) EUR$/)
        const band=line.match(/^(\d+\.\d{2}) EUR\s+(\d+\.\d{2})%\s+(\d+\.\d{2}) EUR$/)
        const final=line.match(/^(\d+\.\d{2}) EUR$/)
        if(full||band){
          if(full){if(fullBase!=null)throw Error('ametller_multiple_base');fullBase=cents(full[1]!)}
          const b=full?full[2]!:band![1]!,r=full?full[3]!:band![2]!,v=full?full[4]!:band![3]!
          const key=decimal(r).toString(),base=cents(b),vat=cents(v)
          if(taxSeen.has(key)||vatBases.get(key)!==base||abs(vat*BigInt(100000000)-base*decimal(r))>BigInt(100000000))
            throw Error('ametller_tax_mismatch')
          taxSeen.add(key);tax+=vat;continue
        }
        if(final){if(total!=null)throw Error('ametller_multiple_total');total=cents(final[1]!);continue}
        if(/^Condiciones de Pago\b/.test(line))break
        continue
      }
      const h=line.match(/Albarán:\s*([\d/]+)\s+Fecha:\s*(\d{2}\/\d{2}\/\d{4})/)
      if(h){note=h[1]!.replaceAll('/','');deliveryDate=date(h[2]!);if(noteAmounts.has(note))throw Error('ametller_duplicate_delivery_header')}
      const m=line.match(rowPattern)
      if(m){
        if(!note || !deliveryDate || m[7] || noteSummaries.has(note))throw Error('ametller_pdf_row_unverified')
        const amount=cents(m[8]!),bruto=cents(m[6]!),qty=decimal(m[3]!),unitPrice=decimal(m[5]!),rate=decimal(m[9]!)
        if(qty<=BigInt(0)||unitPrice<=BigInt(0)||abs(amount-bruto)>BigInt(1)
          ||abs(qty*unitPrice-amount*BigInt(10000000000))>BigInt(10000000000)
          ||![BigInt(4000000),BigInt(10000000),BigInt(21000000)].includes(rate))throw Error('ametller_math')
        rows.push({supplierProductCode:m[1]!,description:m[2]!,quantity:m[3]!,billingUnit:m[4]!,unitPrice:m[5]!,bruto:m[6]!,netAmount:m[8]!,vatRate:m[9]!,deliveryNoteNumber:note,deliveryNoteDate:deliveryDate,pageIndex})
        noteAmounts.set(note,(noteAmounts.get(note)??BigInt(0))+amount)
        vatBases.set(rate.toString(),(vatBases.get(rate.toString())??BigInt(0))+amount)
        continue
      }
      const summary=line.match(/^\s*\d+\.\d{3}\s+(\d+\.\d{2}) EUR\s*$/)
      if(summary){if(!note||noteSummaries.has(note)||noteAmounts.get(note)!==cents(summary[1]!))throw Error('ametller_delivery_subtotal');noteSummaries.set(note,cents(summary[1]!))}
    }
  }
  const sum=rows.reduce((s,r)=>s+cents(r.netAmount),BigInt(0))
  if(!invoiceNumber||!invoiceDate||!rows.length||rows.length>10000||!footer||fullBase!==sum||total!==sum+tax
    ||noteAmounts.size!==noteSummaries.size||vatBases.size!==taxSeen.size)
    throw Error('ametller_invoice_reconciliation')
  const canonical:CanonicalDocument={supplier_name_raw:'AMETLLER ORIGEN HORECA, S.L.',document_number_raw:invoiceNumber,document_date_raw:invoiceDate,currency_raw:'EUR',subtotal_raw:money(sum),tax_raw:money(tax),total_raw:money(total),lines:rows.map(r=>({page_index:r.pageIndex,supplier_product_code_raw:r.supplierProductCode,description_raw:r.description,quantity_raw:r.quantity,billing_unit_raw:r.billingUnit,package_count_raw:null,units_per_package_raw:null,content_per_unit_raw:null,content_unit_raw:null,unit_price_raw:r.unitPrice,discount_raw:null,discount_header_raw:null,other_charge_raw:null,other_charge_header_raw:null,net_unit_price_raw:null,line_total_raw:r.netAmount,tax_rate_raw:r.vatRate}))}
  return {kind:'monthly_invoice' as const, inventoryEffects:false as const,canonical,rows, pageCount:pages.length, deliveryCount:noteAmounts.size}
}

/** Compare the entire multiset against independent Facturae XML. */
export function pairAmetllerPdfText(text:string, evidence: { lines:FacturaeLine[]; number:string; date:string }) {
  // Parties used for the verified historical source. Production passes the
  // authorized profile separately to parseAmetllerNativeInvoice.
  const parsed=parseAmetllerNativeInvoice(text,{sellerTaxId:'B67875112',buyerTaxId:'B09761628'})
  if(!evidence.number.endsWith(parsed.canonical.document_number_raw!)||evidence.date!==parsed.canonical.document_date_raw
    ||parsed.rows.length!==evidence.lines.length)throw Error('ametller_pdf_identity')
  const tally=new Map<string,number>()
  for(const line of evidence.lines){const k=key(line);tally.set(k,(tally.get(k)??0)+1)}
  for(const row of parsed.rows){const k=key(row);const n=tally.get(k)??0;if(!n)throw Error('ametller_pdf_xml_disagree');tally.set(k,n-1)}
  if([...tally.values()].some(n=>n!==0))throw Error('ametller_pdf_xml_disagree')
  return parsed
}
