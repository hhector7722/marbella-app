import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { canonicalDocumentSchema, type CanonicalDocument } from '@/lib/albaranes/extractors/canonical'
import { fileSha256, MISTRAL_EXTRACTOR_VERSION,
  MISTRAL_OCR_MODEL } from '@/lib/albaranes/extractors/mistral'
import { extractWithMistralPageBounded } from '@/lib/albaranes/extractors/mistral-pages'
import { nativePdfLayout } from '@/lib/albaranes/extractors/native-pdf-text'
import { parseAmetllerNativeInvoice } from '@/lib/albaranes/extractors/ametller-native-pair'
import { parseVerifiedNativeFinancial, NATIVE_FINANCIAL_SUPPLIERS } from '@/lib/albaranes/extractors/verified-native-financial'
import { nativePdfPages } from '@/lib/albaranes/extractors/native-pdf-coordinate'
import { parseSanilecNativeDelivery, SANILEC_DELIVERY_PROFILE, type VerifiedSanilecDelivery } from '@/lib/albaranes/extractors/sanilec-native-delivery'
import type { VerifiedNativeFinancial } from '@/lib/albaranes/extractors/native-financial-types'
import { proposeMistralExtraction } from '@/lib/albaranes/pipeline/propose'
import { documentedInvoiceDate, financialEvidence } from '@/lib/albaranes/email-financial'
import { documentStockFullyRegistered } from '@/lib/albaranes/k5/fully-processed'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Job = { job_id: string; invoice_id: string; storage_bucket: string;
  storage_path: string; file_version_hash: string; extractor_version: string;
  correlation_id: string; replay_mode: 'live' | 'historical' }

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  const supplied = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (!secret || !supplied) return false
  const left = createHash('sha256').update(secret).digest()
  const right = createHash('sha256').update(supplied).digest()
  return timingSafeEqual(left, right)
}

function mimeForPath(path: string): string | null {
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg'
  if (/\.png$/i.test(path)) return 'image/png'
  if (/\.pdf$/i.test(path)) return 'application/pdf'
  return null
}

function retryable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : ''
  return /HTTP (429|5\d\d)|fetch failed|timeout|timed out|_unavailable|_insert_failed|auto_apply_failed/.test(message)
}

async function autoApplyFromJob(request: Request, job: Job, leaseToken: string,
  extractionId: string): Promise<Record<string, unknown>> {
  const payload = JSON.stringify({ jobId: job.job_id, leaseToken,
    invoiceId: job.invoice_id, extractionId })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', leaseToken)
    .update(`${timestamp}.${payload}`, 'utf8').digest('hex')
  const response = await fetch(new URL('/api/internal/albaranes/k5/auto-apply', request.url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-k5-timestamp': timestamp,
      'x-k5-signature': signature },
    body: payload,
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error('auto_apply_failed')
  const result = await response.json() as Record<string, unknown>
  if (result.ok !== true) throw new Error('auto_apply_failed')
  return result
}

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const mistralKey = process.env.MISTRAL_API_KEY
  if (!url || !serviceKey || !mistralKey) {
    return NextResponse.json({ error: 'Configuración de servidor incompleta' }, { status: 503 })
  }
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const leaseToken = randomUUID()
  const { data: claimed, error: claimError } = await db.rpc('claim_mistral_evidence_job', {
    p_lease_token: leaseToken, p_lease_seconds: 180,
  })
  if (claimError) return NextResponse.json({ error: 'Cola no disponible' }, { status: 503 })
  if (!claimed) return NextResponse.json({ ok: true, processed: false })
  const job = claimed as Job
  const started = Date.now()
  let extractionId: string | null = null
  let metrics: Record<string, unknown> = { extractor: 'mistral', model: MISTRAL_OCR_MODEL }

  try {
    if (job.extractor_version !== MISTRAL_EXTRACTOR_VERSION || job.storage_bucket !== 'albaranes') {
      throw new Error('job_version_invalid')
    }
    const mimeType = mimeForPath(job.storage_path)
    if (!mimeType) throw new Error('unsupported_file_format')
    const { data: original, error: downloadError } = await db.storage
      .from('albaranes').download(job.storage_path)
    if (downloadError || !original) throw new Error('source_file_unavailable')
    const bytes = new Uint8Array(await original.arrayBuffer())
    const hash = fileSha256(bytes)
    if (hash !== job.file_version_hash) throw new Error('source_hash_mismatch')

    const { data: previous, error: previousError } = await db.from('document_extractions')
      .select('id,raw_json_artifact,status').eq('invoice_id', job.invoice_id)
      .eq('file_version_hash', hash).eq('extractor_version', MISTRAL_EXTRACTOR_VERSION)
      .maybeSingle()
    if (previousError) throw new Error('extraction_cache_unavailable')

    let canonical: CanonicalDocument
    let nativeFinancial = false
    let nativeDelivery = false
    let nativeSource: 'ametller_native_pdf' | 'verified_native_pdf' | 'sanilec_native_delivery_pdf' | 'mistral_canonical' = 'mistral_canonical'
    let nativeKind: 'monthly_invoice' | 'other' | 'delivery_note' | null = null
    let nativeSupplier: number | null = null
    if (previous?.status === 'success') {
      const cachedArtifact = previous.raw_json_artifact as Record<string, unknown>
      const cachedResponse = cachedArtifact?.response as Record<string, unknown> | null
      if (cachedArtifact?.extractor === 'ametller_native_pdf') {
        nativeFinancial = true; nativeSource = 'ametller_native_pdf'; nativeKind = 'monthly_invoice'; nativeSupplier = 1
      } else if (cachedArtifact?.extractor === 'sanilec_native_delivery_pdf') {
        if (cachedResponse?.profile !== SANILEC_DELIVERY_PROFILE || Number(cachedResponse.supplier_id) !== 9
            || cachedResponse.document_kind !== 'delivery_note') throw new Error('native_cached_delivery_invalid')
        nativeDelivery = true; nativeSource = 'sanilec_native_delivery_pdf'; nativeKind = 'delivery_note'; nativeSupplier = 9
      } else if (cachedArtifact?.extractor === 'verified_native_pdf') {
        const kind = cachedResponse?.document_kind
        const supplier = Number(cachedResponse?.supplier_id)
        if ((kind !== 'monthly_invoice' && kind !== 'other') || !NATIVE_FINANCIAL_SUPPLIERS.has(supplier))
          throw new Error('native_cached_profile_invalid')
        nativeFinancial = true; nativeSource = 'verified_native_pdf'; nativeKind = kind; nativeSupplier = supplier
      }
      extractionId = previous.id
      canonical = canonicalDocumentSchema.parse(
        (previous.raw_json_artifact as Record<string, unknown>)?.canonical)
      metrics.cached = true
    } else {
      const { data: shadow, error: shadowError } = await db.from('document_shadow_extractions')
        .select('canonical_json,raw_json_artifact,metrics,model')
        .eq('file_sha256', hash).eq('extractor_version', MISTRAL_EXTRACTOR_VERSION)
        .eq('status', 'success').order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (shadowError) throw new Error('shadow_cache_unavailable')
      let response: unknown
      let model: string = MISTRAL_OCR_MODEL
      let native: ReturnType<typeof parseAmetllerNativeInvoice> | null = null
      let verifiedNative: VerifiedNativeFinancial | null = null
      let verifiedDelivery: VerifiedSanilecDelivery | null = null
      // Only a new email PDF for the confirmed Ametller supplier may use this
      // profile. A malformed native layout falls back to the existing reader.
      // Never replace an existing extraction or silently re-post receipts.
      if (mimeType === 'application/pdf') {
        const { data: candidate, error: candidateError } = await db
          .from('purchase_invoices').select('supplier_id,source,document_kind')
          .eq('id',job.invoice_id).single()
        if (candidateError) throw new Error('native_supplier_unavailable')
        if (candidate?.supplier_id === 9 && candidate.source === 'email'
          && (candidate.document_kind == null || candidate.document_kind === 'delivery_note')) {
          try { verifiedDelivery = parseSanilecNativeDelivery(await nativePdfPages(Buffer.from(bytes))) }
          catch { metrics.native_delivery_fallback = true }
        }
        if (candidate?.supplier_id === 1 && candidate?.source === 'email') {
          try {
            native = parseAmetllerNativeInvoice(await nativePdfLayout(Buffer.from(bytes)), {
              sellerTaxId: 'B67875112', buyerTaxId: 'B09761628',
            })
          } catch { metrics.native_fallback = true }
          if (native && candidate.document_kind && candidate.document_kind !== 'monthly_invoice')
            throw new Error('native_document_kind_conflict')
        } else if (!verifiedDelivery && candidate?.source === 'email' && NATIVE_FINANCIAL_SUPPLIERS.has(Number(candidate.supplier_id))
          && candidate.document_kind !== 'delivery_note') {
          try { verifiedNative = await parseVerifiedNativeFinancial(Buffer.from(bytes),Number(candidate.supplier_id)) }
          catch { metrics.native_fallback = true }
          if (verifiedNative && candidate.document_kind && candidate.document_kind !== verifiedNative.kind)
            throw new Error('native_document_kind_conflict')
        }
      }
      if (native) {
        nativeFinancial = true; nativeSource = 'ametller_native_pdf'; nativeKind = 'monthly_invoice'; nativeSupplier = 1
        canonical = native.canonical
        model = 'pdf2json-native-ametller-v1'
        response = { source: 'ametller_native_pdf', rows: native.rows,
          page_count: native.pageCount, delivery_count: native.deliveryCount,
          inventory_effects: false, original_document_sha256: hash }
        metrics = { ...metrics, extractor: 'ametller_native_pdf', model,
          cached:false, page_count:native.pageCount, delivery_count:native.deliveryCount }
      } else if (verifiedDelivery) {
        nativeDelivery = true; nativeSource = 'sanilec_native_delivery_pdf'; nativeKind = 'delivery_note'; nativeSupplier = 9
        canonical = verifiedDelivery.canonical
        model = 'pdf2json-' + SANILEC_DELIVERY_PROFILE
        response = { source:nativeSource, profile:SANILEC_DELIVERY_PROFILE, supplier_id:9,
          document_kind:'delivery_note', price_basis:'listed', rows:verifiedDelivery.rows,
          page_count:1, delivery_count:1, inventory_effects:false, original_document_sha256:hash }
        metrics = { ...metrics, extractor:nativeSource, model, cached:false, page_count:1 }
      } else if (verifiedNative) {
        nativeFinancial = true; nativeSource = 'verified_native_pdf'; nativeKind = verifiedNative.kind; nativeSupplier = verifiedNative.supplierId
        canonical = verifiedNative.canonical
        model = 'pdf2json-' + verifiedNative.profile
        response = { source: 'verified_native_pdf', profile: verifiedNative.profile, supplier_id: verifiedNative.supplierId,
          document_kind: verifiedNative.kind, price_basis: verifiedNative.priceBasis, rows: verifiedNative.rows,
          page_count: verifiedNative.pageCount, delivery_count: verifiedNative.deliveryCount, inventory_effects:false,
          original_document_sha256:hash }
        metrics = { ...metrics, extractor:'verified_native_pdf', model, cached:false, page_count:verifiedNative.pageCount }
      } else if (shadow) {
        canonical = canonicalDocumentSchema.parse(shadow.canonical_json)
        response = shadow.raw_json_artifact
        model = shadow.model
        metrics.cached = true
        metrics.shadow_reused = true
        metrics.usage_info = (shadow.metrics as Record<string, unknown>)?.usage_info ?? null
      } else {
        const extracted = await extractWithMistralPageBounded({ bytes, mimeType, apiKey: mistralKey,
          signal: AbortSignal.timeout(90_000) })
        canonical = extracted.canonical
        response = extracted.rawResponse
        model = extracted.model
        metrics.cached = false
        metrics.ocr_elapsed_ms = extracted.elapsedMs
        metrics.page_count = extracted.pageCount
        metrics.usage_info = extracted.usageInfo
      }
      const { data: inserted, error: insertError } = await db.from('document_extractions')
        .insert({ invoice_id: job.invoice_id, file_version_hash: hash,
          extractor_version: MISTRAL_EXTRACTOR_VERSION,
          raw_json_artifact: { extractor: nativeFinancial || nativeDelivery ? nativeSource : 'mistral', model, canonical, response },
          status: 'success' }).select('id').single()
      if (insertError || !inserted) throw new Error('extraction_insert_failed')
      extractionId = inserted.id
    }

    if (!extractionId) throw new Error('extraction_missing')
    const propose = () => proposeMistralExtraction({ db, invoiceId: job.invoice_id,
      extractionId: extractionId!, sourceHash: hash, canonical, correlationId: job.correlation_id,
      sourceKind: nativeSource })
    const earlierProposals = nativeFinancial || nativeDelivery ? null : await propose()
    // Independently read the economic total: receipt-to-stock is NOT expense
    // accounting, especially for the dedicated supplier "Otros".
    const { data: invoiceRow, error: invoiceLookupError } = await db
      .from('purchase_invoices')
      .select('id,supplier_id,source,document_kind,total_amount,base_amount,tax_amount,tax_rate,invoice_number,status')
      .eq('id', job.invoice_id).single()
    if (invoiceLookupError || !invoiceRow) throw new Error('invoice_financial_lookup_failed')
    const { data: supplierRow, error: supplierLookupError } = await db
      .from('suppliers').select('name').eq('id', invoiceRow.supplier_id).single()
    if (supplierLookupError || !supplierRow) throw new Error('supplier_financial_lookup_failed')
    const supplierName = String(supplierRow.name ?? '').trim().toLowerCase()
    const isOtherExpense = supplierName === 'otros'
    const evidence = financialEvidence(canonical)
    if (job.replay_mode === 'live' && invoiceRow.status !== 'discarded') {
      const patch: Record<string, unknown> = {}
      if (nativeFinancial || nativeDelivery) {
        if (!nativeKind || invoiceRow.supplier_id !== nativeSupplier || invoiceRow.source !== 'email'
          || (invoiceRow.document_kind && invoiceRow.document_kind !== nativeKind))
          throw new Error('native_document_kind_conflict')
        patch.document_kind=nativeKind
      }
      if (evidence && Number(invoiceRow.total_amount ?? 0) <= 0) {
        patch.total_amount = evidence.total_amount
        patch.base_amount = evidence.base_amount
        patch.tax_amount = evidence.tax_amount
        patch.tax_rate = evidence.tax_rate == null ? null : evidence.tax_rate / 100
      } else if (evidence && invoiceRow.source === 'email'
        && evidence.tax_unknown === false && evidence.tax_amount != null
        && invoiceRow.tax_amount == null
        && Math.abs(Number(invoiceRow.total_amount) - evidence.total_amount) < 0.01
        && Math.abs(Number(invoiceRow.base_amount) - evidence.total_amount) < 0.01) {
        // Repair previous gross-only evidence when the full VAT breakdown is
        // mathematically established. Never overwrite manually classified tax.
        patch.base_amount = evidence.base_amount
        patch.tax_amount = evidence.tax_amount
        patch.tax_rate = evidence.tax_rate == null ? null : evidence.tax_rate / 100
      }
      const invoiceNumber = (canonical.document_number_raw ?? '').trim()
      if (invoiceRow.source === 'email' && invoiceNumber.length >= 3
        && invoiceNumber.length < 96 && !/[<>]/.test(invoiceNumber)
        && (!invoiceRow.invoice_number || invoiceRow.invoice_number === 'PROCESANDO…')) {
        patch.invoice_number = invoiceNumber
      }
      const documentedDate = documentedInvoiceDate(canonical.document_date_raw)
      if (documentedDate && invoiceRow.source === 'email') {
        patch.invoice_date = documentedDate
      }
      if (Object.keys(patch).length) {
        let patchQuery = db.from('purchase_invoices')
          .update(patch).eq('id',job.invoice_id).neq('status','discarded')
        if (nativeFinancial || nativeDelivery) {
          patchQuery = patchQuery.eq('supplier_id',nativeSupplier).eq('source','email')
          patchQuery = invoiceRow.document_kind == null
            ? patchQuery.is('document_kind',null) : patchQuery.eq('document_kind',nativeKind)
        }
        const { data: patched, error: patchError } = await patchQuery.select('id')
        if (patchError || ((nativeFinancial || nativeDelivery) && patched?.length !== 1))
          throw new Error('financial_evidence_save_failed')
      }
    }

    if ((nativeFinancial || nativeDelivery) && job.replay_mode === 'live' && invoiceRow.status !== 'discarded') {
      const { data: emailProof, error: emailProofError } = await db.from('purchase_email_documents')
        .select('id,document_kind,content_sha256,supplier_id,status')
        .eq('invoice_id',job.invoice_id).maybeSingle()
      if (emailProofError || !emailProof || emailProof.content_sha256 !== hash || emailProof.supplier_id !== nativeSupplier
        || emailProof.status !== 'imported' || (emailProof.document_kind && emailProof.document_kind !== nativeKind))
        throw new Error('native_email_classification_unverified')
      if (emailProof.document_kind == null) {
        const { error: mailError } = await db.from('purchase_email_documents').update({document_kind:nativeKind})
          .eq('id',emailProof.id).eq('content_sha256',hash).is('document_kind',null)
        if (mailError) throw new Error('native_email_classification_failed')
      }
    }
    const proposals = earlierProposals ?? await propose()

    // Business rule: a received email delivery note represents goods already
    // delivered. Once OCR, supplier identity and stock units are verified,
    // register inventory automatically without any second human acceptance.
    // Scanner documents retain their existing automation setting. Monthly
    // invoices, unknown documents and 'Otros' never create duplicate stock.
    const emailDelivery = invoiceRow.source === 'email'
      && invoiceRow.document_kind === 'delivery_note'
    const autoAllowed = job.replay_mode === 'live'
      && !isOtherExpense
      && !nativeFinancial && !nativeDelivery
      && invoiceRow.document_kind !== 'monthly_invoice'
      && invoiceRow.document_kind !== 'other'
      && (emailDelivery || process.env.ALBARAN_AUTO_RECEIPT_MISTRAL === 'enabled')
      && !proposals.requiresHumanReview
      && (proposals.skipped == null || proposals.skipped === 'already_received')
    let auto = autoAllowed
      ? await autoApplyFromJob(request, job, leaseToken, extractionId)
      : null
    if (nativeDelivery && job.replay_mode === 'live' && !proposals.requiresHumanReview
      && (proposals.skipped == null || proposals.skipped === 'already_received')) {
      const { data: activeRows, error: activeError } = await db.from('purchase_invoice_lines')
        .select('id,interpretation_proposal_id,status').eq('invoice_id',job.invoice_id)
        .is('superseded_by_extraction_id',null)
      if (activeError) throw new Error('native_delivery_active_lines_unavailable')
      const { data: candidates, error: candidateError } = await db.from('purchase_interpretation_proposals')
        .select('id,status').eq('document_extraction_id',extractionId)
      if (candidateError) throw new Error('native_delivery_proposals_unavailable')
      const candidatesById = new Map((candidates ?? []).map(row=>[row.id,row.status]))
      const blocked:Array<Record<string,unknown>>=[]
      let applied=0,eligible=0,priceReview=0,formatCosts=0
      for (const row of activeRows ?? []) {
        const proposalId=row.interpretation_proposal_id
        if (!proposalId || candidatesById.get(proposalId)!=='ready_for_review') {
          blocked.push({proposalId,lineId:row.id,reason:'proposal_not_ready'})
          continue
        }
        eligible++
        const { data: preview,error: previewError }=await db.rpc('apply_sanilec_native_delivery_receipt',{p_proposal_id:proposalId,p_dry_run:true})
        if (previewError || preview?.ok!==true || preview?.proposal_validated!==true) {
          blocked.push({proposalId,lineId:row.id,reason:preview?.code ?? previewError?.code ?? 'native_receipt_preview_failed'})
          continue
        }
        const { data: result,error: resultError }=await db.rpc('apply_sanilec_native_delivery_receipt',{p_proposal_id:proposalId,p_dry_run:false})
        if (resultError || result?.ok!==true || result?.proposal_validated!==true) {
          blocked.push({proposalId,lineId:row.id,reason:result?.code ?? resultError?.code ?? 'native_receipt_commit_failed'})
          continue
        }
        applied++
        if(result.idempotent!==true && !result.price_changed && !result.price_locked
          && Number(result.price_before)>0 && Math.abs(Number(result.normalized_unit_price)-Number(result.price_before))/Number(result.price_before)>.25) {
          // A verified, previously mistaken roll-to-metre conversion may be
          // corrected after posting the physical receipt, using two original
          // delivery notes. All other large changes remain review-only.
          const {data:formatPreview,error:formatPreviewError}=await db.rpc('apply_verified_sanilec_roll_cost',{p_proposal_id:proposalId,p_dry_run:true})
          if(!formatPreviewError && formatPreview?.ok===true && formatPreview.reason==='eligible'){
            const {data:formatResult,error:formatError}=await db.rpc('apply_verified_sanilec_roll_cost',{p_proposal_id:proposalId,p_dry_run:false})
            if(!formatError && formatResult?.reason==='applied')formatCosts++
            else priceReview++
          }else priceReview++
        }
      }
      auto={applied,eligible,blocked,largePriceChanges:[],native_price_review_count:priceReview,native_format_costs_applied:formatCosts}
    }
    // Monthly financial evidence updates only the canonical purchase cost,
    // never stock. The database validates source, mapping, freshness and locks.
    let nativeCosts: Record<string, unknown> | null = null
    if (nativeFinancial && job.replay_mode === 'live' && !proposals.skipped) {
      const { data: result, error: resultError } = await db.rpc(nativeSource === 'ametller_native_pdf' ? 'apply_native_invoice_costs' : 'apply_verified_financial_costs', {
        p_invoice_id: job.invoice_id, p_extraction_id: extractionId, p_dry_run: false,
      })
      if (resultError || result?.ok !== true) throw new Error('native_cost_write_unavailable')
      nativeCosts = result
    }
    metrics = { ...metrics, duration_ms: Date.now() - started,
      line_count: canonical.lines.length, mapped_line_count: proposals.ready,
      auto_applied_line_count: Number(auto?.applied ?? 0),
      significant_price_change_count: Array.isArray(auto?.largePriceChanges)
        ? auto.largePriceChanges.length : 0,
      exception_count: Array.isArray(auto?.blocked) ? auto.blocked.length : proposals.exceptions,
      auto_block_reason: typeof auto?.reason === 'string' ? auto.reason : null,
      auto_block_reasons: Array.isArray(auto?.blocked) ? auto.blocked.reduce((acc:Record<string,number>,b:Record<string,unknown>)=>{
        const reason=typeof b.reason==='string' ? b.reason : 'unknown'
        acc[reason]=(acc[reason]??0)+1;return acc
      },{}) : null,
      proposal_count: proposals.created, skipped: proposals.skipped ?? null,
      native_costs: nativeCosts, native_price_review_count: Number(auto?.native_price_review_count ?? 0), native_format_costs_applied: Number(auto?.native_format_costs_applied ?? 0) }
    const { error: completeError } = await db.rpc('complete_mistral_evidence_job', {
      p_job_id: job.job_id, p_lease_token: leaseToken,
      p_evidence_extraction_id: extractionId, p_succeeded: true,
      p_metrics: metrics, p_error: null, p_retryable: false,
    })
    if (completeError) throw new Error('job_completion_failed')
    // The invoice is physically delivered on arrival. Once every product
    // has an idempotent stock movement, mark the document processed instead
    // of leaving 'pending_mapping' (which incorrectly suggests user action).
    if (job.replay_mode === 'live' && auto && auto.reason == null && !isOtherExpense) {
      const [activeLines, savedReceipts] = await Promise.all([
        db.from('purchase_invoice_lines').select('id,status')
          .eq('invoice_id',job.invoice_id).is('superseded_by_extraction_id',null),
        db.from('purchase_receipt_confirmations')
          .select('purchase_invoice_line_id,stock_movement_id')
          .eq('purchase_invoice_id',job.invoice_id),
      ])
      if (!activeLines.error && !savedReceipts.error
        && documentStockFullyRegistered(activeLines.data ?? [],savedReceipts.data ?? [])) {
        const { error: markError } = await db.from('purchase_invoices')
          .update({ status: 'mapped' }).eq('id',job.invoice_id)
          .in('status',['processing','pending_mapping'])
        if (markError) console.error('[mistral] Could not mark fully received document:', markError.code)
      } else if (activeLines.error || savedReceipts.error) {
        console.error('[mistral] Could not verify full stock posting:', {
          lines: activeLines.error?.code, confirmations: savedReceipts.error?.code,
        })
      }
    }
    // A valid Otros ticket is an expense even without mapped ingredients.
    // Never count an empty/failed extraction as a paid purchase.
    if (job.replay_mode === 'live' && isOtherExpense && evidence) {
      const { error: expensesError } = await db.from('purchase_invoices')
        .update({ status: 'mapped' })
        .eq('id', job.invoice_id).eq('status','pending_mapping')
        .gt('total_amount',0)
      if (expensesError) throw new Error('expense_status_save_failed')
    }
    return NextResponse.json({ ok: true, processed: true, jobId: job.job_id,
      extractionId, metrics })
  } catch (error) {
    const code = error instanceof Error ? error.message : 'unexpected_error'
    const safeCode = /^[a-z_]+$/.test(code) || /^Mistral OCR devolvió HTTP \d{3}$/.test(code)
      ? code : 'processing_failed'
    const isRetryable = retryable(error)
    metrics = { ...metrics, duration_ms: Date.now() - started, error: safeCode }
    await db.rpc('complete_mistral_evidence_job', {
      p_job_id: job.job_id, p_lease_token: leaseToken,
      p_evidence_extraction_id: extractionId, p_succeeded: false,
      p_metrics: metrics, p_error: safeCode, p_retryable: isRetryable,
    })
    return NextResponse.json({ ok: false, jobId: job.job_id, error: safeCode,
      retryScheduled: isRetryable }, { status: 502 })
  }
}

export const GET = POST

