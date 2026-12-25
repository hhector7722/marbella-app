import type { CanonicalDocument } from '../extractors/canonical.ts'
import { planIntake, type Intake, type Observation, type BatchPlan } from './engine.ts'
import { parseObservedDecimal } from '../pipeline/validate.ts'
import { supplierNameKey } from '../pipeline/matcher.ts'

type Line=CanonicalDocument['lines'][number]
export type RecoveryReading={hash:string; observation:Observation; source:'focused_mistral'|'gemini'}
export type RecoveryDecision={hash:string;source:string;changes:string[]}
const text=(x:unknown)=>String(x??'').trim()
const norm=(x:unknown)=>text(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim()
const code=(x:unknown)=>norm(x).replaceAll(' ','')
const issuer=(x:unknown)=>norm(x).replace(/\s+(?:S L U|S A U|S L|S A|SLU|SAU|SL|SA)$/,'')
const num=(x:unknown)=>parseObservedDecimal(text(x).replace(/\bEUR(?:OS?)?\b/gi,'').replace(/[%€]/g,'').trim()||null)
const eq=(a:number,b:number)=>Math.abs(a-b)<1e-8
const unit=(x:unknown)=>{
 const k=norm(x)
 if(['U','UD','UDS','UN','UNID','UNI','UNIDAD','UNIDADES','UNITAT','UNITATS'].includes(k))return 'ud'
 if(['KG','K','KILO','KILOS','QUILO','QUILOS'].includes(k))return 'kg'
 if(['CJ','CA','CAJA','CAJAS','BOX'].includes(k))return 'caja'
 if(['PACK','PAK','PAC','PAQUETE','PAQUETES'].includes(k))return 'pack'
 return k
}
function printedQuantity(line:Line):{value:number|null;unit:string}{
 const m=/^(\d+(?:[.,]\d+)?)\s+([A-Za-z]+)$/.exec(text(line.quantity_raw))
 const u=unit(line.billing_unit_raw)
 if(m&&(!u||unit(m[2])===u))return {value:num(m[1]),unit:u||unit(m[2])}
 return {value:num(line.quantity_raw),unit:u}
}
function date(x:unknown):string{
 // A timestamp does not alter an explicitly printed calendar date.
 const s=text(x).replace(/\s+\d{1,2}:\d{2}(?::\d{2})?$/,'')
 const a=/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(s)
 const b=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
 if(a)return (a[3]!.length===2?'20':'')+a[3]+'-'+a[2]!.padStart(2,'0')+'-'+a[1]!.padStart(2,'0')
 return b?s:''
}
function amounts(x:unknown):number|null{
 const s=text(x).replace(/\bEUR(?:OS?)?\b/gi,'').replace(/€/g,'').trim()
 if(!s)return null
 if(!/[+/]/.test(s))return num(s)
 const values=s.split(/[+/]/).map(num)
 return values.every((v):v is number=>v!=null)?values.reduce((a,b)=>a+b,0):null
}
function matchesLine(a:Line,b:Line):boolean{
 const ca=code(a.supplier_product_code_raw),cb=code(b.supplier_product_code_raw)
 // A printed code disagreement is not a typo we may silently resolve.
 if(ca&&cb&&ca!==cb)return false
 if(ca&&cb)return true
 return !!supplierNameKey(a.description_raw)&&supplierNameKey(a.description_raw)===supplierNameKey(b.description_raw)
}
function align(a:Line[],b:Line[]):Array<[Line,Line]>|null{
 if(a.length!==b.length||!a.length)return null
 const used=new Set<number>(),pairs:Array<[Line,Line]>=[]
 for(const row of a){
  const found=b.map((r,i)=>matchesLine(row,r)?i:-1).filter(i=>i>=0)
  if(found.length!==1||used.has(found[0]!))return null
  used.add(found[0]!);pairs.push([row,b[found[0]!]!])
 }
 return pairs
}
/** Recovery can change interpretation, not the physical delivery or payable
 * amount. A conflicting quantity/code/line amount is not resolved by selecting
 * whichever model happens to pass arithmetic. */
export function corroboratedRecovery(original:Observation,candidate:Observation):{observation:Observation;changes:string[]}|null{
 if(!code(original.document_number_raw)||code(original.document_number_raw)!==code(candidate.document_number_raw)
  ||original.document_kind!==candidate.document_kind||!issuer(original.supplier_name_raw)
  ||issuer(original.supplier_name_raw)!==issuer(candidate.supplier_name_raw))return null
 const aDate=date(original.document_date_raw),bDate=date(candidate.document_date_raw)
 if(!aDate||aDate!==bDate)return null
 const aTotal=num(original.total_raw),bTotal=num(candidate.total_raw)
 if(aTotal!=null&&bTotal!=null&&!eq(aTotal,bTotal))return null
 // A new gross total requires independent evidence, not just one retry.
 if(aTotal==null&&bTotal!=null)return null
 const pairs=align(original.lines,candidate.lines)
 if(!pairs)return null
 const changes:string[]=[]
 const lines:Line[]=[]
 for(const [a,b] of pairs){
  const qa=printedQuantity(a),qb=printedQuantity(b)
  const ta=num(a.line_total_raw),tb=num(b.line_total_raw)
  if(qa.value==null||qb.value==null||!eq(qa.value,qb.value)||ta==null||tb==null||!eq(ta,tb))return null
  if(qa.unit&&qb.unit&&qa.unit!==qb.unit)return null
  for(const key of ['package_count_raw','units_per_package_raw','content_per_unit_raw'] as const){
   const x=num(a[key]),y=num(b[key])
   if(x!=null&&y!=null&&!eq(x,y))return null
  }
  if(text(a.content_unit_raw)&&text(b.content_unit_raw)&&unit(a.content_unit_raw)!==unit(b.content_unit_raw))return null
  // Keep the original identifier and package evidence. A repeated OCR read
  // may omit them; omission must not erase a verified packaging constraint.
  const row:Line={...b,description_raw:a.description_raw,supplier_product_code_raw:a.supplier_product_code_raw??b.supplier_product_code_raw,
   billing_unit_raw:a.billing_unit_raw??b.billing_unit_raw,package_count_raw:a.package_count_raw??b.package_count_raw,
   units_per_package_raw:a.units_per_package_raw??b.units_per_package_raw,
   content_per_unit_raw:a.content_per_unit_raw??b.content_per_unit_raw,content_unit_raw:a.content_unit_raw??b.content_unit_raw}
  // A candidate may clarify a discount or net-price column; the original
  // numeric price, if readable, must not change.
  const ap=num(a.unit_price_raw),bp=num(b.unit_price_raw)
  if(ap!=null&&(bp==null||!eq(ap,bp)))return null
  if(text(a.discount_raw)&&text(b.discount_raw)&&num(a.discount_raw)!==num(b.discount_raw))return null
  if(text(a.other_charge_raw)&&num(a.other_charge_raw)!==num(b.other_charge_raw))return null
  if(text(a.discount_raw)&&!text(b.discount_raw)&&num(a.discount_raw)!==0)return null
  for(const k of Object.keys(row) as (keyof Line)[])if(row[k]!==a[k])changes.push('line:'+k)
  lines.push(row)
 }
 const out:Observation={...original,lines}
 // Correct a misread tax breakdown only if the independent gross and line
 // amounts agree and the candidate subtotal + VAT reconciles to that gross.
 const subtotal=amounts(candidate.subtotal_raw),tax=amounts(candidate.tax_raw)
 const sum=lines.reduce((n,l)=>n+num(l.line_total_raw)!,0)
 if(aTotal!=null&&subtotal!=null&&tax!=null&&Math.abs(subtotal+tax-aTotal)<=.03&&Math.abs(sum-subtotal)<=.03){
  if(candidate.subtotal_raw!==original.subtotal_raw){out.subtotal_raw=candidate.subtotal_raw;changes.push('subtotal_raw')}
  if(candidate.tax_raw!==original.tax_raw){out.tax_raw=candidate.tax_raw;changes.push('tax_raw')}
 }else if(amounts(original.subtotal_raw)!=null&&amounts(original.tax_raw)!=null&&aTotal!=null
  &&Math.abs(amounts(original.subtotal_raw)!+amounts(original.tax_raw)!-aTotal)>.03)return null
 if(/\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(text(original.document_date_raw))){out.document_date_raw=aDate;changes.push('document_date_raw')}
 return {observation:out,changes:[...new Set(changes)]}
}
export function recoverIntake(input:Intake, readings:RecoveryReading[]):{initial:BatchPlan;final:BatchPlan;decisions:RecoveryDecision[]}{
 const initial=planIntake(input)
 const retryHashes=new Set(initial.documents.filter(d=>d.status==='retry').flatMap(d=>d.sourceHashes))
 if(!retryHashes.size)return {initial,final:initial,decisions:[]}
 let current=input, final=initial
 const decisions:RecoveryDecision[]=[]
 // At most two alternative observations per source. Only consider inputs
 // bound by the caller to the same verified original hash.
 for(const original of input.evidence){
  if(!original.primary||!retryHashes.has(original.hash))continue
  const options=readings.filter(r=>r.hash===original.hash).slice(0,2)
  for(const r of options){
   const candidate=corroboratedRecovery(original.primary,r.observation)
   if(!candidate||!candidate.changes.length)continue
   const proposed={...current,evidence:current.evidence.map(e=>e.hash===r.hash?{...e,primary:candidate.observation,alternative:null}:e)}
   const next=planIntake(proposed)
   const before=final.documents.find(d=>d.sourceHashes.includes(r.hash))
   const after=next.documents.find(d=>d.sourceHashes.includes(r.hash))
   if(!before||!after||before.status!=='retry'||!['ready','economic_only'].includes(after.status))continue
   if(before.documentKey!==after.documentKey||before.sourceHashes.join('|')!==after.sourceHashes.join('|'))continue
   // A correction must not invalidate previously resolved documents.
   if(final.documents.some(d=>d.status!=='retry'&&!next.documents.some(x=>x.documentKey===d.documentKey&&x.status===d.status)))continue
   current=proposed;final=next;decisions.push({hash:r.hash,source:r.source,changes:candidate.changes});break
  }
 }
 return {initial,final,decisions}
}
