-- Candidate only. NOT a production migration. Does not bypass K4 provenance.
-- Initial atomic adapter accepts complete single-source, already materialized
-- legacy-authorized K4 proposal sets. V2 proposal materialization and the
-- physical-only path require their own certified contracts before activation.
CREATE OR REPLACE FUNCTION public.apply_delivery_document_atomic_v2(
 p_invoice_id uuid,
 p_proposal_ids uuid[],
 p_expected_content_hash text,
 p_expected_document_number text,
 p_preview boolean DEFAULT true
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $function$
DECLARE
 v_invoice public.purchase_invoices%ROWTYPE;
 v_row record;
 v_number text;
 v_count integer;
 v_receipts integer;
 v_result jsonb;
 v_results jsonb := '[]'::jsonb;
 v_phase text := 'preflight';
 v_original_sub text := current_setting('request.jwt.claim.sub',true);
BEGIN
 IF current_user <> 'service_role' OR p_preview IS NULL THEN
  RETURN jsonb_build_object('ok',false,'code','forbidden');
 END IF;
 IF p_invoice_id IS NULL OR p_expected_content_hash IS NULL OR
    p_expected_content_hash !~ '^[a-f0-9]{64}$' OR
    p_proposal_ids IS NULL OR cardinality(p_proposal_ids) NOT BETWEEN 1 AND 250
    OR array_position(p_proposal_ids,NULL) IS NOT NULL
    OR (SELECT count(DISTINCT x) FROM unnest(p_proposal_ids) x) <> cardinality(p_proposal_ids) THEN
  RETURN jsonb_build_object('ok',false,'code','invalid_request');
 END IF;
 SELECT * INTO v_invoice FROM public.purchase_invoices WHERE id=p_invoice_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','invoice_missing'); END IF;
 v_number := regexp_replace(upper(coalesce(v_invoice.invoice_number,'')),'[^A-Z0-9]','','g');
 IF v_invoice.supplier_id IS NULL OR v_invoice.document_kind IS DISTINCT FROM 'delivery_note'
    OR v_invoice.status NOT IN ('mapped','pending_mapping','received')
    OR v_invoice.duplicate_of_invoice_id IS NOT NULL
    OR v_invoice.content_sha256 IS DISTINCT FROM p_expected_content_hash
    OR v_number <> regexp_replace(upper(coalesce(p_expected_document_number,'')),'[^A-Z0-9]','','g')
    OR length(v_number)<2 OR v_number !~ '[0-9]'
    OR v_invoice.expected_pages IS DISTINCT FROM 1
    OR EXISTS(SELECT 1 FROM public.purchase_invoice_attachments a WHERE a.invoice_id=p_invoice_id)
    OR NOT EXISTS(SELECT 1 FROM public.suppliers s WHERE s.id=v_invoice.supplier_id AND lower(trim(s.name)) NOT IN ('hielo fenix','vermut','otros','sant aniol'))
 THEN RETURN jsonb_build_object('ok',false,'code','document_not_eligible'); END IF;
 -- Serializes cooperating writers for one supplier + normalized number.
 -- Production cutover must also stop the legacy non-cooperating writer.
 PERFORM pg_advisory_xact_lock(hashtextextended(v_invoice.supplier_id::text||':'||v_number,0));
 IF EXISTS(SELECT 1 FROM public.purchase_invoices i WHERE i.id<>p_invoice_id AND i.status<>'discarded'
   AND (i.content_sha256=p_expected_content_hash OR (i.supplier_id=v_invoice.supplier_id AND regexp_replace(upper(coalesce(i.invoice_number,'')),'[^A-Z0-9]','','g')=v_number)))
 THEN RETURN jsonb_build_object('ok',false,'code','duplicate_document'); END IF;
 -- Email identity is checked again inside the transaction. Other sources
 -- are deliberately not eligible in this first adapter.
 IF v_invoice.source IS DISTINCT FROM 'email' OR NOT EXISTS(
  SELECT 1 FROM public.purchase_email_documents e
  JOIN public.purchase_supplier_sender_addresses s ON lower(s.sender_email)=lower(e.sender_email) AND s.supplier_id=e.supplier_id
  WHERE e.invoice_id=p_invoice_id AND e.supplier_id=v_invoice.supplier_id AND e.status='imported'
    AND e.content_sha256=p_expected_content_hash AND s.confirmed_by_owner IS TRUE
 ) THEN RETURN jsonb_build_object('ok',false,'code','sender_not_verified'); END IF;
 -- A live job and the exact source extraction must already be complete.
 -- No historical/shadow artifact authorizes an economic effect.
 IF NOT EXISTS(
  SELECT 1 FROM public.document_processing_jobs j JOIN public.document_extractions e ON e.id=j.evidence_extraction_id
  WHERE j.invoice_id=p_invoice_id AND j.source_attachment_id IS NULL AND j.replay_mode='live'
   AND j.status::text='completed' AND j.file_version_hash=p_expected_content_hash
   AND e.invoice_id=p_invoice_id AND e.file_version_hash=p_expected_content_hash AND e.status::text='success'
 ) THEN RETURN jsonb_build_object('ok',false,'code','live_evidence_missing'); END IF;
 PERFORM 1 FROM public.purchase_invoice_lines l
  WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL ORDER BY l.id FOR UPDATE;
 SELECT count(*) INTO v_count FROM public.purchase_invoice_lines l
  WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL;
 IF v_count<>cardinality(p_proposal_ids) OR EXISTS(
  SELECT 1 FROM public.purchase_invoice_lines l
  LEFT JOIN public.purchase_interpretation_proposals p ON p.id=l.interpretation_proposal_id
  WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL AND
   (p.id IS NULL OR NOT(p.id=ANY(p_proposal_ids)) OR p.purchase_invoice_id<>p_invoice_id
    OR p.supplier_id<>v_invoice.supplier_id OR p.source_file_hash<>p_expected_content_hash
    OR p.mapping_version_id IS NULL OR p.ingredient_id IS NULL
    OR p.status::text<>'ready_for_review' OR cardinality(p.review_reasons)<>0 OR cardinality(p.warnings)<>0
    OR NOT EXISTS(SELECT 1 FROM public.document_processing_jobs j WHERE j.invoice_id=p_invoice_id
      AND j.replay_mode='live' AND j.status::text='completed' AND j.evidence_extraction_id=p.document_extraction_id
      AND j.file_version_hash=p_expected_content_hash))
 ) OR (SELECT count(DISTINCT l.interpretation_proposal_id) FROM public.purchase_invoice_lines l
       WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL)<>v_count
 THEN RETURN jsonb_build_object('ok',false,'code','incomplete_or_stale_proposal_set'); END IF;
 PERFORM 1 FROM public.purchase_interpretation_proposals p WHERE p.id=ANY(p_proposal_ids) ORDER BY p.id FOR SHARE;
 SELECT count(*) INTO v_receipts FROM public.purchase_receipt_confirmations r WHERE r.purchase_invoice_id=p_invoice_id;
 IF v_receipts>0 THEN
  IF v_receipts=v_count AND NOT EXISTS(
   SELECT 1 FROM public.purchase_invoice_lines l JOIN public.purchase_interpretation_proposals p ON p.id=l.interpretation_proposal_id
   WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL
     AND NOT EXISTS(SELECT 1 FROM public.purchase_receipt_confirmations r
       WHERE r.purchase_invoice_id=p_invoice_id AND r.purchase_invoice_line_id=l.id
        AND r.supplier_id=v_invoice.supplier_id AND r.mapping_version_id=p.mapping_version_id AND r.ingredient_id=p.ingredient_id)
  ) THEN RETURN jsonb_build_object('ok',true,'idempotent',true,'lines',v_count); END IF;
  RETURN jsonb_build_object('ok',false,'code','prior_partial_or_conflicting_receipts');
 END IF;
 IF v_invoice.status='received' THEN RETURN jsonb_build_object('ok',false,'code','received_without_verified_receipts'); END IF;
 -- This nested block is a PostgreSQL subtransaction. Any returned false,
 -- exception or preview rolls back ALL stock, price and receipt writes.
 BEGIN
  v_phase := 'preview';
  FOR v_row IN SELECT l.id AS line_id,p.id AS proposal_id,p.mapping_version_id
    FROM public.purchase_invoice_lines l JOIN public.purchase_interpretation_proposals p ON p.id=l.interpretation_proposal_id
    WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL ORDER BY p.ingredient_id,l.id
  LOOP
   v_result := public.apply_receipt_line_automated_v2(v_row.line_id,v_row.mapping_version_id,'[]'::jsonb,'auto-k5:'||v_row.proposal_id::text,true,v_row.proposal_id);
   IF coalesce(v_result->>'ok','false')<>'true' OR coalesce(v_result->>'proposal_validated','false')<>'true'
     OR coalesce(v_result->>'mapping_will_be_confirmed','false')='true'
   THEN RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='line_preview_failed'; END IF;
   v_results:=v_results||jsonb_build_array(jsonb_build_object('proposal_id',v_row.proposal_id,'preview',true));
  END LOOP;
  RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='preview_rollback';
 EXCEPTION
  WHEN SQLSTATE 'PZ002' THEN NULL;
  WHEN OTHERS THEN RETURN jsonb_build_object('ok',false,'code','document_rolled_back','phase',v_phase,'sqlstate',SQLSTATE);
 END;
 IF p_preview THEN RETURN jsonb_build_object('ok',true,'preview',true,'lines',v_count,'results',v_results); END IF;
 BEGIN
  v_phase := 'apply';
  v_results:='[]'::jsonb;
  FOR v_row IN SELECT l.id AS line_id,p.id AS proposal_id,p.mapping_version_id
    FROM public.purchase_invoice_lines l JOIN public.purchase_interpretation_proposals p ON p.id=l.interpretation_proposal_id
    WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL ORDER BY p.ingredient_id,l.id
  LOOP
   v_result := public.apply_receipt_line_automated_v2(v_row.line_id,v_row.mapping_version_id,'[]'::jsonb,'auto-k5:'||v_row.proposal_id::text,false,v_row.proposal_id);
   IF coalesce(v_result->>'ok','false')<>'true' OR coalesce(v_result->>'proposal_validated','false')<>'true'
   THEN RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='line_apply_failed'; END IF;
   v_results:=v_results||jsonb_build_array(jsonb_build_object('proposal_id',v_row.proposal_id,'confirmation_id',v_result->>'confirmation_id'));
  END LOOP;
  IF (SELECT count(*) FROM public.purchase_receipt_confirmations r WHERE r.purchase_invoice_id=p_invoice_id)<>v_count
   OR EXISTS(SELECT 1 FROM public.purchase_invoice_lines l JOIN public.purchase_interpretation_proposals p ON p.id=l.interpretation_proposal_id
    WHERE l.invoice_id=p_invoice_id AND l.superseded_by_extraction_id IS NULL AND NOT EXISTS(
      SELECT 1 FROM public.purchase_receipt_confirmations r WHERE r.purchase_invoice_id=p_invoice_id AND r.purchase_invoice_line_id=l.id
       AND r.supplier_id=v_invoice.supplier_id AND r.mapping_version_id=p.mapping_version_id AND r.ingredient_id=p.ingredient_id))
  THEN RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='postcondition_failed'; END IF;
 EXCEPTION
  WHEN OTHERS THEN RETURN jsonb_build_object('ok',false,'code','document_rolled_back','phase',v_phase,'sqlstate',SQLSTATE);
 END;
 PERFORM set_config('request.jwt.claim.sub',coalesce(v_original_sub,''),true);
 RETURN jsonb_build_object('ok',true,'preview',false,'lines',v_count,'results',v_results);
END
$function$;
REVOKE ALL ON FUNCTION public.apply_delivery_document_atomic_v2(uuid,uuid[],text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_delivery_document_atomic_v2(uuid,uuid[],text,text,boolean) TO service_role;
