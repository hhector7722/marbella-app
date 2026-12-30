import type { BatchPlan, DocumentPlan, Intake, Observation } from './engine.ts'
import { parseObservedDecimal } from '../pipeline/validate.ts'
import { supplierNameKey } from '../pipeline/matcher.ts'
import { buildExactMappedSnapshot } from '../k5/mapped-snapshot.ts'

export type TableSource={sha256:string;pages:Array<{markdown:string|null;tables:Array<{content:string}>|null}>}
export type PhysicalLine={rowIndex:number;ingredientId:string;mappingVersionId:string;physicalQuantity:string;baseUnit:string;purchaseQuantity:string;purchaseUnit:string}
export type TableResolution={documentKey:string;kind:'physical_only'|'economic_only';reason:string;physicalLines?:PhysicalLine[];charges?:Array<{kind:'service';net:number;tax:number}>}
const norm=(s:unknown)=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim()
const id=(s:unknown)=>norm(s).replaceAll(' ','')
const num=(s:unknown)=>parseObservedDecimal(String(s??'').replace(/[☐€]/g,'').trim()||null)
const near=(a:number,b:number)=>Math.abs(a-b)<=.030000001
const integer=(s:unknown)=>{const n=num(s);return n!=null&&Number.isSafeInteger(n)&&n>0?n:null}
type Table={head:string[];rows:string[][]}
function parse(content:string):Table|null{
 const lines=content.split('\n').filter(l=>l.trim().startsWith('|')&&l.trim().endsWith('|'))
 const row=(s:string)=>s.trim().slice(1,-1).split('|').map(v=>v.trim())
 if(lines.length<3)return null
 const head=row(lines[0]!).map(norm)
 const rows=lines.slice(2).map(row).filter(r=>r.some(Boolean))
 if(rows.some(r=>r.length!==head.length))return null
 return {head,rows}
}
function col(t:Table,k:string):number{const a=t.head.map((v,i)=>v===k?i:-1).filter(i=>i>=0);return a.length===1?a[0]!: -1}
function sourceText(s:TableSource){return s.pages.flatMap(p=>[p.markdown??'',...(p.tables??[]).map(t=>t.content)]).join('\n')}
function matchingSource(plan:DocumentPlan,input:Intake,source:TableSource):Observation|null{
 if(plan.sourceHashes.length!==1||plan.sourceHashes[0]!==source.sha256||!input.sourceVerified||!source.pages.length||source.pages.length!==1)return null
 const evidence=input.evidence.find(e=>e.hash===source.sha256)
 if(!evidence?.primary||id(evidence.primary.document_number_raw)!==plan.number)return null
 const whole=sourceText(source)
 // Document reference must appear in this source's text. Remove separators
 // only for matching a printed reference, never for merging different pages.
 if(!id(whole).includes(plan.number))return null
 return evidence.primary
}
function water(plan:DocumentPlan,input:Intake,source:TableSource,obs:Observation,tables:Table[]):TableResolution|null{
 // Verified format: Prat Munné distributes Sant Aniol, prints boxes and
 // actual units, and explicitly states that no billing or collection occurs.
 // Supplier 11 is the catalog entry; do not reassign an Ametller record.
 const text=norm(sourceText(source))
 if(input.supplierId!==11||input.policy!=='delivery'||obs.document_kind!=='delivery_note'
  ||!norm(obs.supplier_name_raw).startsWith('PRAT MUNNE')||!text.includes('PRAT MUNNE')||!text.includes('SANT ANIOL')
  ||!text.includes('NO FACTURACION')||!text.includes('NO COBRAMOS')
  ||!plan.date||plan.status==='duplicate'||plan.reasons.some(r=>!['total_documento_no_verificable','unvalued_delivery_requires_physical_path','package_price_basis_unresolved','package_quantity_basis_unresolved','precio_ausente_o_invalido','unresolved_product_line','lineas_subtotal_no_reconcilian'].includes(r)))return null
 const options=tables.filter(t=>['COD','DESCRIPCION','CAJAS','PRECIO','UNID','BASE'].every(k=>col(t,k)>=0))
 if(options.length!==1)return null
 const table=options[0]!,rows=table.rows
 if(rows.length!==obs.lines.length||!rows.length)return null
 const result:PhysicalLine[]=[]
 const used=new Set<number>()
 for(const cells of rows){
  const sku=id(cells[col(table,'COD')]),desc=cells[col(table,'DESCRIPCION')]!
  const count=integer(cells[col(table,'CAJAS')]),quantity=integer(cells[col(table,'UNID')])
  if(!sku||!count||!quantity||num(cells[col(table,'PRECIO')])!==0||num(cells[col(table,'BASE')])!==0)return null
  for(const key of ['IBEE','BONIF','DTO 1','ABON','DTO 2','DTO PORTE']){
   const index=col(table,key);if(index>=0&&num(cells[index])!==0)return null
  }
  const indices=obs.lines.map((l,i)=>id(l.supplier_product_code_raw)===sku&&supplierNameKey(l.description_raw)===supplierNameKey(desc)?i:-1).filter(i=>i>=0)
  if(indices.length!==1||used.has(indices[0]!))return null
  const i=indices[0]!,l=obs.lines[i]!;used.add(i)
  // Corroborate the two physical counts using the original annotation.
  const aq=integer(l.quantity_raw),ac=integer(l.package_count_raw)
  if(aq!==quantity&&aq!==count)return null
  if(ac!==null&&ac!==count)return null
  const candidates=input.memory.presentations.filter(p=>p.supplierId===input.supplierId&&p.trustedPresentation&&p.status==='confirmed'
   &&supplierNameKey(p.observedName)===supplierNameKey(desc)
   &&(!p.supplierProductCode||id(p.supplierProductCode)===sku))
  const identities=input.memory.identities.filter(p=>p.supplierId===input.supplierId&&supplierNameKey(p.observedName)===supplierNameKey(desc))
  if(new Set([...identities,...candidates].map(p=>p.ingredientId)).size!==1)return null
  const packs=candidates.filter(p=>['CAJA','CJ','CA','PACK','BULTO','BU'].includes(norm(p.lineBillingUnit))&&norm(p.lineContentUnit)==='UD'
   &&Number(p.lineContentQty)*count===quantity&&p.mappingVersionId)
  if(!packs.length)return null
  const snapshots=packs.map(p=>({p,s:buildExactMappedSnapshot({lineQuantity:String(count),observedUnitPrice:'0',mapping:p})}))
  if(snapshots.some(x=>!x.s)||new Set(snapshots.map(x=>JSON.stringify(x.s))).size!==1)return null
  const {p,s}=snapshots.sort((a,b)=>String(a.p.mappingVersionId).localeCompare(String(b.p.mappingVersionId)))[0]!
  if(!s||Number(s.physicalQuantity)!==quantity)return null
  // Only quantities are exported. The printed zero is not a purchase price.
  result.push({rowIndex:i,ingredientId:p.ingredientId,mappingVersionId:p.mappingVersionId!,physicalQuantity:s.physicalQuantity,baseUnit:s.baseUnit,purchaseQuantity:s.purchaseQuantity,purchaseUnit:s.purchaseUnit})
 }
 return {documentKey:plan.documentKey,kind:'physical_only',reason:'explicit_unvalued_delivery_no_price_write',physicalLines:result}
}
function service(plan:DocumentPlan,input:Intake,source:TableSource,obs:Observation,tables:Table[]):TableResolution|null{
 if(input.supplierId!==8||obs.document_kind!=='invoice'||!norm(obs.supplier_name_raw).startsWith('SERHS')
  ||plan.status!=='retry'||plan.reasons.some(r=>r!=='lineas_subtotal_no_reconcilian'))return null
 const product=tables.filter(t=>['CODIGO','DESCRIPCION','CANTIDAD','PRECIO','IMPORTE'].every(k=>col(t,k)>=0))
 const totals=tables.filter(t=>['BRUTO','SL','BASE','IVA','IMP IVA','TOTAL'].every(k=>col(t,k)>=0))
 if(product.length!==1||totals.length!==1)return null
 const pt=product[0]!,tt=totals[0]!
 if(pt.rows.length!==obs.lines.length||!obs.lines.length)return null
 let lineSum=0
 const used=new Set<number>()
 for(const cells of pt.rows){
  const sku=id(cells[col(pt,'CODIGO')]),description=cells[col(pt,'DESCRIPCION')],amount=num(cells[col(pt,'IMPORTE')]),q=num(cells[col(pt,'CANTIDAD')])
  const indices=obs.lines.map((l,i)=>id(l.supplier_product_code_raw)===sku&&supplierNameKey(l.description_raw)===supplierNameKey(description)?i:-1).filter(i=>i>=0)
  if(indices.length!==1||used.has(indices[0]!))return null
  const i=indices[0]!,l=obs.lines[i]!;used.add(i)
  if(amount==null||amount<0||q==null||q<=0||num(l.quantity_raw)!==q||num(l.line_total_raw)!==amount)return null
  lineSum+=amount
 }
 const charges:Array<{kind:'service';net:number;tax:number}>=[]
 let baseSum=0,taxSum=0,gross:number|null=null,base:number|null=null,tax:number|null=null
 for(const cells of tt.rows){
  const b=num(cells[col(tt,'BASE')]),v=num(cells[col(tt,'IMP IVA')]),g=num(cells[col(tt,'TOTAL')]),sl=num(cells[col(tt,'SL')])
  if(g!=null){
   if(gross!=null||b==null||v==null)return null
   gross=g;base=b;tax=v;continue
  }
  if(b==null&&v==null)continue
  if(b==null||v==null||b<0||v<0)return null
  const rate=num(cells[col(tt,'IVA')])
  if(rate==null||!near(b*rate/100,v))return null
  baseSum+=b;taxSum+=v
  if(sl!=null&&sl>0){
   if(!near(sl,b))return null
   charges.push({kind:'service',net:sl,tax:v})
  }
 }
 if(!charges.length||gross==null||base==null||tax==null||!near(baseSum,base)||!near(taxSum,tax)||!near(base+tax,gross)
  ||!near(lineSum+charges.reduce((n,c)=>n+c.net,0),base)||num(obs.total_raw)!==gross||num(obs.subtotal_raw)!==base||num(obs.tax_raw)!==tax)return null
 return {documentKey:plan.documentKey,kind:'economic_only',reason:'explicit_service_charge_reconciles_invoice',charges}
}
/** A separate shadow result, not a financial or stock transaction. */
export function resolveTableEvidence(input:Intake,batch:BatchPlan,sources:TableSource[]):TableResolution[]{
 const out:TableResolution[]=[]
 for(const plan of batch.documents){
  if(plan.status!=='retry'&&plan.status!=='ready')continue
  for(const s of sources){
   const obs=matchingSource(plan,input,s);if(!obs)continue
   const tables=s.pages.flatMap(p=>(p.tables??[]).map(t=>parse(t.content)).filter((t):t is Table=>t!==null))
   const resolved=water(plan,input,s,obs,tables)??service(plan,input,s,obs,tables)
   if(resolved){out.push(resolved);break}
  }
 }
 return out
}
