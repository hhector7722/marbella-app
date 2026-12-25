import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
const db=new PGlite()
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const h='a'.repeat(64),invoice=uuid(1),p1=uuid(21),p2=uuid(22),m1=uuid(31),m2=uuid(32),i1=uuid(41),i2=uuid(42),l1=uuid(11),l2=uuid(12),e=uuid(51)
await db.exec(
"CREATE ROLE service_role; CREATE ROLE anon; CREATE ROLE authenticated;"+
"CREATE TABLE public.suppliers(id bigint primary key,name text);"+
"CREATE TABLE public.purchase_invoices(id uuid primary key,supplier_id bigint,invoice_number text,status text,source text,document_kind text,duplicate_of_invoice_id uuid,content_sha256 text,expected_pages integer);"+
"CREATE TABLE public.purchase_invoice_attachments(id uuid,invoice_id uuid);"+
"CREATE TABLE public.purchase_supplier_sender_addresses(sender_email text,supplier_id bigint,confirmed_by_owner boolean);"+
"CREATE TABLE public.purchase_email_documents(invoice_id uuid,supplier_id bigint,sender_email text,status text,content_sha256 text);"+
"CREATE TABLE public.document_extractions(id uuid primary key,invoice_id uuid,file_version_hash text,status text);"+
"CREATE TABLE public.document_processing_jobs(invoice_id uuid,source_attachment_id uuid,replay_mode text,status text,file_version_hash text,evidence_extraction_id uuid);"+
"CREATE TABLE public.purchase_interpretation_proposals(id uuid primary key,purchase_invoice_id uuid,supplier_id bigint,source_file_hash text,mapping_version_id uuid,ingredient_id uuid,status text,review_reasons text[],warnings text[],document_extraction_id uuid);"+
"CREATE TABLE public.purchase_invoice_lines(id uuid primary key,invoice_id uuid,interpretation_proposal_id uuid,superseded_by_extraction_id uuid);"+
"CREATE TABLE public.purchase_receipt_confirmations(id uuid primary key,purchase_invoice_id uuid,purchase_invoice_line_id uuid,supplier_id bigint,mapping_version_id uuid,ingredient_id uuid);"+
"CREATE TABLE public.test_effects(line_id uuid,kind text);"+
"CREATE TABLE public.test_control(mode text);"+
"GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;"+
"CREATE FUNCTION public.apply_receipt_line_automated_v2(p_line uuid,p_mapping uuid,p_alloc jsonb,p_key text,p_preview boolean,p_proposal uuid) RETURNS jsonb LANGUAGE plpgsql AS $$ DECLARE v_mode text; v_row record; BEGIN SELECT mode INTO v_mode FROM public.test_control; SELECT * INTO v_row FROM public.purchase_interpretation_proposals WHERE id=p_proposal; INSERT INTO public.test_effects VALUES(p_line,CASE WHEN p_preview THEN 'preview' ELSE 'apply' END); IF p_preview THEN RETURN jsonb_build_object('ok',NOT(v_mode='preview_fail' AND p_proposal='"+p2+"'),'proposal_validated',true); END IF; INSERT INTO public.purchase_receipt_confirmations VALUES(p_line,v_row.purchase_invoice_id,p_line,v_row.supplier_id,p_mapping,v_row.ingredient_id); IF v_mode='fail' AND p_proposal='"+p2+"' THEN RETURN jsonb_build_object('ok',false,'proposal_validated',true); END IF; IF v_mode='throw' AND p_proposal='"+p2+"' THEN RAISE EXCEPTION 'fixture failure'; END IF; RETURN jsonb_build_object('ok',true,'proposal_validated',true,'confirmation_id',p_line); END $$;"
)
await db.exec(await readFile(new URL('../atomic-receipt.candidate.sql',import.meta.url),'utf8'))
async function reset(mode='ok'){
 await db.exec("RESET ROLE; TRUNCATE public.test_effects,public.test_control,public.purchase_receipt_confirmations,public.purchase_invoice_lines,public.purchase_interpretation_proposals,public.purchase_invoices,public.purchase_invoice_attachments,public.purchase_email_documents,public.purchase_supplier_sender_addresses,public.document_processing_jobs,public.document_extractions,public.suppliers")
 await db.query("INSERT INTO public.suppliers VALUES(1,'Supplier');")
 await db.query("INSERT INTO public.purchase_invoices VALUES($1,1,'A/123','mapped','email','delivery_note',null,$2,1)",[invoice,h])
 await db.query("INSERT INTO public.purchase_supplier_sender_addresses VALUES('verified@example.invalid',1,true)")
 await db.query("INSERT INTO public.purchase_email_documents VALUES($1,1,'verified@example.invalid','imported',$2)",[invoice,h])
 await db.query("INSERT INTO public.document_extractions VALUES($1,$2,$3,'success')",[e,invoice,h])
 await db.query("INSERT INTO public.document_processing_jobs VALUES($1,null,'live','completed',$2,$3)",[invoice,h,e])
 for(const [p,m,i,l] of [[p1,m1,i1,l1],[p2,m2,i2,l2]]){
  await db.query("INSERT INTO public.purchase_interpretation_proposals VALUES($1,$2,1,$3,$4,$5,'ready_for_review',ARRAY[]::text[],ARRAY[]::text[],$6)",[p,invoice,h,m,i,e])
  await db.query("INSERT INTO public.purchase_invoice_lines VALUES($1,$2,$3,null)",[l,invoice,p])
 }
 await db.query("INSERT INTO public.test_control VALUES($1)",[mode])
 await db.exec("SET ROLE service_role")
}
async function call(preview=false,ids=[p1,p2]){
 return (await db.query("SELECT public.apply_delivery_document_atomic_v2($1,$2::uuid[],$3,'A123',$4) AS r",[invoice,ids,h,preview])).rows[0].r
}
async function counts(){
 const r=(await db.query("SELECT (SELECT count(*) FROM public.purchase_receipt_confirmations)::int AS receipts,(SELECT count(*) FROM public.test_effects WHERE kind='apply')::int AS apply,(SELECT count(*) FROM public.test_effects WHERE kind='preview')::int AS preview")).rows[0]
 return r
}
let passed=0
async function test(name,fn){await fn();passed++;console.log('PASS',name)}
await test('preview rolls back even if mocked delegate writes',async()=>{await reset();assert.equal((await call(true)).ok,true);assert.deepEqual(await counts(),{receipts:0,apply:0,preview:0})})
await test('all lines apply in one transaction; preview effects never persist',async()=>{await reset();assert.equal((await call()).ok,true);assert.deepEqual(await counts(),{receipts:2,apply:2,preview:0})})
await test('second line returns false after writing; both lines roll back',async()=>{await reset('fail');assert.equal((await call()).code,'document_rolled_back');assert.deepEqual(await counts(),{receipts:0,apply:0,preview:0})})
await test('second line throws; all receipts and effects roll back',async()=>{await reset('throw');assert.equal((await call()).ok,false);assert.deepEqual(await counts(),{receipts:0,apply:0,preview:0})})
await test('failed preflight delegate rolls back preview effects',async()=>{await reset('preview_fail');assert.equal((await call()).phase,'preview');assert.deepEqual(await counts(),{receipts:0,apply:0,preview:0})})
await test('idempotent repeat creates no extra receipts',async()=>{await reset();assert.equal((await call()).ok,true);assert.equal((await call()).idempotent,true);assert.deepEqual(await counts(),{receipts:2,apply:2,preview:0})})
await test('partial proposal list rejected',async()=>{await reset();assert.equal((await call(false,[p1])).code,'incomplete_or_stale_proposal_set');assert.deepEqual(await counts(),{receipts:0,apply:0,preview:0})})
await test('duplicate document number across different scans rejected',async()=>{await reset();await db.query("INSERT INTO public.purchase_invoices VALUES($1,1,'A-123','mapped','email','delivery_note',null,$2,1)",[uuid(2),'b'.repeat(64)]);assert.equal((await call()).code,'duplicate_document')})
await test('unverified sender rejected',async()=>{await reset();await db.exec("UPDATE public.purchase_supplier_sender_addresses SET confirmed_by_owner=false");assert.equal((await call()).code,'sender_not_verified')})
await test('historical extraction rejected',async()=>{await reset();await db.exec("UPDATE public.document_processing_jobs SET replay_mode='historical'");assert.equal((await call()).code,'live_evidence_missing')})
await test('multi-page record is rejected by initial single-source adapter',async()=>{await reset();await db.exec("UPDATE public.purchase_invoices SET expected_pages=2");assert.equal((await call()).code,'document_not_eligible')})
await test('partial historical receipt rejected without another write',async()=>{await reset();await db.query("INSERT INTO public.purchase_receipt_confirmations VALUES($1,$2,$1,1,$3,$4)",[l1,invoice,m1,i1]);assert.equal((await call()).code,'prior_partial_or_conflicting_receipts');assert.deepEqual(await counts(),{receipts:1,apply:0,preview:0})})
await test('authenticated cannot execute privileged internal adapter',async()=>{await reset();await db.exec('RESET ROLE; SET ROLE authenticated');await assert.rejects(call())})
console.log(passed+'/13 PostgreSQL transaction fixture tests passed')
await db.close()
