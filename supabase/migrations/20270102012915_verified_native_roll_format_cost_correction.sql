-- Reprice only an evidenced change from a previously mistaken roll-to-metre
-- conversion, after an actual validated receipt; never create a second stock
-- movement or bypass an owner's manual/locked price.
CREATE OR REPLACE FUNCTION public.apply_verified_sanilec_roll_cost(p_proposal_id uuid,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE p public.purchase_interpretation_proposals%ROWTYPE; i public.purchase_invoices%ROWTYPE;
 m public.purchase_mapping_versions%ROWTYPE; prior_m public.purchase_mapping_versions%ROWTYPE;
 g public.ingredients%ROWTYPE; r public.purchase_receipt_confirmations%ROWTYPE;
 h public.ingredient_price_history%ROWTYPE; v_length text; v_price numeric; v_old numeric; v_pack_price numeric;
 v_support integer; actor uuid; v_key text; v_support_hashes jsonb;
BEGIN
 IF (auth.role() IS DISTINCT FROM 'service_role' AND session_user<>'postgres') OR p_dry_run IS NULL
 THEN RETURN jsonb_build_object('ok',false,'reason','forbidden'); END IF;
 IF private.sanilec_delivery_source_block(p_proposal_id) IS NOT NULL THEN
  RETURN jsonb_build_object('ok',false,'reason','source_not_verified');
 END IF;
 SELECT * INTO STRICT p FROM public.purchase_interpretation_proposals WHERE id=p_proposal_id;
 SELECT * INTO STRICT i FROM public.purchase_invoices WHERE id=p.purchase_invoice_id FOR KEY SHARE;
 SELECT * INTO g FROM public.ingredients WHERE id=p.ingredient_id FOR UPDATE;
 IF NOT FOUND OR g.archived_at IS NOT NULL OR g.price_locked OR g.purchase_unit<>'m' OR g.base_unit<>'m'
 THEN RETURN jsonb_build_object('ok',true,'reason','locked_or_not_length'); END IF;
 SELECT * INTO m FROM public.purchase_mapping_versions WHERE id=p.mapping_version_id FOR KEY SHARE;
 IF NOT FOUND OR m.status<>'confirmed' OR m.supplier_id<>9 OR m.ingredient_id IS DISTINCT FROM g.id
 OR m.line_content_unit<>'m' OR m.line_billing_unit<>'rollo' OR private.mapping_has_reusable_successor(m.id)
 THEN RETURN jsonb_build_object('ok',true,'reason','no_current_roll_correction'); END IF;
 v_length:=substring(upper(p.source_item_name) from '[0-9]+[[:space:]]*X[[:space:]]*([0-9]+)[[:space:]]*MTS\.?');
 IF v_length IS NULL OR v_length::numeric<=1 OR m.line_content_qty IS DISTINCT FROM v_length::numeric OR m.conversion_factor IS DISTINCT FROM v_length::numeric
 THEN RETURN jsonb_build_object('ok',true,'reason','roll_length_not_verified'); END IF;
 SELECT * INTO prior_m FROM public.purchase_mapping_versions WHERE id=m.supersedes_id;
 IF NOT FOUND OR prior_m.ingredient_id IS DISTINCT FROM g.id OR prior_m.supplier_id<>9 OR prior_m.status<>'confirmed'
 OR prior_m.conversion_factor<>1 OR prior_m.line_content_qty<>1 OR prior_m.line_content_unit<>'m'
 THEN RETURN jsonb_build_object('ok',true,'reason','no_prior_mistaken_format'); END IF;
 v_pack_price:=(p.observed->>'unit_price_raw')::numeric;
 v_price:=round(v_pack_price/m.conversion_factor,8);
 v_old:=g.current_price;
 IF v_price<=0 OR v_pack_price<=0 OR v_old IS DISTINCT FROM v_pack_price/prior_m.conversion_factor
 THEN RETURN jsonb_build_object('ok',true,'reason','reference_price_not_old_pack'); END IF;
 SELECT rr.* INTO r FROM public.purchase_receipt_confirmations rr JOIN public.purchase_invoice_lines l ON l.id=rr.purchase_invoice_line_id
 JOIN public.purchase_receipt_interpretation_links z ON z.receipt_confirmation_id=rr.id AND z.interpretation_proposal_id=p.id
 JOIN public.stock_movements sm ON sm.id=rr.stock_movement_id
 WHERE l.interpretation_proposal_id=p.id AND l.superseded_by_extraction_id IS NULL AND rr.purchase_invoice_id=i.id
 AND rr.mapping_version_id=m.id AND rr.normalized_unit_price=v_price AND rr.physical_quantity=p.physical_quantity
 AND sm.quantity=p.physical_quantity AND sm.source_document_extraction_id=p.document_extraction_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'reason','receipt_not_verified'); END IF;
 SELECT * INTO h FROM public.ingredient_price_history WHERE ingredient_id=g.id ORDER BY changed_at DESC NULLS LAST,id DESC LIMIT 1;
 IF NOT FOUND OR h.new_price IS DISTINCT FROM v_old OR (h.source='manual' AND (h.changed_at IS NULL OR h.changed_at::date>=i.invoice_date))
 OR EXISTS(SELECT 1 FROM public.purchase_receipt_confirmations rr JOIN public.purchase_invoices ii ON ii.id=rr.purchase_invoice_id
   WHERE rr.ingredient_id=g.id AND ii.invoice_date>i.invoice_date AND rr.normalized_unit_price<>v_price)
 OR EXISTS(SELECT 1 FROM public.ingredient_price_history ph WHERE ph.ingredient_id=g.id AND ph.source='manual' AND ph.changed_at::date>=i.invoice_date)
 THEN RETURN jsonb_build_object('ok',true,'reason','newer_or_manual_price'); END IF;
 -- Two independently hashed, sender-verified native delivery notes.
 -- Older proof is used only as corroboration, never posted to stock.
 SELECT count(DISTINCT pi.invoice_number),jsonb_agg(DISTINCT dx.file_version_hash) INTO v_support,v_support_hashes
 FROM public.document_extractions dx JOIN public.purchase_invoices pi ON pi.id=dx.invoice_id
 JOIN public.purchase_email_documents mail ON mail.invoice_id=pi.id AND mail.status='imported'
 JOIN public.purchase_supplier_sender_addresses a ON lower(a.sender_email)=lower(mail.sender_email) AND a.supplier_id=9 AND a.confirmed_by_owner
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(dx.raw_json_artifact->'response'->'rows')='array'
 THEN dx.raw_json_artifact->'response'->'rows' ELSE '[]'::jsonb END) x(obs)
 WHERE pi.supplier_id=9 AND pi.source='email' AND pi.document_kind='delivery_note'
 AND pi.status NOT IN ('discarded','ocr_failed') AND pi.duplicate_of_invoice_id IS NULL
 AND pi.invoice_date BETWEEN i.invoice_date-90 AND i.invoice_date
 AND dx.status='success' AND dx.file_version_hash=pi.content_sha256 AND mail.content_sha256=pi.content_sha256 AND mail.storage_path=pi.file_path
 AND mail.supplier_id=9 AND mail.document_kind='delivery_note'
 AND dx.raw_json_artifact->>'extractor'='sanilec_native_delivery_pdf'
 AND dx.raw_json_artifact->'response'->>'profile'='sanilec_delivery_v1'
 AND dx.raw_json_artifact->'response'->>'original_document_sha256'=pi.content_sha256
 AND dx.raw_json_artifact->'canonical'->>'document_number_raw'=pi.invoice_number
 AND dx.raw_json_artifact->'canonical'->>'document_date_raw'=pi.invoice_date::text
 AND (dx.raw_json_artifact->'canonical'->>'total_raw')::numeric=pi.total_amount
 AND obs->>'supplierProductCode'=p.observed->>'supplier_product_code_raw'
 AND obs->>'description'=p.source_item_name
 AND obs->>'deliveryNoteNumber'=pi.invoice_number AND obs->>'deliveryNoteDate'=pi.invoice_date::text
 AND obs->>'unitPrice'=p.observed->>'unit_price_raw'
 AND obs->>'quantity' ~ '^[0-9]+(\.[0-9]{1,6})?$' AND obs->>'netAmount' ~ '^[0-9]+(\.[0-9]{1,2})?$'
 AND (obs->>'quantity')::numeric>0 AND abs((obs->>'quantity')::numeric*v_pack_price-(obs->>'netAmount')::numeric)<=0.01;
 IF v_support<2 OR jsonb_array_length(coalesce(v_support_hashes,'[]'::jsonb))<2
 THEN RETURN jsonb_build_object('ok',true,'reason','insufficient_independent_format_evidence'); END IF;
 v_key:='verified-native-roll-cost-v1:'||m.id::text;
 IF EXISTS(SELECT 1 FROM public.ingredient_price_history WHERE idempotency_key=v_key OR receipt_confirmation_id=r.id)
 THEN RETURN jsonb_build_object('ok',true,'reason','already_applied'); END IF;
 SELECT a.profile_id INTO actor FROM private.purchase_receipt_automation_actor a JOIN public.profiles ap ON ap.id=a.profile_id
 JOIN auth.users u ON u.id=a.profile_id WHERE a.singleton AND ap.role IN ('manager','admin') AND ap.visible_in_plantilla=false
 AND u.email='marbella-purchase-automation@marbella.invalid' AND u.email_confirmed_at IS NULL
 AND u.raw_app_meta_data->>'marbella_automation_actor'='purchase_receipt_v1';
 IF actor IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','actor_unavailable'); END IF;
 IF p_dry_run THEN RETURN jsonb_build_object('ok',true,'reason','eligible','previous',v_old,'proposed',v_price,'independent_deliveries',v_support); END IF;
 PERFORM set_config('app.native_invoice_cost_price_write','on',true);
 UPDATE public.ingredients SET current_price=v_price,updated_at=now() WHERE id=g.id AND current_price=v_old AND NOT price_locked;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified roll reference changed'; END IF;
 INSERT INTO public.ingredient_price_history(ingredient_id,old_price,new_price,changed_by,changed_at,source,purchase_invoice_id,purchase_invoice_line_id,mapping_version_id,receipt_confirmation_id,stock_movement_id,idempotency_key,provenance)
 VALUES(g.id,v_old,v_price,actor,now(),'native_invoice_evidence',i.id,r.purchase_invoice_line_id,m.id,r.id,r.stock_movement_id,v_key,
 jsonb_build_object('schema_version','verified-native-roll-cost-v1','delivery_date',i.invoice_date,'prior_mapping_id',prior_m.id,'source_document_extraction_id',p.document_extraction_id,'support_hashes',v_support_hashes,'pack_price',v_pack_price,'content_m',m.conversion_factor,'stock_effects',false));
 PERFORM set_config('app.native_invoice_cost_price_write','off',true);
 RETURN jsonb_build_object('ok',true,'reason','applied','previous',v_old,'proposed',v_price,'independent_deliveries',v_support);
END $$;
REVOKE ALL ON FUNCTION public.apply_verified_sanilec_roll_cost(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_sanilec_roll_cost(uuid,boolean) TO service_role;
