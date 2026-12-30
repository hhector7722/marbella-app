import { createHash } from 'node:crypto'
import type { CanonicalDocument } from '../extractors/canonical.ts'
import { assessDocument, type PresentationMemory, type VerifiedSkuRule } from '../pipeline/assess.ts'
import type { SupplierProductMemory } from '../pipeline/matcher.ts'
import { parseObservedDecimal, validateObservedDocument } from '../pipeline/validate.ts'
import { assessWithPresentationEvidence } from './presentation-evidence.ts'

/** Independent document-level planner. Never writes stock, prices or receipts. */
export const ENGINE_VERSION = 'delivery-engine-v2-shadow-2'
export type Kind = 'delivery_note' | 'invoice' | 'other' | 'uncertain'
export type Observation = CanonicalDocument & { document_kind: Kind }
export type Evidence = { hash: string; ordinal: number; primary: Observation | null; alternative?: Observation | null }
export type Memory = { identities: SupplierProductMemory[]; presentations: PresentationMemory[]; verifiedSkuRules?: VerifiedSkuRule[] }
export type Intake = {
  supplierId: number
  sourceVerified: boolean
  policy: 'delivery' | 'economic_only'
  expectedHashes: string[]
  evidence: Evidence[]
  memory: Memory
  knownDocumentKeys: string[]
}
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const present = (x: string | null | undefined): x is string => typeof x === 'string' && x.trim().length > 0
const nameKey = (x: string | null | undefined) => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim()
const numberKey = (x: string | null | undefined) => {
  const s = nameKey(x).replaceAll(' ','')
  return s.length >= 2 && !['PROCESANDO','DESCONOCIDO','PENDIENTE','UNKNOWN','SINNUMERO','SN'].includes(s) && /\d/.test(s) ? s : ''
}
const stripMoney = (x: string | null): string | null => present(x) ? x.replace(/\bEUR(?:OS?)?\b/gi,'').replace(/€/g,'').trim() || null : null
const near = (a:number,b:number) => Math.abs(a-b) <= 0.030000001
function dateKey(x:string|null|undefined): string | null {
  if (!present(x)) return null
  let y:number,m:number,d:number
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x.trim())
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(x.trim())
  if (iso) { y=Number(iso[1]);m=Number(iso[2]);d=Number(iso[3]) }
  else if (local) {d=Number(local[1]);m=Number(local[2]);y=Number(local[3]);if(y<100)y+=2000}
  else return null
  if (y<2000||y>2100||m<1||m>12||d<1||d>31) return null
  const dt=new Date(Date.UTC(y,m-1,d))
  return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt.toISOString().slice(0,10):null
}
const kinds = new Set<Kind>(['delivery_note','invoice','other','uncertain'])
const lineFields = ['quantity_raw','billing_unit_raw','package_count_raw','units_per_package_raw','content_per_unit_raw','content_unit_raw','unit_price_raw','net_unit_price_raw','discount_raw','discount_header_raw','other_charge_raw','other_charge_header_raw','line_total_raw','tax_rate_raw','supplier_product_code_raw'] as const
const headerFields = ['supplier_name_raw','document_number_raw','document_date_raw','currency_raw','subtotal_raw','tax_raw','total_raw'] as const
function equivalent(a:string,b:string,field:string):boolean {
  if(field==='document_number_raw')return numberKey(a)===numberKey(b)
  if(field==='document_date_raw')return !!dateKey(a)&&dateKey(a)===dateKey(b)
  if(/quantity|price|total|subtotal|tax_raw|tax_rate|count|per_unit|per_package|discount_raw|other_charge_raw/.test(field)){
    const x=parseObservedDecimal(stripMoney(a)?.replace('%','')??null),y=parseObservedDecimal(stripMoney(b)?.replace('%','')??null)
    if(x!=null&&y!=null)return Math.abs(x-y)<1e-8
  }
  return nameKey(a)===nameKey(b)
}
/** Secondary evidence may fill blanks, but must never override a contradiction. */
export function fillMissingEvidence(primary:Observation, secondary:Observation):Observation|null{
  if(primary.document_kind!==secondary.document_kind||!numberKey(primary.document_number_raw)
    ||numberKey(primary.document_number_raw)!==numberKey(secondary.document_number_raw)
    ||primary.lines.length!==secondary.lines.length)return null
  const out:Observation={...primary,lines:primary.lines.map(x=>({...x}))}
  for(const field of headerFields){
    const a=primary[field],b=secondary[field]
    if(present(a)&&present(b)&&!equivalent(a,b,field))return null
    if(!present(a)&&present(b))out[field]=b
  }
  const key=(l:CanonicalDocument['lines'][number])=>nameKey(l.description_raw)
  const byName=new Map<string,CanonicalDocument['lines'][number]>()
  for(const row of secondary.lines){const k=key(row);if(!k||byName.has(k))return null;byName.set(k,row)}
  const used=new Set<string>()
  for(const row of out.lines){
    const k=key(row),other=byName.get(k)
    if(!other||used.has(k))return null
    used.add(k)
    for(const field of lineFields){
      const a=row[field],b=other[field]
      if(present(a)&&present(b)&&!equivalent(a,b,field))return null
      if(!present(a)&&present(b))row[field]=b
    }
  }
  return out
}
function supplierHeaderKey(x:string|null|undefined):string{
  return nameKey(x).replace(/\s+(?:S L U|S A U|S L|S A|SLU|SAU|SL|SA)$/,'').trim()
}
const unitKey=(x:string|null|undefined)=>{
  const k=nameKey(x)
  if(['UD','UDS','U','UN','UNI','UNIDAD','UNIDADES'].includes(k))return 'ud'
  if(['KG','K','KILO','KILOS','QUILO','QUILOS'].includes(k))return 'kg'
  if(['L','LT','LTS','LITRO','LITROS'].includes(k))return 'l'
  if(['G','GR','GRAMO','GRAMOS'].includes(k))return 'g'
  if(['CJ','CA','CAJA','CAJAS','BOX'].includes(k))return 'caja'
  if(['PACK','PAK','PAC','PAQUETE','PAQUETES'].includes(k))return 'pack'
  if(['BULTO','BULTOS','BU'].includes(k))return 'bulto'
  return k.toLowerCase()
}
function numericList(raw:string|null):string|null{
  const value=stripMoney(raw)
  if(!value||!/[+/]/.test(value))return value
  const tokens=value.split(/[+/]/).map(s=>s.trim())
  if(tokens.length<2||tokens.some(s=>!/^\d+(?:[.,]\d{1,2})?$/.test(s)))return value
  const cents=tokens.map(s=>Math.round(Number(s.replace(',','.'))*100))
  if(cents.some(n=>!Number.isSafeInteger(n)))return value
  return (cents.reduce((a,b)=>a+b,0)/100).toFixed(2)
}
function cleaned(observation:Observation):CanonicalDocument{
  const {document_kind: _kind,...doc}=observation
  return {...doc,subtotal_raw:numericList(doc.subtotal_raw),tax_raw:numericList(doc.tax_raw),total_raw:stripMoney(doc.total_raw),
    lines:doc.lines.map(l=>{
      const row={...l,unit_price_raw:stripMoney(l.unit_price_raw),net_unit_price_raw:stripMoney(l.net_unit_price_raw),line_total_raw:stripMoney(l.line_total_raw)}
      // A quantity followed by its explicitly printed unit is not a second quantity.
      const suffix=/^(\d+(?:[.,]\d+)?)\s+([A-Za-z]+)$/.exec(row.quantity_raw??'')
      if(suffix&&['ud','kg','g','l','caja','pack','bulto','bol'].includes(unitKey(suffix[2]))&&(!present(row.billing_unit_raw)||unitKey(row.billing_unit_raw)===unitKey(suffix[2]))){
        row.quantity_raw=suffix[1]!;row.billing_unit_raw=row.billing_unit_raw??suffix[2]!
      }
      // Printed expression "2 x 5 KG 10": the last number must equal
      // the explicit multiplication and the price must reconcile with it.
      const compound=/^(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*([A-Za-z]+)\s+(\d+(?:[.,]\d+)?)$/i.exec(row.quantity_raw??'')
      if(compound){
        const count=Number(compound[1]),content=parseObservedDecimal(compound[2]!),q=parseObservedDecimal(compound[4]!),u=unitKey(compound[3])
        const price=parseObservedDecimal(row.unit_price_raw),total=parseObservedDecimal(row.line_total_raw)
        if(content!=null&&q!=null&&q>0&&Math.abs(count*content-q)<1e-8&&['kg','g','l','ud'].includes(u)&&price!=null&&total!=null
          &&Math.abs(q*price-total)<=Math.max(.03,q*.005+.01)
          &&(!present(row.billing_unit_raw)||unitKey(row.billing_unit_raw)===u)){
          row.quantity_raw=compound[4]!;row.billing_unit_raw=compound[3]!
        }
      }
      return row
    })}
}
/** Reconcile two explicitly printed counts against a verified pack. Do not
 * multiply a physical unit count a second time. Original evidence is retained
 * in the immutable observation; only the calculation copy is modified. */
function resolvePackageBasis(doc:CanonicalDocument,input:Intake){
  const first=assessWithPresentationEvidence(doc,input.supplierId,input.memory)
  const issues:string[]=[]
  const adjustments:Array<{rowIndex:number;from:string;to:string;reason:string}>=[]
  const lines=doc.lines.map(x=>({...x}))
  for(const a of first.lines){
    const l=lines[a.rowIndex]!
    const p=input.memory.presentations.find(x=>x.mappingVersionId===a.mappingVersionId&&x.ingredientId===a.ingredientId)
    if(!p||!p.trustedPresentation)continue
    const count=parseObservedDecimal(l.package_count_raw),qty=parseObservedDecimal(l.quantity_raw)
    const content=Number(p.lineContentQty),billing=unitKey(p.lineBillingUnit),observedUnit=unitKey(l.billing_unit_raw)
    const verifiedContentUnit=unitKey(p.lineContentUnit)
    if(!['caja','pack','bulto'].includes(billing)||!Number.isFinite(content)||content<=1||count==null||count<=0||qty==null||qty<=0)continue
    if(Math.abs(qty-count)<1e-8){
      if(observedUnit&&observedUnit!==billing)issues.push('package_count_billing_unit_conflict')
      continue
    }
    const units=parseObservedDecimal(l.units_per_package_raw),rawContent=parseObservedDecimal(l.content_per_unit_raw)
    if((units!=null&&verifiedContentUnit==='ud'&&Math.abs(units-content)>1e-8)
      ||(rawContent!=null&&unitKey(l.content_unit_raw)===verifiedContentUnit&&Math.abs(rawContent-content)>1e-8)){
      issues.push('package_content_conflicts_with_verified_mapping');continue
    }
    if(Math.abs(qty-count*content)>1e-8||!['ud','kg','g','l','ml','cl'].includes(verifiedContentUnit)
      ||(observedUnit&&observedUnit!==verifiedContentUnit)){
      issues.push('package_quantity_basis_unresolved');continue
    }
    const total=parseObservedDecimal(l.line_total_raw),price=parseObservedDecimal(l.unit_price_raw)
    const extra=[l.discount_raw,l.other_charge_raw].some(v=>present(v)&&parseObservedDecimal(v)!==0)
    if(total==null||price==null||total<0||price<0||extra||present(l.net_unit_price_raw)
      ||(!near(qty*price,total)&&!near(count*price,total))){
      issues.push('package_price_basis_unresolved');continue
    }
    const effective=Number((total/count).toFixed(4))
    if(!near(count*effective,total)){issues.push('package_price_precision_unresolved');continue}
    adjustments.push({rowIndex:a.rowIndex,from:l.quantity_raw!,to:String(count),reason:'explicit_package_count_matches_verified_content'})
    l.quantity_raw=String(count);l.billing_unit_raw=p.lineBillingUnit;l.unit_price_raw=effective.toFixed(4)
    // Keep the explicit package count but avoid reapplying a content multiplier
    // to the already-normalized billed quantity.
    l.units_per_package_raw=null;l.content_per_unit_raw=null;l.content_unit_raw=null
  }
  return {canonical:{...doc,lines},issues:uniq(issues),adjustments}
}
export type DocumentPlan = {
  documentKey: string
  kind: Kind
  number: string
  date: string|null
  sourceHashes: string[]
  status: 'ready'|'economic_only'|'duplicate'|'retry'|'ignored'
  reasons: string[]
  lines: ReturnType<typeof assessDocument>['lines']
  canonical: CanonicalDocument|null
  evidenceHash: string
  secondaryUsed: boolean
  packageAdjustments?: Array<{rowIndex:number;from:string;to:string;reason:string}>
}
export type BatchPlan = { version:string; status:'planned'|'retry'; reasons:string[]; documents:DocumentPlan[] }
const uniq = (x:string[])=>[...new Set(x)]
function planGroup(input:Intake,parts:Array<{e:Evidence;o:Observation;secondaryUsed:boolean}>):DocumentPlan{
  const first=parts[0]!.o, number=numberKey(first.document_number_raw),kind=first.document_kind
  const key=hash([input.supplierId,kind,number])
  const reasons:string[]=[]
  const dates=uniq(parts.map(p=>dateKey(p.o.document_date_raw)).filter((x):x is string=>x!==null))
  if(dates.length>1)reasons.push('conflicting_document_dates')
  if(parts.some(p=>present(p.o.document_date_raw)&&!dateKey(p.o.document_date_raw)))reasons.push('invalid_document_date')
  if(!dates.length)reasons.push('missing_document_date')
  const suppliers=uniq(parts.map(p=>supplierHeaderKey(p.o.supplier_name_raw)).filter(Boolean))
  if(suppliers.length!==1)reasons.push('supplier_header_missing_or_conflicting')
  const currencies=uniq(parts.map(p=>nameKey(p.o.currency_raw)).filter(Boolean).map(x=>['EUR','EURO','EUROS'].includes(x)?'EUR':x))
  if(currencies.length>1||currencies.some(x=>x!=='EUR'))reasons.push('currency_conflict_or_unsupported')
  const evidenceHash=hash(parts.map(p=>[p.e.hash,p.o]))
  const base={documentKey:key,kind,number,date:dates[0]??null,sourceHashes:parts.map(p=>p.e.hash),evidenceHash,secondaryUsed:parts.some(p=>p.secondaryUsed)}
  const fail=(extra:string[]):DocumentPlan=>({...base,status:'retry',reasons:uniq([...reasons,...extra]),lines:[],canonical:null})
  if(!number||kind==='uncertain')return fail(['document_identity_unverified'])
  if(!input.sourceVerified||!Number.isSafeInteger(input.supplierId)||input.supplierId<=0)return fail(['supplier_source_unverified'])
  if(suppliers.some(s=>s.startsWith('PRAT MUNNE'))&&input.supplierId!==11)return fail(['supplier_header_conflicts_with_catalog'])
  if(input.knownDocumentKeys.includes(key))return {...base,status:'duplicate',reasons:[],lines:[],canonical:null}
  const pageSignatures=parts.map(p=>hash(p.o.lines.map(l=>[nameKey(l.description_raw),...lineFields.map(f=>l[f])])))
  if(new Set(pageSignatures).size!==pageSignatures.length)return fail(['duplicate_page_suspected'])
  if(reasons.length)return fail([])
  if(kind==='other')return {...base,status:'ignored',reasons:[],lines:[],canonical:null}
  const docs=parts.map(p=>cleaned(p.o))
  const lastValue=(field:'subtotal_raw'|'tax_raw'|'total_raw')=>[...docs].reverse().map(d=>d[field]).find(present)??null
  const combined:CanonicalDocument={...docs[0]!,document_date_raw:dates[0]??null,
    subtotal_raw:lastValue('subtotal_raw'),tax_raw:lastValue('tax_raw'),total_raw:lastValue('total_raw'),
    lines:docs.flatMap((d,i)=>d.lines.map(l=>({...l,page_index:i})))}
  const packageResolution=resolvePackageBasis(combined,input)
  const canonical=packageResolution.canonical
  reasons.push(...packageResolution.issues)
  const assessment=assessWithPresentationEvidence(canonical,input.supplierId,input.memory)
  const check=validateObservedDocument(canonical)
  const subtotal=parseObservedDecimal(canonical.subtotal_raw),tax=parseObservedDecimal(canonical.tax_raw),total=parseObservedDecimal(canonical.total_raw)
  // No automatic economic posting if the complete document has no independently
  // reconcilable financial total. A tax amount is never silently set to zero.
  if(check.lineSum==null)reasons.push('line_amounts_incomplete')
  if(subtotal==null&&tax!=null&&total!=null&&check.lineSum!=null&&!near(check.lineSum+tax,total))reasons.push('lines_tax_total_do_not_reconcile')
  reasons.push(...assessment.documentReasons)
  if(kind==='invoice'||input.policy==='economic_only'){
    // This is a separate accounting flow, never a second physical delivery.
    if(total==null||total<0)reasons.push('economic_total_unverified')
    return {...base,status:reasons.length?'retry':'economic_only',reasons:uniq(reasons),lines:[],canonical}
  }
  if(!assessment.lines.length)reasons.push('no_product_lines')
  // Prat Munné's zero-price form may represent a later-billed delivery.
  // Require the printed NO FACTURACION / NO COBRAMOS table evidence; it
  // must never update the ingredient price to zero through the priced path.
  if(input.supplierId===11&&suppliers.some(s=>s.startsWith('PRAT MUNNE'))&&assessment.lines.some(l=>l.observedUnitPrice===0))reasons.push('unvalued_delivery_requires_physical_path')
  for(const l of assessment.lines){
    if(l.status!=='ready_for_review'||!l.normalized||!l.mappingVersionId||!l.ingredientId)reasons.push(...l.reasons,'unresolved_product_line')
    if(!['code','exact_name','alias'].includes(l.matchSource)||l.matchScore<0.95)reasons.push('identity_not_proven')
  }
  return {...base,status:reasons.length?'retry':'ready',reasons:uniq(reasons),lines:assessment.lines,canonical,packageAdjustments:packageResolution.adjustments}
}
export function planIntake(input:Intake):BatchPlan{
  const base={version:ENGINE_VERSION}
  const expected=new Set(input.expectedHashes)
  const actual=new Set(input.evidence.map(e=>e.hash))
  const fail=(reason:string):BatchPlan=>({...base,status:'retry',reasons:[reason],documents:[]})
  if(!expected.size||[...expected,...actual].some(x=>!/^[a-f0-9]{64}$/.test(x))||expected.size!==actual.size||[...expected].some(x=>!actual.has(x)))return fail('incomplete_source_manifest')
  if(input.evidence.length!==actual.size||new Set(input.evidence.map(e=>e.ordinal)).size!==input.evidence.length)return fail('duplicate_source_or_ordinal')
  const ordered=[...input.evidence].sort((a,b)=>a.ordinal-b.ordinal)
  if(ordered.some(e=>!e.primary||!kinds.has(e.primary.document_kind)||!numberKey(e.primary.document_number_raw)))return fail('missing_page_identity')
  // An individual page with an unknown number must not be assigned to the
  // preceding document by position. Different numbers become different documents.
  const groups=new Map<string,Array<{e:Evidence;o:Observation;secondaryUsed:boolean}>>()
  const kindByNumber=new Map<string,Kind>()
  for(const e of ordered){
    const o=e.primary!,n=numberKey(o.document_number_raw)
    const previous=kindByNumber.get(n)
    if(previous&&previous!==o.document_kind)return fail('conflicting_document_kind')
    kindByNumber.set(n,o.document_kind)
    const k=o.document_kind+':'+n
    const list=groups.get(k)??[];list.push({e,o,secondaryUsed:false});groups.set(k,list)
  }
  const documents:DocumentPlan[]=[]
  for(const parts of groups.values()){
    const initial=planGroup(input,parts)
    if(initial.status!=='retry'){documents.push(initial);continue}
    const improved=parts.map(p=>{
      const o=p.e.alternative&&fillMissingEvidence(p.o,p.e.alternative)
      return o?{...p,o,secondaryUsed:true}:p
    })
    if(improved.some(p=>p.secondaryUsed)){
      const next=planGroup(input,improved)
      documents.push(next.status==='ready'||next.status==='economic_only'?next:initial)
    }else documents.push(initial)
  }
  return {...base,status:'planned',reasons:[],documents}
}
