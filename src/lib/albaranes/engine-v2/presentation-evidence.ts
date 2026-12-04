import type { CanonicalDocument } from '../extractors/canonical.ts'
import { assessDocument, type PresentationMemory, type VerifiedSkuRule } from '../pipeline/assess.ts'
import { supplierNameKey, normalizeSupplierText, type SupplierProductMemory } from '../pipeline/matcher.ts'
import { parseObservedDecimal } from '../pipeline/validate.ts'
import { parseExactDecimal } from '../k5/exact-decimal.ts'
type Line=CanonicalDocument['lines'][number]
type Memory={identities:SupplierProductMemory[];presentations:PresentationMemory[];verifiedSkuRules?:VerifiedSkuRule[]}
const code=(x:string|null|undefined)=>normalizeSupplierText(x??'').replaceAll(' ','')
const unit=(x:string|null|undefined)=>{
 const k=normalizeSupplierText(x??'')
 if(['U','UD','UDS','UN','UNID','UNI','UNIDAD','UNIDADES','UNITAT','UNITATS'].includes(k))return 'ud'
 if(['KG','K','KILO','KILOS','QUILO','QUILOS'].includes(k))return 'kg'
 if(['G','GR','GRAMO','GRAMOS'].includes(k))return 'g'
 if(['L','LT','LTS','LITRO','LITROS'].includes(k))return 'l'
 if(['CJ','CA','CAJA','CAJAS','BOX'].includes(k))return 'caja'
 if(['PACK','PAK','PAC','PAQUETE','PAQUETES'].includes(k))return 'pack'
 if(['BU','BULTO','BULTOS'].includes(k))return 'bulto'
 return k.toLowerCase()
}
const number=(x:string)=>{const n=parseExactDecimal(x);return n?n.numerator.toString()+'/'+n.denominator.toString():null}
const signature=(p:PresentationMemory)=>JSON.stringify([number(p.conversionFactor),unit(p.lineBillingUnit),number(p.lineContentQty),unit(p.lineContentUnit),unit(p.purchaseUnit),unit(p.baseUnit)])
const eq=(a:number,b:number)=>Math.abs(a-b)<1e-8
const pack=(p:PresentationMemory)=>['caja','pack','bulto'].includes(unit(p.lineBillingUnit))
/** Select from existing trusted presentations; never create a new mapping
 * or override disagreement about the ingredient itself. */
export function resolvePresentation(line:Line,supplierId:number,memory:Memory):{presentation:PresentationMemory;reason:string}|null{
 const key=supplierNameKey(line.description_raw),sku=code(line.supplier_product_code_raw)
 if(!key)return null
 const matching=memory.identities.filter(r=>r.supplierId===supplierId&&(supplierNameKey(r.observedName)===key||(sku&&code(r.supplierProductCode)===sku)))
 if(!matching.length||new Set(matching.map(r=>r.ingredientId)).size!==1)return null
 // Same code with an incompatible description is not proof of a presentation.
 if(matching.some(r=>supplierNameKey(r.observedName)===key&&sku&&code(r.supplierProductCode)&&code(r.supplierProductCode)!==sku))return null
 const exact=matching.filter(r=>supplierNameKey(r.observedName)===key)
 if(!exact.length)return null
 const ids=new Set(exact.map(r=>r.mappingVersionId).filter(Boolean))
 const candidates=memory.presentations.filter(p=>p.supplierId===supplierId&&ids.has(p.mappingVersionId)&&p.trustedPresentation&&p.status!=='unverified'
  &&number(p.conversionFactor)!=null&&number(p.lineContentQty)!=null)
 if(!candidates.length)return null
 const pick=(ps:PresentationMemory[],reason:string)=>{
  if(!ps.length||new Set(ps.map(signature)).size!==1)return null
  const p=[...ps].sort((a,b)=>Number(b.status==='confirmed')-Number(a.status==='confirmed')||String(a.mappingVersionId).localeCompare(String(b.mappingVersionId)))[0]!
  return {presentation:p,reason}
 }
 const billed=unit(line.billing_unit_raw),q=parseObservedDecimal(line.quantity_raw),count=parseObservedDecimal(line.package_count_raw)
 const price=parseObservedDecimal(line.unit_price_raw),total=parseObservedDecimal(line.line_total_raw)
 if(count!=null&&count>0&&q!=null&&q>count&&price!=null&&price>=0&&total!=null&&total>=0&&(!billed||billed==='ud')){
  const boxes=candidates.filter(p=>pack(p)&&unit(p.lineContentUnit)==='ud'&&Number(p.lineContentQty)>1&&eq(q,count*Number(p.lineContentQty)))
  const explicit=parseObservedDecimal(line.units_per_package_raw)
  const validContent=boxes.length&&new Set(boxes.map(p=>number(p.lineContentQty))).size===1
   &&(explicit==null||boxes.every(p=>eq(Number(p.lineContentQty),explicit)))
  const charge=[line.discount_raw,line.other_charge_raw,line.net_unit_price_raw].some(v=>v!=null&&v.trim()&&parseObservedDecimal(v)!==0)
  if(validContent&&!charge&&Math.abs(q*price-total)<=.03){
   const result=pick(candidates.filter(p=>unit(p.lineBillingUnit)==='ud'&&unit(p.lineContentUnit)==='ud'&&unit(p.purchaseUnit)==='ud'&&Number(p.conversionFactor)===1&&Number(p.lineContentQty)===1),'explicit_physical_units_and_box_count')
   if(result)return result
  }
  // With separate box count but no proven conversion, do not choose a unit
  // or box presentation based solely on a familiar name.
  return null
 }
 if(billed){
  const result=pick(candidates.filter(p=>unit(p.lineBillingUnit)===billed),'explicit_billing_unit')
  if(result)return result
 }
 return pick(candidates,'identical_trusted_presentations')
}
export function assessWithPresentationEvidence(document:CanonicalDocument,supplierId:number,memory:Memory):ReturnType<typeof assessDocument>{
 const base=assessDocument({document,supplierId,memory:memory.identities,presentations:memory.presentations,verifiedSkuRules:memory.verifiedSkuRules})
 const lines=base.lines.map(a=>{
  const l=document.lines[a.rowIndex]!
  // Do not touch already resolved identity/presentation.
  if(a.mappingVersionId&&a.normalized&&a.status==='ready_for_review')return a
  const resolved=resolvePresentation(l,supplierId,memory)
  if(!resolved)return a
  const p=resolved.presentation
  if(a.ingredientId&&a.ingredientId!==p.ingredientId)return a
  // Owner-confirmed exact SKU rules remain authoritative.
  if(memory.verifiedSkuRules?.some(r=>code(r.supplier_code)===code(l.supplier_product_code_raw)&&supplierNameKey(r.expected_description)===supplierNameKey(l.description_raw)&&r.mapping_version_id!==p.mappingVersionId))return a
  const row=assessDocument({document:{...document,lines:[l]},supplierId,memory:[p],presentations:[p],verifiedSkuRules:memory.verifiedSkuRules}).lines[0]
  if(!row||row.status!=='ready_for_review'||!row.normalized)return a
  return {...row,rowIndex:a.rowIndex}
 })
 return {...base,lines,readyCount:lines.filter(l=>l.status==='ready_for_review').length}
}
