-- A third, explicitly scoped canonical price writer. It never writes stock.
-- All caller roles except the internal service are denied; every amount is
-- derived from immutable, reconciled native evidence and current mapping facts.
CREATE OR REPLACE FUNCTION private.guard_canonical_ingredient_price_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF OLD.current_price IS NOT DISTINCT FROM NEW.current_price THEN RETURN NEW; END IF;
 IF COALESCE(current_setting('app.receipt_confirmation_price_write',true),'')='on'
 OR COALESCE(current_setting('app.manual_ingredient_price_write',true),'')='on'
 OR (current_user='postgres' AND COALESCE(current_setting('app.native_invoice_cost_price_write',true),'')='on')
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'CANONICAL_PRICE_WRITER_ONLY: use apply_receipt_line, set_ingredient_current_price or verified native invoice evidence';
END; $$;

CREATE OR REPLACE FUNCTION private.apply_native_invoice_cost(p_proposal_id uuid,p_dry_run boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 p public.purchase_interpretation_proposals%ROWTYPE;
 i public.purchase_invoices%ROWTYPE;
 e public.document_extractions%ROWTYPE;
 m public.purchase_mapping_versions%ROWTYPE;
 g public.ingredients%ROWTYPE;
 h public.ingredient_price_history%ROWTYPE;
 v_row jsonb; v_lines jsonb; v_date date; v_key text; v_price numeric; v_old numeric;
 v_actor uuid; v_line uuid; v_next_row integer; v_conflicting boolean;
BEGIN
 IF (auth.role() IS DISTINCT FROM 'service_role' AND session_user<>'postgres') OR p_dry_run IS NULL THEN
  RETURN jsonb_build_object('ok',false,'reason','forbidden');
 END IF;
 SELECT * INTO p FROM public.purchase_interpretation_proposals WHERE id=p_proposal_id;
 IF NOT FOUND OR p.status<>'ready_for_review' OR p.supplier_id<>1
 OR p.provenance->>'source' IS DISTINCT FROM 'ametller_native_pdf'
 OR p.provenance->>'economic_effects' IS DISTINCT FROM 'false'
 OR cardinality(p.review_reasons)<>0 OR cardinality(p.warnings)<>0 OR p.source_row_index IS NULL
 THEN RETURN jsonb_build_object('ok',false,'reason','proposal_not_verified'); END IF;
 SELECT * INTO i FROM public.purchase_invoices WHERE id=p.purchase_invoice_id FOR KEY SHARE;
 IF NOT FOUND OR i.supplier_id<>1 OR i.source<>'email' OR i.document_kind IS DISTINCT FROM 'monthly_invoice'
 OR i.status IN ('discarded','ocr_failed') OR i.duplicate_of_invoice_id IS NOT NULL
 OR i.content_sha256 IS DISTINCT FROM p.source_file_hash
 THEN RETURN jsonb_build_object('ok',false,'reason','invoice_not_verified'); END IF;
 SELECT * INTO e FROM public.document_extractions WHERE id=p.document_extraction_id AND invoice_id=i.id;
 IF NOT FOUND OR e.status<>'success' OR e.file_version_hash<>p.source_file_hash
 OR e.extractor_version NOT IN ('mistral-ocr-4-1-document-observation-v2','ametller-native-pdf-invoice-v1')
 OR e.raw_json_artifact->>'extractor' IS DISTINCT FROM 'ametller_native_pdf'
 OR e.raw_json_artifact->'response'->>'inventory_effects' IS DISTINCT FROM 'false'
 OR e.raw_json_artifact->'response'->>'original_document_sha256' IS DISTINCT FROM p.source_file_hash
 OR e.raw_json_artifact->'canonical'->'lines'->p.source_row_index IS DISTINCT FROM p.observed
 THEN RETURN jsonb_build_object('ok',false,'reason','source_not_verified'); END IF;
 v_lines:=e.raw_json_artifact->'response'->'rows';
 v_row:=v_lines->p.source_row_index;
 IF v_row IS NULL OR v_row->>'supplierProductCode' IS DISTINCT FROM p.observed->>'supplier_product_code_raw'
 OR v_row->>'description' IS DISTINCT FROM p.observed->>'description_raw'
 OR v_row->>'quantity' IS DISTINCT FROM p.observed->>'quantity_raw'
 OR v_row->>'unitPrice' IS DISTINCT FROM p.observed->>'unit_price_raw'
 OR v_row->>'netAmount' IS DISTINCT FROM p.observed->>'line_total_raw'
 OR v_row->>'billingUnit' IS DISTINCT FROM p.observed->>'billing_unit_raw'
 OR COALESCE(v_row->>'deliveryNoteDate','') !~ '^\d{4}-\d{2}-\d{2}$'
 OR COALESCE(v_row->>'unitPrice','') !~ '^\d+(\.\d{1,6})?$'
 OR COALESCE(v_row->>'quantity','') !~ '^\d+(\.\d{1,6})?$'
 OR COALESCE(v_row->>'netAmount','') !~ '^\d+(\.\d{1,2})?$'
 THEN RETURN jsonb_build_object('ok',false,'reason','source_row_mismatch'); END IF;
 v_date:=(v_row->>'deliveryNoteDate')::date;
 IF v_date>i.invoice_date OR (v_row->>'quantity')::numeric<=0 OR (v_row->>'unitPrice')::numeric<=0
 OR abs((v_row->>'quantity')::numeric*(v_row->>'unitPrice')::numeric-(v_row->>'netAmount')::numeric)>0.01
 THEN RETURN jsonb_build_object('ok',false,'reason','source_math_mismatch'); END IF;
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
 IF NOT FOUND OR m.ingredient_id<>g.id OR m.supplier_id<>1
 OR NOT (m.status='confirmed' OR (m.status='proposed' AND m.legacy_mapping_id IS NOT NULL
 AND m.idempotency_key='k5-legacy-import:'||m.legacy_mapping_id::text))
 OR EXISTS (SELECT 1 FROM public.purchase_mapping_versions s WHERE s.supersedes_id=m.id AND
 (s.status='confirmed' OR (s.status='proposed' AND s.legacy_mapping_id IS NOT NULL AND s.idempotency_key='k5-legacy-import:'||s.legacy_mapping_id::text)))
 OR m.conversion_factor IS NULL OR m.conversion_factor<=0
 OR p.purchase_unit IS DISTINCT FROM g.purchase_unit OR p.base_unit IS DISTINCT FROM g.base_unit
 OR p.line_unit IS DISTINCT FROM m.line_billing_unit
 OR p.line_quantity IS DISTINCT FROM (v_row->>'quantity')::numeric
 OR p.line_total IS DISTINCT FROM (v_row->>'netAmount')::numeric
 OR p.purchase_quantity IS DISTINCT FROM p.line_quantity*m.conversion_factor
 THEN RETURN jsonb_build_object('ok',false,'reason','mapping_changed'); END IF;
 v_price:=round((v_row->>'unitPrice')::numeric/m.conversion_factor,8);
 IF v_price<=0 OR v_price>1000000 THEN RETURN jsonb_build_object('ok',false,'reason','invalid_price'); END IF;
 -- A document may contain the same ingredient on several delivery notes.
 -- Prefer the latest actual delivery date, not the monthly invoice date.
 IF EXISTS (SELECT 1 FROM public.purchase_interpretation_proposals q JOIN public.purchase_invoice_lines l
 ON l.interpretation_proposal_id=q.id AND l.superseded_by_extraction_id IS NULL
 WHERE q.document_extraction_id=e.id AND q.ingredient_id=g.id AND q.id<>p.id
 AND q.status='ready_for_review'
 AND (v_lines->q.source_row_index->>'deliveryNoteDate')::date>v_date)
 THEN RETURN jsonb_build_object('ok',true,'reason','older_document_line'); END IF;
 SELECT EXISTS (SELECT 1 FROM public.purchase_interpretation_proposals q
 JOIN public.purchase_invoice_lines l ON l.interpretation_proposal_id=q.id AND l.superseded_by_extraction_id IS NULL
 JOIN public.purchase_mapping_versions qm ON qm.id=q.mapping_version_id
 WHERE q.document_extraction_id=e.id AND q.ingredient_id=g.id AND q.status='ready_for_review'
 AND (v_lines->q.source_row_index->>'deliveryNoteDate')::date=v_date
 AND round((v_lines->q.source_row_index->>'unitPrice')::numeric/nullif(qm.conversion_factor,0),8) IS DISTINCT FROM v_price)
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
 v_key:='native-invoice-cost-v1:'||p.id::text;
 IF EXISTS (SELECT 1 FROM public.ingredient_price_history WHERE idempotency_key=v_key)
 THEN RETURN jsonb_build_object('ok',true,'reason','already_applied'); END IF;
 v_old:=g.current_price;
 IF v_old=v_price THEN RETURN jsonb_build_object('ok',true,'reason','unchanged'); END IF;
 IF v_old<=0 OR abs(v_price-v_old)>v_old*0.25
 THEN RETURN jsonb_build_object('ok',true,'reason','large_delta_review','previous',v_old,'proposed',v_price); END IF;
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
 jsonb_build_object('schema_version','native-invoice-cost-v1','document_extraction_id',e.id,
 'proposal_id',p.id,'original_document_sha256',e.file_version_hash,'delivery_date',v_date,
 'delivery_note',v_row->>'deliveryNoteNumber','inventory_effects',false));
 RETURN jsonb_build_object('ok',true,'reason','applied','previous',v_old,'proposed',v_price);
END; $$;
REVOKE ALL ON FUNCTION private.apply_native_invoice_cost(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.apply_native_invoice_cost(uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_native_invoice_costs(p_invoice_id uuid,p_extraction_id uuid,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_id uuid; v_result jsonb; v_counts jsonb:='{}'::jsonb; v_reason text; v_n integer:=0;
BEGIN
 IF (auth.role() IS DISTINCT FROM 'service_role' AND NOT (current_user='postgres' AND session_user='postgres')) OR p_dry_run IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','forbidden'); END IF;
 FOR v_id IN SELECT p.id FROM public.purchase_interpretation_proposals p
 JOIN public.purchase_invoice_lines l ON l.interpretation_proposal_id=p.id AND l.superseded_by_extraction_id IS NULL
 WHERE p.purchase_invoice_id=p_invoice_id AND p.document_extraction_id=p_extraction_id AND p.status='ready_for_review'
 ORDER BY p.ingredient_id,p.source_row_index
 LOOP
  v_result:=private.apply_native_invoice_cost(v_id,p_dry_run);
  v_reason:=COALESCE(v_result->>'reason','unknown');v_n:=v_n+1;
  v_counts:=jsonb_set(v_counts,ARRAY[v_reason],to_jsonb(COALESCE((v_counts->>v_reason)::int,0)+1),true);
 END LOOP;
 RETURN jsonb_build_object('ok',true,'evaluated',v_n,'counts',v_counts,'dry_run',p_dry_run);
END; $$;
REVOKE ALL ON FUNCTION public.apply_native_invoice_costs(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_native_invoice_costs(uuid,uuid,boolean) TO service_role;

-- No physical confirmation may be created from a verified Ametller monthly
-- invoice, including manual K4 calls. Failure rolls back the receipt transaction.
CREATE OR REPLACE FUNCTION private.guard_native_monthly_invoice_receipt()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.purchase_invoices i JOIN public.document_extractions e ON e.invoice_id=i.id
 WHERE i.id=NEW.purchase_invoice_id AND i.supplier_id=1 AND i.document_kind='monthly_invoice'
 AND e.status='success' AND e.file_version_hash=i.content_sha256
 AND e.raw_json_artifact->>'extractor'='ametller_native_pdf') THEN
  RAISE EXCEPTION 'NATIVE_MONTHLY_INVOICE_COST_ONLY: register physical delivery from its delivery note';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_native_monthly_invoice_receipt() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.guard_native_monthly_invoice_receipt() TO service_role;
CREATE TRIGGER guard_native_monthly_invoice_receipt BEFORE INSERT ON public.purchase_receipt_confirmations
FOR EACH ROW EXECUTE FUNCTION private.guard_native_monthly_invoice_receipt();
