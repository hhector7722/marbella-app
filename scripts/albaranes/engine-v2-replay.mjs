#!/usr/bin/env node
/**
 * Read-only replay. No production mutations, no fresh model calls.
 * node --experimental-strip-types scripts/albaranes/engine-v2-replay.mjs /path/to/benchmark
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { recoverIntake } from '../../src/lib/albaranes/engine-v2/recovery.ts'
import { resolveTableEvidence } from '../../src/lib/albaranes/engine-v2/table-evidence.ts'
import { buildSupplierMemory } from '../../src/lib/albaranes/pipeline/memory.ts'

const root=process.argv[2]
if(!root)throw new Error('benchmark_directory_required')
const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL
const key=process.env.SUPABASE_SERVICE_ROLE_KEY
if(!url||!key)throw new Error('read_only_environment_missing')
const read=async p=>JSON.parse(await readFile(path.join(root,p),'utf8'))
const maybe=async p=>{try{return await read(p)}catch(e){if(e.code==='ENOENT')return null;throw e}}
async function rows(table,select,filter={}){
 const out=[]
 for(let offset=0;offset<100000;offset+=500){
  const u=new URL('/rest/v1/'+table,url)
  for(const [k,v] of Object.entries({select,...filter,limit:'500',offset:String(offset)}))u.searchParams.set(k,v)
  const res=await fetch(u,{headers:{apikey:key,authorization:'Bearer '+key},signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw new Error(table+'_read_HTTP_'+res.status)
  const data=await res.json(); if(!Array.isArray(data))throw new Error(table+'_invalid_response')
  out.push(...data);if(data.length<500)return out
 }
 throw new Error(table+'_pagination_limit')
}
const [sample,preflight,legacy,versions,ingredients,rules,receipts,receiptLines,proposals,suppliers]=await Promise.all([
 read('sample.json'),read('preflight.json'),
 rows('supplier_item_mappings','id,supplier_id,supplier_item_name,ingredient_id'),
 rows('purchase_mapping_versions','id,legacy_mapping_id,supplier_id,supplier_item_name,ingredient_id,conversion_factor,line_billing_unit,line_content_qty,line_content_unit,status,supersedes_id,idempotency_key'),
 rows('ingredients','id,purchase_unit,base_unit',{archived_at:'is.null'}),
 rows('purchase_supplier_sku_rules','supplier_id,supplier_code,expected_description,ingredient_id,mapping_version_id'),
 rows('purchase_receipt_confirmations','mapping_version_id,purchase_invoice_line_id'),
 rows('purchase_invoice_lines','id,interpretation_proposal_id'),
 rows('purchase_interpretation_proposals','id,observed'),
 rows('suppliers','id,name')
])
const byLine=new Map(receiptLines.map(r=>[r.id,r.interpretation_proposal_id]))
const byProposal=new Map(proposals.map(r=>[r.id,r.observed]))
const observedCodes=receipts.map(r=>({mapping_version_id:r.mapping_version_id,observed:byProposal.get(byLine.get(r.purchase_invoice_line_id))??null}))
const memory=buildSupplierMemory({legacy,versions,ingredients,observedCodes})
const supplierNames=new Map(suppliers.map(s=>[s.id,String(s.name??'').trim().toLowerCase()]))
const byHash=new Map(preflight.map(x=>[x.id,x.sha256]))
const multipart=new Set(['3f93c938-f730-4e57-8aca-df8ee2bd4230','f8d11728-708e-4603-b6db-0be401db49ca','b4d95a1e-cba1-4238-8834-688c1fe4702b'])
function observation(r){
 if(!r?.document)return null
 return {...r.document,lines:r.document.lines.map(l=>({...l,page_index:0}))}
}
const reports=[]
for(const row of sample){
 const m=await maybe('mistral-benchmark-results/'+row.id+'.json')
 const g=await maybe('gemini-benchmark-results/'+row.id+'.json')
 const evidence=[]
 const primary= multipart.has(row.id)?await maybe('primary-page-results/'+row.id+'-mistral.json'):null
 const primaryG=multipart.has(row.id)?await maybe('primary-page-results/'+row.id+'-gemini.json'):null
 if(multipart.has(row.id)){
  if(!primary?.sha256){reports.push({id:row.id,status:'retry',reasons:['primary_source_missing'],documents:[]});continue}
  evidence.push({hash:primary.sha256,ordinal:1,primary:observation(primary),alternative:observation(primaryG)})
 }
 const h=byHash.get(row.id)
 if(!h){reports.push({id:row.id,status:'retry',reasons:['source_hash_missing'],documents:[]});continue}
 evidence.push({hash:h,ordinal:evidence.length+1,primary:observation(m),alternative:observation(g)})
 const supplierName=supplierNames.get(row.supplier_id)
 const input={supplierId:row.supplier_id,
  // Hypothetical intake authorization: the sample's assigned supplier is not
  // an independently certified sender/header identity. No live posting.
  sourceVerified:!!supplierName,policy:['hielo fenix','vermut','otros'].includes(supplierName)?'economic_only':'delivery',
  expectedHashes:evidence.map(e=>e.hash),evidence,
  memory:{...memory,verifiedSkuRules:rules.filter(x=>x.supplier_id===row.supplier_id)},
  knownDocumentKeys:[]}
 const focused=await maybe('focused-recovery-results/'+row.id+'.json')
 const readings=[]
 if(focused?.sha256===h&&observation(focused))readings.push({hash:h,source:'focused_mistral',observation:observation(focused)})
 if(observation(g))readings.push({hash:h,source:'gemini',observation:observation(g)})
 const recovered=recoverIntake(input,readings)
 const tableSource=await maybe('table-evidence/'+row.id+'.json')
 const tableResolutions=tableSource?.sha256===h?resolveTableEvidence(input,recovered.final,[tableSource]):[]
 reports.push({id:row.id,supplierId:row.supplier_id,...recovered.final,initialStatuses:recovered.initial.documents.map(d=>d.status),recoveryDecisions:recovered.decisions,tableResolutions})
}
const plans=reports.flatMap(r=>r.documents)
const counts={},reasons={},lineReasons={}
for(const r of reports)for(const reason of r.reasons)reasons[reason]=(reasons[reason]??0)+1
for(const p of plans){
 counts[p.status]=(counts[p.status]??0)+1
 for(const reason of p.reasons)reasons[reason]=(reasons[reason]??0)+1
 for(const l of p.lines)for(const reason of l.reasons)lineReasons[reason]=(lineReasons[reason]??0)+1
}
const summary={sample:sample.length,plannedDocuments:plans.length,counts,reasons,lineReasons,batchRetry:reports.filter(r=>r.status==='retry').length,
 splitRecords:reports.filter(r=>r.documents.length>1).length,
 plannedStockLines:plans.filter(p=>p.status==='ready').reduce((n,p)=>n+p.lines.length,0),
 lineAssessments:plans.reduce((n,p)=>n+p.lines.length,0),
 individuallyReadyLines:plans.reduce((n,p)=>n+p.lines.filter(l=>l.status==='ready_for_review').length,0),
 fallbackResolved:plans.filter(p=>p.secondaryUsed).length,
 recoveredDocuments:reports.reduce((n,r)=>n+(r.recoveryDecisions?.length??0),0),
 tableResolutions:reports.flatMap(r=>r.tableResolutions??[]).reduce((a,r)=>(a[r.kind]=(a[r.kind]??0)+1,a),{}),
 unresolvedAfterTableEvidence:plans.filter(p=>p.status==='retry'&&!reports.some(r=>r.tableResolutions?.some(t=>t.documentKey===p.documentKey))).length,
 trustedPresentations:memory.presentations.length,
 limitations:['Historical current memory, not held-out ground truth.','Source authorization and absence of duplicate receipts simulated; no stock changes.','Ready means a pure receipt plan only; not a successful K4 transaction.','Cached source hashes checked during previous download, not fetched again by this script.']}
await writeFile(path.join(root,'engine-v2-replay-report.json'),JSON.stringify({summary,reports},null,2),{mode:0o600})
console.log(JSON.stringify(summary))
