CREATE OR REPLACE FUNCTION private.apply_verified_financial_cost(p_proposal_id uuid, p_dry_run boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 p public.purchase_interpretation_proposals%ROWTYPE;
 i public.purchase_invoices%ROWTYPE;
 e public.document_extractions%ROWTYPE;
 m public.purchase_mapping_versions%ROWTYPE;
 g public.ingredients%ROWTYPE;
 h public.ingredient_price_history%ROWTYPE;
 v_row jsonb; v_lines jsonb; v_date date; v_key text; v_price numeric; v_old numeric;
 v_actor uuid; v_line uuid; v_support_count integer:=0; v_conflicting boolean;
BEGIN
 IF (auth.role() IS DISTINCT FROM 'service_role' AND session_user<>'postgres') OR p_dry_run IS NULL THEN
  RETURN jsonb_build_object('ok',false,'reason','forbidden');
 END IF;
 SELECT * INTO p FROM public.purchase_interpretation_proposals WHERE id=p_proposal_id;
 IF NOT FOUND OR p.status<>'ready_for_review' OR p.supplier_id NOT IN (2,5,8,9,10,11,13)
 OR p.provenance->>'source' IS DISTINCT FROM 'verified_native_pdf'
 OR p.provenance->>'economic_effects' IS DISTINCT FROM 'false'
 OR cardinality(p.review_reasons)<>0 OR cardinality(p.warnings)<>0 OR p.source_row_index IS NULL
 THEN RETURN jsonb_build_object('ok',false,'reason','proposal_not_verified'); END IF;
 SELECT * INTO i FROM public.purchase_invoices WHERE id=p.purchase_invoice_id FOR KEY SHARE;
 IF NOT FOUND OR i.supplier_id IS DISTINCT FROM p.supplier_id OR i.source<>'email' OR i.document_kind IS DISTINCT FROM (CASE WHEN i.supplier_id=8 THEN 'other' ELSE 'monthly_invoice' END)
 OR i.status IN ('discarded','ocr_failed') OR i.duplicate_of_invoice_id IS NOT NULL
 OR i.content_sha256 IS DISTINCT FROM p.source_file_hash
 OR NOT EXISTS(SELECT 1 FROM public.purchase_email_documents d JOIN public.purchase_supplier_sender_addresses a
 ON a.supplier_id=d.supplier_id AND lower(a.sender_email)=lower(d.sender_email) AND a.confirmed_by_owner
 WHERE d.invoice_id=i.id AND d.supplier_id=i.supplier_id AND d.status='imported'
 AND d.content_sha256=i.content_sha256 AND d.document_kind=i.document_kind)
 THEN RETURN jsonb_build_object('ok',false,'reason','invoice_not_verified'); END IF;
 SELECT * INTO e FROM public.document_extractions WHERE id=p.document_extraction_id AND invoice_id=i.id;
 IF NOT FOUND OR e.status<>'success' OR e.file_version_hash<>p.source_file_hash
 OR e.extractor_version NOT IN ('mistral-ocr-4-1-document-observation-v2','verified-native-financial-invoice-v1')
 OR e.raw_json_artifact->>'extractor' IS DISTINCT FROM 'verified_native_pdf'
 OR (e.raw_json_artifact->'response'->>'supplier_id')::bigint IS DISTINCT FROM i.supplier_id
 OR e.raw_json_artifact->'response'->>'document_kind' IS DISTINCT FROM i.document_kind
 OR e.raw_json_artifact->'response'->>'profile' IS DISTINCT FROM (CASE i.supplier_id WHEN 2 THEN 'panabad_financial_v1' WHEN 5 THEN 'abril_financial_v1' WHEN 8 THEN 'serhs_financial_v1' WHEN 9 THEN 'sanilec_financial_v1' WHEN 10 THEN 'froneri_financial_v1' WHEN 11 THEN 'sant_aniol_financial_v1' WHEN 13 THEN 'hielo_financial_v1' END)
 OR e.raw_json_artifact->'response'->>'inventory_effects' IS DISTINCT FROM 'false'
 OR e.raw_json_artifact->'response'->>'original_document_sha256' IS DISTINCT FROM p.source_file_hash
 OR e.raw_json_artifact->'canonical'->'lines'->p.source_row_index IS DISTINCT FROM p.observed
 OR (e.raw_json_artifact->'canonical'->>'subtotal_raw')::numeric IS DISTINCT FROM i.base_amount
 OR (e.raw_json_artifact->'canonical'->>'tax_raw')::numeric IS DISTINCT FROM i.tax_amount
 OR (e.raw_json_artifact->'canonical'->>'total_raw')::numeric IS DISTINCT FROM i.total_amount
 THEN RETURN jsonb_build_object('ok',false,'reason','source_not_verified'); END IF;
 v_lines:=e.raw_json_artifact->'response'->'rows';
 v_row:=v_lines->p.source_row_index;
 IF v_row IS NULL OR v_row->>'supplierProductCode' IS DISTINCT FROM p.observed->>'supplier_product_code_raw'
 OR v_row->>'description' IS DISTINCT FROM p.observed->>'description_raw'
 OR v_row->>'quantity' IS DISTINCT FROM p.observed->>'quantity_raw'
 OR v_row->>'unitPrice' IS DISTINCT FROM p.observed->>'unit_price_raw'
 OR v_row->>'netAmount' IS DISTINCT FROM p.observed->>'line_total_raw'
 OR v_row->>'billingUnit' IS DISTINCT FROM p.observed->>'billing_unit_raw'
 OR (i.supplier_id NOT IN (8,13) AND COALESCE(v_row->>'deliveryNoteDate','') !~ '^\d{4}-\d{2}-\d{2}$')
 OR COALESCE(v_row->>'unitPrice','') !~ '^\d+(\.\d{1,6})?$'
 OR COALESCE(v_row->>'quantity','') !~ '^\d+(\.\d{1,6})?$'
 OR COALESCE(v_row->>'netAmount','') !~ '^\d+(\.\d{1,2})?$'
 THEN RETURN jsonb_build_object('ok',false,'reason','source_row_mismatch'); END IF;
 IF i.supplier_id=13 THEN
  IF COALESCE(v_row->>'financialPeriodStart','') !~ '^\d{4}-\d{2}-\d{2}$'
   OR COALESCE(v_row->>'financialPeriodEnd','') !~ '^\d{4}-\d{2}-\d{2}$'
   OR v_row->>'deliveryNoteDate' IS NOT NULL OR v_row->>'deliveryNoteNumber' IS NOT NULL
   OR e.raw_json_artifact->'canonical'->>'document_date_raw' IS NOT NULL
   OR (v_row->>'financialPeriodStart')::date<>date_trunc('month',(v_row->>'financialPeriodStart')::date)::date
   OR (v_row->>'financialPeriodEnd')::date<>(date_trunc('month',(v_row->>'financialPeriodStart')::date)+interval '1 month - 1 day')::date
  THEN RETURN jsonb_build_object('ok',false,'reason','source_period_mismatch'); END IF;
  v_date:=(v_row->>'financialPeriodEnd')::date;
 ELSE v_date:=COALESCE((v_row->>'deliveryNoteDate')::date,i.invoice_date); END IF;
 IF v_date>i.invoice_date OR (v_row->>'quantity')::numeric<=0 OR (v_row->>'unitPrice')::numeric<=0
 OR (v_row->>'netAmount')::numeric<=0
 THEN RETURN jsonb_build_object('ok',true,'reason','free_or_credit_no_cost'); END IF;
 IF i.supplier_id=2 THEN
  -- Panabad prints a gross case price and an explicit commercial percent.
  -- Reconcile the original amount before using the actual net / billed cases.
  IF v_row->>'priceBasis' IS DISTINCT FROM 'line_net'
     OR v_row->>'rawDiscountIsPercent' IS DISTINCT FROM 'true'
     OR COALESCE(v_row->>'rawDiscount','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
     OR p.observed->>'discount_raw' IS DISTINCT FROM v_row->>'rawDiscount'
     OR p.observed->>'discount_header_raw' IS DISTINCT FROM 'Dto. %'
  THEN RETURN jsonb_build_object('ok',false,'reason','source_discount_mismatch'); END IF;
  IF (v_row->>'rawDiscount')::numeric>100
     OR abs((v_row->>'quantity')::numeric*(v_row->>'unitPrice')::numeric*(1-(v_row->>'rawDiscount')::numeric/100)-(v_row->>'netAmount')::numeric)>0.01
  THEN RETURN jsonb_build_object('ok',false,'reason','source_math_mismatch'); END IF;
 ELSIF i.supplier_id=13 THEN
  -- Hielo Fenix states one product, a truncated unit price and a gross line
  -- amount; the exact VAT-exclusive base is independently printed.
  IF jsonb_array_length(v_lines)<>1 OR v_row->>'priceBasis' IS DISTINCT FROM 'line_net'
     OR v_row->>'supplierProductCode' IS NOT NULL OR v_row->>'billingUnit' IS NOT NULL
     OR COALESCE(v_row->>'description','') !~ '^Glaçons [0-9]{2}gr$'
     OR COALESCE(v_row->>'printedUnitPrice','') !~ '^\d+\.\d{2}$'
     OR COALESCE(v_row->>'grossAmount','') !~ '^\d+\.\d{2}$'
     OR COALESCE(v_row->>'quantity','') !~ '^\d+$'
     OR COALESCE(v_row->>'vatRate','') !~ '^\d{1,2}$'
     OR p.observed->>'tax_rate_raw' IS DISTINCT FROM v_row->>'vatRate'
  THEN RETURN jsonb_build_object('ok',false,'reason','source_ice_format_mismatch'); END IF;
  IF (v_row->>'netAmount')::numeric IS DISTINCT FROM i.base_amount
     OR abs((v_row->>'grossAmount')::numeric-i.total_amount)>0.01
     OR abs(i.tax_amount-round(i.base_amount*(v_row->>'vatRate')::numeric/100,2))>0.01
     OR i.base_amount+i.tax_amount<>i.total_amount
     OR trunc(i.base_amount/(v_row->>'quantity')::numeric,2)<>(v_row->>'printedUnitPrice')::numeric
     OR round(i.base_amount/(v_row->>'quantity')::numeric,6)<>(v_row->>'unitPrice')::numeric
  THEN RETURN jsonb_build_object('ok',false,'reason','source_math_mismatch'); END IF;
 ELSIF i.supplier_id=8 THEN
  IF v_row->>'priceBasis' IS DISTINCT FROM 'line_net' OR abs((v_row->>'quantity')::numeric*(v_row->>'unitPrice')::numeric-(v_row->>'netAmount')::numeric)>(v_row->>'quantity')::numeric*0.005+0.01
  THEN RETURN jsonb_build_object('ok',false,'reason','source_math_mismatch');END IF;
 ELSE
  IF v_row->>'priceBasis' IS DISTINCT FROM 'listed' OR abs((v_row->>'quantity')::numeric*(v_row->>'unitPrice')::numeric-(v_row->>'netAmount')::numeric)>0.01
  THEN RETURN jsonb_build_object('ok',false,'reason','source_math_mismatch');END IF;
 END IF;
 SELECT id INTO v_line FROM public.purchase_invoice_lines WHERE invoice_id=i.id
 AND interpretation_proposal_id=p.id AND superseded_by_extraction_id IS NULL
 AND mapped_ingredient_id=p.ingredient_id AND status='mapped'
 AND quantity IS NOT DISTINCT FROM p.line_quantity AND unit_price IS NOT DISTINCT FROM p.observed_unit_price
 AND total_price IS NOT DISTINCT FROM p.line_total AND line_unit IS NOT DISTINCT FROM p.line_unit FOR UPDATE;
 IF NOT FOUND OR EXISTS (SELECT 1 FROM public.purchase_receipt_confirmations WHERE purchase_invoice_id=i.id)
 THEN RETURN jsonb_build_object('ok',false,'reason','line_not_eligible'); END IF;
 SELECT * INTO g FROM public.ingredients WHERE id=p.ingredient_id FOR UPDATE;
 IF NOT FOUND OR g.archived_at IS NOT NULL OR g.price_locked THEN
  RETURN jsonb_build_object('ok',true,'reason','locked_or_archived'); END IF;
 SELECT * INTO m FROM public.purchase_mapping_versions WHERE id=p.mapping_version_id FOR KEY SHARE;
 IF NOT FOUND OR m.ingredient_id<>g.id OR m.supplier_id IS DISTINCT FROM i.supplier_id
 OR NOT (m.status='confirmed' OR (m.status='proposed' AND m.legacy_mapping_id IS NOT NULL
 AND m.idempotency_key='k5-legacy-import:'||m.legacy_mapping_id::text))
 OR private.mapping_has_reusable_successor(m.id)
 OR m.conversion_factor IS NULL OR m.conversion_factor<=0
 OR p.purchase_unit IS DISTINCT FROM g.purchase_unit OR p.base_unit IS DISTINCT FROM g.base_unit
 OR COALESCE(p.interpreted->>'match_source','') NOT IN ('code','exact_name','alias')
 OR COALESCE((p.interpreted->>'match_score')::numeric,0)<0.95
 OR (i.supplier_id=13 AND (m.line_billing_unit<>'bossa' OR m.conversion_factor<>2 OR m.line_content_qty<>2 OR m.line_content_unit<>'kg' OR g.purchase_unit<>'kg' OR m.supplier_item_name<>v_row->>'description'))
 OR p.line_unit IS DISTINCT FROM m.line_billing_unit
 OR p.line_quantity IS DISTINCT FROM (v_row->>'quantity')::numeric
 OR p.line_total IS DISTINCT FROM (v_row->>'netAmount')::numeric
 OR p.purchase_quantity IS DISTINCT FROM p.line_quantity*m.conversion_factor
 THEN RETURN jsonb_build_object('ok',false,'reason','mapping_changed'); END IF;
 v_price:=round((CASE WHEN i.supplier_id IN (2,8,13) THEN (v_row->>'netAmount')::numeric/(v_row->>'quantity')::numeric ELSE (v_row->>'unitPrice')::numeric END)/m.conversion_factor,8);
 IF v_price<=0 OR v_price>1000000 THEN RETURN jsonb_build_object('ok',false,'reason','invalid_price'); END IF;
 -- A document may contain the same ingredient on several delivery notes.
 -- Prefer the latest actual delivery date, not the monthly invoice date.
 IF EXISTS (SELECT 1 FROM public.purchase_interpretation_proposals q JOIN public.purchase_invoice_lines l
 ON l.interpretation_proposal_id=q.id AND l.superseded_by_extraction_id IS NULL
 WHERE q.document_extraction_id=e.id AND q.ingredient_id=g.id AND q.id<>p.id
 AND q.status='ready_for_review'
 AND COALESCE((v_lines->q.source_row_index->>'deliveryNoteDate')::date,i.invoice_date)>v_date)
 THEN RETURN jsonb_build_object('ok',true,'reason','older_document_line'); END IF;
 SELECT EXISTS (SELECT 1 FROM public.purchase_interpretation_proposals q
 JOIN public.purchase_invoice_lines l ON l.interpretation_proposal_id=q.id AND l.superseded_by_extraction_id IS NULL
 JOIN public.purchase_mapping_versions qm ON qm.id=q.mapping_version_id
 WHERE q.document_extraction_id=e.id AND q.ingredient_id=g.id AND q.status='ready_for_review'
 AND COALESCE((v_lines->q.source_row_index->>'deliveryNoteDate')::date,i.invoice_date)=v_date
 AND round((CASE WHEN i.supplier_id IN (2,8,13) THEN (v_lines->q.source_row_index->>'netAmount')::numeric/nullif((v_lines->q.source_row_index->>'quantity')::numeric,0) ELSE (v_lines->q.source_row_index->>'unitPrice')::numeric END)/nullif(qm.conversion_factor,0),8) IS DISTINCT FROM v_price)
 INTO v_conflicting;
 IF v_conflicting THEN RETURN jsonb_build_object('ok',true,'reason','same_day_price_conflict'); END IF;
 -- Never apply a stale cost when a separate receipt or a newer document
 -- already provides a price, or when the latest manual entry is newer.
 IF EXISTS (SELECT 1 FROM public.purchase_receipt_confirmations r JOIN public.purchase_invoices ri
 ON ri.id=r.purchase_invoice_id WHERE r.ingredient_id=g.id AND (ri.invoice_date>=v_date OR ri.invoice_date IS NULL))
 THEN RETURN jsonb_build_object('ok',true,'reason','same_or_newer_receipt'); END IF;
 IF EXISTS (SELECT 1 FROM public.purchase_interpretation_proposals q
 JOIN public.purchase_invoice_lines l ON l.interpretation_proposal_id=q.id AND l.superseded_by_extraction_id IS NULL
 JOIN public.purchase_invoices qi ON qi.id=q.purchase_invoice_id
 WHERE l.mapped_ingredient_id=g.id AND qi.id<>i.id
 AND qi.status NOT IN ('discarded','ocr_failed') AND qi.duplicate_of_invoice_id IS NULL
 AND qi.invoice_date>v_date)
 THEN RETURN jsonb_build_object('ok',true,'reason','newer_document'); END IF;
 SELECT * INTO h FROM public.ingredient_price_history WHERE ingredient_id=g.id ORDER BY changed_at DESC NULLS LAST,id DESC LIMIT 1;
 IF FOUND AND (h.new_price IS DISTINCT FROM g.current_price OR
 (h.source='manual' AND (h.changed_at IS NULL OR h.changed_at::date>=v_date)) OR
 (h.source='native_invoice_evidence' AND COALESCE(h.provenance->>'delivery_date','9999-12-31')>=v_date::text))
 THEN RETURN jsonb_build_object('ok',true,'reason','newer_or_manual_price'); END IF;
 IF NOT FOUND AND g.updated_at IS NOT NULL AND g.updated_at::date>=v_date
 THEN RETURN jsonb_build_object('ok',true,'reason','untracked_recent_price'); END IF;
 v_key:='verified-financial-cost-v1:'||p.id::text;
 IF EXISTS (SELECT 1 FROM public.ingredient_price_history WHERE idempotency_key=v_key)
 THEN RETURN jsonb_build_object('ok',true,'reason','already_applied'); END IF;
 v_old:=g.current_price;
 IF v_old=v_price THEN RETURN jsonb_build_object('ok',true,'reason','unchanged'); END IF;
 IF v_old<=0 OR abs(v_price-v_old)>v_old*0.25 THEN
  -- Significant changes need corroboration from distinct physical delivery
  -- notes, not duplicated copies of one invoice. Each line is a reconciled
  -- native observation with current matching identity, unit and price.
  SELECT count(DISTINCT COALESCE(qe.raw_json_artifact->'response'->'rows'->q.source_row_index->>'deliveryNoteNumber',qi.invoice_number||':'||qi.invoice_date::text))
  INTO v_support_count
  FROM public.purchase_interpretation_proposals q
  JOIN public.purchase_invoice_lines ql ON ql.interpretation_proposal_id=q.id AND ql.superseded_by_extraction_id IS NULL
  JOIN public.purchase_invoices qi ON qi.id=q.purchase_invoice_id
  JOIN public.document_extractions qe ON qe.id=q.document_extraction_id AND qe.invoice_id=qi.id
  JOIN public.purchase_mapping_versions qm ON qm.id=q.mapping_version_id
  WHERE q.ingredient_id=g.id AND qm.ingredient_id=g.id AND qm.supplier_id=i.supplier_id
  AND qi.supplier_id=i.supplier_id AND qi.source='email' AND qi.document_kind=i.document_kind
  AND qi.status NOT IN ('discarded','ocr_failed') AND qi.duplicate_of_invoice_id IS NULL
  AND qe.status='success' AND qe.file_version_hash=qi.content_sha256 AND q.source_file_hash=qe.file_version_hash
  AND qe.raw_json_artifact->>'extractor'='verified_native_pdf'
  AND qe.raw_json_artifact->'response'->>'inventory_effects'='false'
  AND qe.raw_json_artifact->'canonical'->'lines'->q.source_row_index=q.observed
  AND q.provenance->>'source'='verified_native_pdf' AND q.status='ready_for_review'
  AND cardinality(q.review_reasons)=0 AND cardinality(q.warnings)=0
  AND ql.status='mapped' AND ql.mapped_ingredient_id=g.id
  AND q.observed->>'supplier_product_code_raw'=p.observed->>'supplier_product_code_raw'
  AND q.observed->>'billing_unit_raw'=p.observed->>'billing_unit_raw'
  AND q.purchase_unit=g.purchase_unit AND qm.conversion_factor=m.conversion_factor
  AND (qm.status='confirmed' OR (qm.status='proposed' AND qm.legacy_mapping_id IS NOT NULL AND qm.idempotency_key='k5-legacy-import:'||qm.legacy_mapping_id::text))
  AND NOT private.mapping_has_reusable_successor(qm.id)
  AND COALESCE((qe.raw_json_artifact->'response'->'rows'->q.source_row_index->>'deliveryNoteDate')::date,qi.invoice_date) BETWEEN v_date-30 AND v_date
  AND round((CASE WHEN i.supplier_id IN (2,8,13) THEN (q.observed->>'line_total_raw')::numeric/nullif((q.observed->>'quantity_raw')::numeric,0) ELSE (q.observed->>'unit_price_raw')::numeric END)/nullif(qm.conversion_factor,0),8)=v_price;
  IF v_support_count<2 THEN RETURN jsonb_build_object('ok',true,'reason','large_delta_review','previous',v_old,'proposed',v_price);END IF;
 END IF;
 SELECT profile_id INTO v_actor FROM private.purchase_receipt_automation_actor WHERE singleton;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','automation_actor_unconfigured'); END IF;
 IF p_dry_run THEN RETURN jsonb_build_object('ok',true,'reason','eligible','previous',v_old,'proposed',v_price); END IF;
 PERFORM set_config('app.native_invoice_cost_price_write','on',true);
 UPDATE public.ingredients SET current_price=v_price,updated_at=now() WHERE id=g.id AND current_price=v_old AND NOT price_locked;
 IF NOT FOUND THEN RAISE EXCEPTION 'native_cost_concurrent_write'; END IF;
 PERFORM set_config('app.native_invoice_cost_price_write','off',true);
 INSERT INTO public.ingredient_price_history(ingredient_id,old_price,new_price,changed_by,changed_at,source,
 purchase_invoice_id,purchase_invoice_line_id,mapping_version_id,idempotency_key,provenance)
 VALUES(g.id,v_old,v_price,v_actor,now(),'native_invoice_evidence',i.id,v_line,m.id,v_key,
 jsonb_build_object('schema_version','verified-financial-cost-v1','document_extraction_id',e.id,
 'proposal_id',p.id,'original_document_sha256',e.file_version_hash,'delivery_date',v_date,
 'delivery_note',v_row->>'deliveryNoteNumber','inventory_effects',false,'corroborating_delivery_notes',v_support_count));
 RETURN jsonb_build_object('ok',true,'reason','applied','previous',v_old,'proposed',v_price);
END; $function$;

