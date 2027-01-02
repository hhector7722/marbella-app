-- Native positive one-page delivery receipts, not an invoice-cost bypass.
CREATE OR REPLACE FUNCTION private.sanilec_delivery_source_block(p_proposal_id uuid)
RETURNS text LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE p public.purchase_interpretation_proposals%ROWTYPE;
 i public.purchase_invoices%ROWTYPE; e public.document_extractions%ROWTYPE;
 v_row jsonb; v_lines jsonb; v_native_rows jsonb; v_base numeric; v_tax numeric; v_total numeric;
BEGIN
 SELECT * INTO p FROM public.purchase_interpretation_proposals WHERE id=p_proposal_id;
 IF NOT FOUND OR p.supplier_id<>9 OR p.provenance->>'source' IS DISTINCT FROM 'sanilec_native_delivery_pdf'
 OR p.provenance->>'economic_effects' IS DISTINCT FROM 'false' OR p.source_row_index IS NULL
 THEN RETURN 'proposal_source'; END IF;
 SELECT * INTO i FROM public.purchase_invoices WHERE id=p.purchase_invoice_id;
 IF NOT FOUND OR i.supplier_id IS DISTINCT FROM 9 OR i.source IS DISTINCT FROM 'email'
 OR i.document_kind IS DISTINCT FROM 'delivery_note' OR i.status IN ('discarded','ocr_failed')
 OR i.duplicate_of_invoice_id IS NOT NULL OR i.expected_pages IS DISTINCT FROM 1
 OR i.content_sha256 IS DISTINCT FROM p.source_file_hash
 OR i.invoice_number IS NULL OR i.invoice_number !~ '^A/[0-9]+$'
 OR i.invoice_date IS NULL OR i.invoice_date>current_date
 THEN RETURN 'invoice_source'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.purchase_email_documents mail
 JOIN public.purchase_supplier_sender_addresses a
 ON lower(a.sender_email)=lower(mail.sender_email) AND a.supplier_id=9 AND a.confirmed_by_owner
 WHERE mail.invoice_id=i.id AND mail.status='imported' AND mail.supplier_id=9
 AND mail.document_kind='delivery_note' AND mail.content_sha256=i.content_sha256 AND mail.storage_path=i.file_path)
 THEN RETURN 'sender_source'; END IF;
 IF EXISTS(SELECT 1 FROM public.purchase_invoice_attachments a WHERE a.invoice_id=i.id)
 OR EXISTS(SELECT 1 FROM public.purchase_invoices other WHERE other.id<>i.id AND other.supplier_id=9
 AND other.status<>'discarded' AND (regexp_replace(upper(coalesce(other.invoice_number,'')),'[[:space:]]+','','g')=i.invoice_number
 OR (other.invoice_date=i.invoice_date AND other.total_amount=i.total_amount AND other.document_kind IS DISTINCT FROM 'monthly_invoice')))
 THEN RETURN 'possible_duplicate'; END IF;
 SELECT * INTO e FROM public.document_extractions WHERE id=p.document_extraction_id AND invoice_id=i.id;
 IF NOT FOUND OR e.status<>'success' OR e.file_version_hash IS DISTINCT FROM p.source_file_hash
 OR e.extractor_version NOT IN ('mistral-ocr-4-1-document-observation-v2','sanilec-native-pdf-delivery-v1')
 OR e.raw_json_artifact->>'extractor' IS DISTINCT FROM 'sanilec_native_delivery_pdf'
 OR e.raw_json_artifact->'response'->>'profile' IS DISTINCT FROM 'sanilec_delivery_v1'
 OR e.raw_json_artifact->'response'->>'document_kind' IS DISTINCT FROM 'delivery_note'
 OR e.raw_json_artifact->'response'->>'supplier_id' IS DISTINCT FROM '9'
 OR e.raw_json_artifact->'response'->>'page_count' IS DISTINCT FROM '1'
 OR e.raw_json_artifact->'response'->>'inventory_effects' IS DISTINCT FROM 'false'
 OR e.raw_json_artifact->'response'->>'original_document_sha256' IS DISTINCT FROM i.content_sha256
 OR e.raw_json_artifact->'canonical'->>'document_number_raw' IS DISTINCT FROM i.invoice_number
 OR e.raw_json_artifact->'canonical'->>'document_date_raw' IS DISTINCT FROM i.invoice_date::text
 THEN RETURN 'native_source'; END IF;
 v_lines:=e.raw_json_artifact->'canonical'->'lines';
 v_native_rows:=e.raw_json_artifact->'response'->'rows';
 IF jsonb_typeof(v_lines) IS DISTINCT FROM 'array' OR jsonb_typeof(v_native_rows) IS DISTINCT FROM 'array'
 OR jsonb_array_length(v_lines)=0 OR jsonb_array_length(v_lines)>100
 OR jsonb_array_length(v_native_rows)<>jsonb_array_length(v_lines)
 OR v_lines->p.source_row_index IS DISTINCT FROM p.observed
 THEN RETURN 'native_row'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) AS x(r)
 WHERE coalesce(r->>'quantity_raw','') !~ '^[0-9]+(\.[0-9]{1,6})?$'
 OR coalesce(r->>'unit_price_raw','') !~ '^[0-9]+(\.[0-9]{1,4})?$'
 OR coalesce(r->>'line_total_raw','') !~ '^[0-9]+(\.[0-9]{1,2})?$'
 OR coalesce(r->>'supplier_product_code_raw','') !~ '^[A-Z]{2}[0-9]{4}[A-Z]?$'
 OR r->>'tax_rate_raw' IS DISTINCT FROM '21'
 OR r->>'billing_unit_raw' IS NOT NULL)
 THEN RETURN 'native_format'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) AS x(r)
 WHERE (r->>'quantity_raw')::numeric<=0 OR (r->>'unit_price_raw')::numeric<=0 OR (r->>'line_total_raw')::numeric<=0
 OR abs((r->>'quantity_raw')::numeric*(r->>'unit_price_raw')::numeric-(r->>'line_total_raw')::numeric)>0.01+(r->>'quantity_raw')::numeric*0.00005)
 OR (SELECT count(DISTINCT r->>'supplier_product_code_raw') FROM jsonb_array_elements(v_lines) x(r))<>jsonb_array_length(v_lines)
 THEN RETURN 'native_math'; END IF;
 -- Cross-check all rows without relying on a declared total or a line label.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) WITH ORDINALITY AS x(r,n)
 WHERE v_native_rows->((n-1)::integer)->>'supplierProductCode' IS DISTINCT FROM r->>'supplier_product_code_raw'
 OR v_native_rows->((n-1)::integer)->>'description' IS DISTINCT FROM r->>'description_raw'
 OR v_native_rows->((n-1)::integer)->>'quantity' IS DISTINCT FROM r->>'quantity_raw'
 OR v_native_rows->((n-1)::integer)->>'unitPrice' IS DISTINCT FROM r->>'unit_price_raw'
 OR v_native_rows->((n-1)::integer)->>'netAmount' IS DISTINCT FROM r->>'line_total_raw'
 OR v_native_rows->((n-1)::integer)->>'deliveryNoteNumber' IS DISTINCT FROM i.invoice_number
 OR v_native_rows->((n-1)::integer)->>'deliveryNoteDate' IS DISTINCT FROM i.invoice_date::text)
 THEN RETURN 'native_row_conflict'; END IF;
 SELECT sum((r->>'line_total_raw')::numeric) INTO v_base FROM jsonb_array_elements(v_lines) AS x(r);
 v_tax:=round(v_base*0.21,2);v_total:=v_base+v_tax;
 IF v_base IS DISTINCT FROM i.base_amount OR v_tax IS DISTINCT FROM i.tax_amount OR v_total IS DISTINCT FROM i.total_amount
 OR e.raw_json_artifact->'canonical'->>'subtotal_raw' IS DISTINCT FROM to_char(v_base,'FM9999999990.00')
 OR e.raw_json_artifact->'canonical'->>'tax_raw' IS DISTINCT FROM to_char(v_tax,'FM9999999990.00')
 OR e.raw_json_artifact->'canonical'->>'total_raw' IS DISTINCT FROM to_char(v_total,'FM9999999990.00')
 THEN RETURN 'native_document_math'; END IF;
 v_row:=v_lines->p.source_row_index;
 IF p.line_quantity IS DISTINCT FROM (v_row->>'quantity_raw')::numeric OR p.line_total IS DISTINCT FROM (v_row->>'line_total_raw')::numeric
 OR lower(trim(p.source_item_name)) IS DISTINCT FROM lower(trim(v_row->>'description_raw'))
 OR p.observed_unit_price IS NULL OR p.observed_unit_price<=0
 OR abs(p.line_quantity*p.observed_unit_price-p.line_total)>0.01+p.line_quantity*0.00005
 THEN RETURN 'proposal_line_math'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.sanilec_delivery_source_block(uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.apply_sanilec_native_delivery_receipt(p_proposal_id uuid,p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE p public.purchase_interpretation_proposals%ROWTYPE; i public.purchase_invoices%ROWTYPE;
 l public.purchase_invoice_lines%ROWTYPE; m public.purchase_mapping_versions%ROWTYPE;
 original_m public.purchase_mapping_versions%ROWTYPE; g public.ingredients%ROWTYPE;
 actor uuid; block text; result jsonb; v_key text; prev_sub text; v_alias_key text; v_length text;
BEGIN
 IF (auth.role() IS DISTINCT FROM 'service_role' AND session_user<>'postgres') OR p_dry_run IS NULL
 THEN RETURN jsonb_build_object('ok',false,'code','forbidden'); END IF;
 SELECT * INTO p FROM public.purchase_interpretation_proposals WHERE id=p_proposal_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','proposal_not_found'); END IF;
 SELECT * INTO i FROM public.purchase_invoices WHERE id=p.purchase_invoice_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','invoice_not_found'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('sanilec-receipt:'||coalesce(i.invoice_number,''),0));
 block:=private.sanilec_delivery_source_block(p.id);
 IF block IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',block); END IF;
 IF p.created_by IS DISTINCT FROM i.created_by OR p.status<>'ready_for_review' OR cardinality(p.review_reasons)<>0 OR cardinality(p.warnings)<>0
 OR coalesce(p.provenance->>'trigger','') NOT IN ('native_delivery_job_completion','native_delivery_historical_reconciliation')
 OR coalesce(p.interpreted->>'match_source','') NOT IN ('code','exact_name','alias')
 OR coalesce(p.interpreted->>'match_score','0')::numeric<0.95
 THEN RETURN jsonb_build_object('ok',false,'code','proposal_not_ready'); END IF;
 SELECT * INTO l FROM public.purchase_invoice_lines WHERE invoice_id=i.id AND interpretation_proposal_id=p.id
 AND superseded_by_extraction_id IS NULL AND status='mapped' AND mapped_ingredient_id=p.ingredient_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','active_line_not_found'); END IF;
 v_key:='auto-native-delivery:'||p.id::text;
 IF EXISTS(SELECT 1 FROM public.purchase_receipt_confirmations r JOIN public.purchase_receipt_interpretation_links z ON z.receipt_confirmation_id=r.id
 WHERE r.purchase_invoice_line_id=l.id AND z.interpretation_proposal_id=p.id AND r.idempotency_key=v_key)
 THEN RETURN (SELECT jsonb_build_object('ok',true,'idempotent',true,'proposal_validated',true,'confirmation_id',r.id,'stock_movement_id',r.stock_movement_id)
 FROM public.purchase_receipt_confirmations r WHERE r.purchase_invoice_line_id=l.id AND r.idempotency_key=v_key); END IF;
 IF EXISTS(SELECT 1 FROM public.purchase_receipt_confirmations WHERE purchase_invoice_line_id=l.id)
 OR EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.reference_id=l.id OR s.reference_doc='ALB-LINE-'||l.id::text)
 THEN RETURN jsonb_build_object('ok',false,'code','prior_line_effect'); END IF;
 SELECT * INTO g FROM public.ingredients WHERE id=p.ingredient_id AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','ingredient_not_current'); END IF;
 SELECT * INTO m FROM public.purchase_mapping_versions WHERE id=p.mapping_version_id FOR UPDATE;
 IF NOT FOUND OR m.ingredient_id IS DISTINCT FROM g.id OR m.supplier_id<>9
 OR private.mapping_has_reusable_successor(m.id)
 THEN RETURN jsonb_build_object('ok',false,'code','mapping_not_current'); END IF;
 IF NOT (m.status='confirmed' OR (m.status='proposed' AND m.legacy_mapping_id IS NOT NULL
 AND m.idempotency_key='k5-legacy-import:'||m.legacy_mapping_id::text)) THEN
  -- Native aliases are a non-privileged exact copy of an existing trusted format,
  -- scoped to an extraction. K4 may confirm only after checking the whole line.
  IF coalesce(p.interpreted->>'alias_source_mapping_version_id','') !~ '^[0-9a-f-]{36}$'
  THEN RETURN jsonb_build_object('ok',false,'code','mapping_not_verified'); END IF;
  SELECT * INTO original_m FROM public.purchase_mapping_versions WHERE id=(p.interpreted->>'alias_source_mapping_version_id')::uuid FOR KEY SHARE;
  v_alias_key:='native-delivery-alias-v1:'||original_m.id::text||':'||encode(sha256(convert_to(to_jsonb(trim(p.source_item_name))::text,'UTF8')),'hex');
  IF NOT FOUND OR m.status<>'proposed' OR m.idempotency_key IS DISTINCT FROM v_alias_key
  OR m.source_document_extraction_id IS DISTINCT FROM p.document_extraction_id
  OR m.supplier_item_name IS DISTINCT FROM trim(p.source_item_name)
  OR original_m.supplier_id<>9 OR original_m.ingredient_id IS DISTINCT FROM g.id
  OR NOT (original_m.status='confirmed' OR (original_m.status='proposed' AND original_m.legacy_mapping_id IS NOT NULL AND original_m.idempotency_key='k5-legacy-import:'||original_m.legacy_mapping_id::text))
  OR private.mapping_has_reusable_successor(original_m.id)
  OR m.line_billing_unit IS DISTINCT FROM original_m.line_billing_unit
  OR m.line_content_qty IS DISTINCT FROM original_m.line_content_qty
  OR m.line_content_unit IS DISTINCT FROM original_m.line_content_unit
  OR m.conversion_factor IS DISTINCT FROM original_m.conversion_factor
  THEN RETURN jsonb_build_object('ok',false,'code','alias_not_verified'); END IF;
 END IF;
 -- Dimensions of rolls sold as one unit cannot be treated as one metre.
 v_length:=substring(upper(p.source_item_name) from '[0-9]+[[:space:]]*X[[:space:]]*([0-9]+)[[:space:]]*MTS\.?');
 IF g.purchase_unit='m' AND v_length IS NOT NULL AND m.conversion_factor IS DISTINCT FROM v_length::numeric
 THEN RETURN jsonb_build_object('ok',false,'code','roll_length_conflict'); END IF;
 -- Do not backfill through a later stocktake or manager adjustment; those
 -- are already the physical truth and may include the old delivery.
 IF EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.ingredient_id=g.id
 AND s.movement_date >= (i.invoice_date::timestamp AT TIME ZONE 'Europe/Madrid')
 AND (s.origin IN ('inventory_count','manager_adjustment','migration','reversal')
 OR (s.origin='legacy' AND s.movement_type='PURCHASE' AND s.movement_date < ((i.invoice_date+3)::timestamp AT TIME ZONE 'Europe/Madrid'))))
 THEN RETURN jsonb_build_object('ok',false,'code','later_stock_reconciliation'); END IF;
 SELECT a.profile_id INTO actor FROM private.purchase_receipt_automation_actor a JOIN public.profiles ap ON ap.id=a.profile_id
 JOIN auth.users u ON u.id=a.profile_id WHERE a.singleton AND ap.role IN ('manager','admin') AND ap.visible_in_plantilla=false
 AND u.email='marbella-purchase-automation@marbella.invalid' AND u.email_confirmed_at IS NULL
 AND u.raw_app_meta_data->>'marbella_automation_actor'='purchase_receipt_v1';
 IF actor IS NULL THEN RETURN jsonb_build_object('ok',false,'code','actor_unavailable'); END IF;
 -- Existing K4 delegated actor, not the person who captured the document.
 prev_sub:=current_setting('request.jwt.claim.sub',true);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 result:=private.apply_receipt_line_with_proposal_idempotent(l.id,p.mapping_version_id,'[]'::jsonb,v_key,p_dry_run,p.id);
 PERFORM set_config('request.jwt.claim.sub',coalesce(prev_sub,''),true);
 IF result->>'ok'='true' AND NOT p_dry_run AND coalesce(result->>'idempotent','false')='false' THEN
  INSERT INTO private.purchase_receipt_automation_audit(receipt_confirmation_id,interpretation_proposal_id,automation_actor_profile_id,captured_by_profile_id)
  VALUES((result->>'confirmation_id')::uuid,p.id,actor,p.created_by);
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.apply_sanilec_native_delivery_receipt(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_sanilec_native_delivery_receipt(uuid,boolean) TO service_role;
CREATE OR REPLACE FUNCTION private.apply_receipt_line(p_invoice_line_id uuid, p_mapping_version_id uuid, p_allocations jsonb, p_idempotency_key text, p_dry_run boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_key text := trim(COALESCE(p_idempotency_key, ''));
  v_now timestamptz := now();
  v_native_delivery boolean := false;
  v_native_extraction_id uuid;
  v_preserve_reference_price boolean := false;
  v_movement_at timestamptz;
  v_native_roll_length text;
  v_line public.purchase_invoice_lines%ROWTYPE;
  v_invoice public.purchase_invoices%ROWTYPE;
  v_ingredient public.ingredients%ROWTYPE;
  v_mapping public.purchase_mapping_versions%ROWTYPE;
  v_effective_mapping public.purchase_mapping_versions%ROWTYPE;
  v_existing public.purchase_receipt_confirmations%ROWTYPE;
  v_order_item public.purchase_order_items%ROWTYPE;
  v_allocation jsonb;
  v_confirmation_id uuid := gen_random_uuid();
  v_movement_id uuid := gen_random_uuid();
  v_line_unit text;
  v_billing_unit text;
  v_content_unit text;
  v_purchase_unit text;
  v_base_unit text;
  v_expected_base_unit text;
  v_content_in_purchase_unit numeric;
  v_purchase_quantity numeric;
  v_physical_quantity numeric;
  v_observed_price numeric;
  v_normalized_price numeric;
  v_price_before numeric(18,8);
  v_price_after numeric(18,8);
  v_price_changed boolean := false;
  v_mapping_requires_confirmation boolean := false;
  v_allocated_line_quantity numeric := 0;
  v_allocation_order_quantity numeric;
  v_allocation_line_quantity numeric;
  v_already_received_for_order numeric;
  v_effective_allocation_count integer := 0;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_purchase_manager_or_admin() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Solo manager o admin puede confirmar una recepción.');
  END IF;

  IF p_invoice_line_id IS NULL OR p_mapping_version_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Faltan la línea de albarán o la versión de mapeo seleccionada.');
  END IF;
  IF length(v_key) = 0 OR length(v_key) > 200 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'La clave de idempotencia es obligatoria y debe tener como máximo 200 caracteres.');
  END IF;
  IF p_allocations IS NULL OR jsonb_typeof(p_allocations) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Las asignaciones a pedidos deben ser una lista, aunque esté vacía.');
  END IF;

  -- Serializa reintentos de la misma intención antes de tomar filas de negocio.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_key, 0));
  SELECT * INTO v_existing
  FROM public.purchase_receipt_confirmations
  WHERE idempotency_key = v_key;
  IF FOUND THEN
    IF v_existing.purchase_invoice_line_id = p_invoice_line_id THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'confirmation_id', v_existing.id,
        'stock_movement_id', v_existing.stock_movement_id,
        'physical_quantity', v_existing.physical_quantity,
        'base_unit', v_existing.base_unit,
        'normalized_unit_price', v_existing.normalized_unit_price,
        'price_changed', v_existing.price_changed,
        'price_locked', v_existing.price_locked
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'idempotency_conflict', 'message', 'La clave de idempotencia ya pertenece a otra recepción.');
  END IF;

  SELECT * INTO v_line
  FROM public.purchase_invoice_lines
  WHERE id = p_invoice_line_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'La línea de albarán no existe.');
  END IF;

  SELECT * INTO v_existing
  FROM public.purchase_receipt_confirmations
  WHERE purchase_invoice_line_id = v_line.id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'receipt_already_applied', 'message', 'La línea ya tiene una recepción económica confirmada.');
  END IF;

  SELECT * INTO v_invoice
  FROM public.purchase_invoices
  WHERE id = v_line.invoice_id
  FOR UPDATE;
  IF NOT FOUND OR v_invoice.supplier_id IS NULL OR trim(COALESCE(v_invoice.file_path, '')) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'El documento no tiene proveedor o archivo original válido.');
  END IF;
  IF trim(COALESCE(v_line.original_name, '')) = ''
     OR v_line.status IS DISTINCT FROM 'mapped'
     OR v_line.mapped_ingredient_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'La línea debe estar revisada, con nombre e ingrediente mapeado.');
  END IF;
  IF v_line.quantity IS NULL OR v_line.quantity <= 0
     OR v_line.unit_price IS NULL OR v_line.unit_price < 0
     OR trim(COALESCE(v_line.line_unit, '')) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Faltan cantidad física, unidad de línea o precio unitario positivo.');
  END IF;

  SELECT * INTO v_mapping
  FROM public.purchase_mapping_versions
  WHERE id = p_mapping_version_id
  FOR UPDATE;
  IF NOT FOUND OR v_mapping.status = 'rejected'::public.purchase_mapping_version_status
     OR v_mapping.supplier_id <> v_invoice.supplier_id
     OR v_mapping.ingredient_id IS NULL
     OR v_mapping.ingredient_id <> v_line.mapped_ingredient_id
     OR lower(trim(v_mapping.supplier_item_name)) <> lower(trim(v_line.original_name)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'La versión de mapeo no es válida para esta línea, proveedor e ingrediente.');
  END IF;

  -- Una propuesta se confirma por copia append-only solo al final, cuando ya
  -- pasaron todas las validaciones. Mientras tanto puede interpretarse para
  -- la previsualización sin dejar un hecho parcial.
  IF v_mapping.status = 'proposed'::public.purchase_mapping_version_status THEN
    SELECT * INTO v_effective_mapping
    FROM public.purchase_mapping_versions
    WHERE supersedes_id = v_mapping.id
      AND status = 'confirmed'::public.purchase_mapping_version_status;
    IF NOT FOUND THEN
      v_effective_mapping := v_mapping;
      v_mapping_requires_confirmation := true;
    END IF;
  ELSE
    v_effective_mapping := v_mapping;
  END IF;

  -- A later reusable descendant retires the whole chain. If the direct
  -- confirmed successor is selected, it must still be current and match
  -- the original line; never silently change ingredients.
  IF private.mapping_has_reusable_successor(v_effective_mapping.id)
     OR v_effective_mapping.supplier_id IS DISTINCT FROM v_invoice.supplier_id
     OR v_effective_mapping.ingredient_id IS DISTINCT FROM v_line.mapped_ingredient_id
     OR lower(trim(v_effective_mapping.supplier_item_name)) IS DISTINCT FROM lower(trim(v_line.original_name)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'El mapeo ya no está vigente o ha cambiado de ingrediente. Revisa la línea con la asociación actual.');
  END IF;

  SELECT * INTO v_ingredient
  FROM public.ingredients
  WHERE id = v_effective_mapping.ingredient_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'El ingrediente destino ya no existe.');
  END IF;

  v_line_unit := lower(trim(v_line.line_unit));
  v_billing_unit := lower(trim(COALESCE(v_effective_mapping.line_billing_unit, '')));
  v_content_unit := private.k4_normalize_unit(v_effective_mapping.line_content_unit);
  v_purchase_unit := private.k4_normalize_unit(v_ingredient.purchase_unit);
  v_base_unit := private.k4_normalize_unit(v_ingredient.base_unit);
  v_expected_base_unit := private.k4_base_unit_for_purchase_unit(v_purchase_unit);

  IF v_line_unit = '' OR v_billing_unit = '' OR v_line_unit <> v_billing_unit
     OR v_effective_mapping.line_content_qty IS NULL OR v_effective_mapping.line_content_qty <= 0
     OR v_content_unit IS NULL OR v_purchase_unit IS NULL OR v_base_unit IS NULL
     OR v_expected_base_unit IS NULL OR v_base_unit <> v_expected_base_unit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'La presentación no define una conversión física compatible con la unidad base del ingrediente.');
  END IF;

  v_content_in_purchase_unit := private.k4_convert_quantity(
    v_effective_mapping.line_content_qty,
    v_content_unit,
    v_purchase_unit
  );
  IF v_content_in_purchase_unit IS NULL OR v_content_in_purchase_unit <= 0
     OR abs(v_effective_mapping.conversion_factor - v_content_in_purchase_unit) > 0.00000001 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'El factor de conversión no coincide con el contenido físico declarado.');
  END IF;

  v_purchase_quantity := v_line.quantity * v_effective_mapping.conversion_factor;
  v_physical_quantity := private.k4_convert_quantity(v_purchase_quantity, v_purchase_unit, v_base_unit);
  v_observed_price := v_line.unit_price;
  v_normalized_price := v_observed_price / v_effective_mapping.conversion_factor;
  -- The stored net line total, independently certified from the immutable
  -- original PDF, has accounting precedence over a rounded displayed price
  -- ONLY for this exact historical SERHS source-bound K5 successor.
  IF auth.role() = 'service_role'
   AND v_invoice.id = '27475965-ea40-41a2-b871-30ea611eb4c7'::uuid
   AND v_invoice.invoice_number = 'FV826/091653'
   AND v_invoice.source = 'email' AND v_invoice.supplier_id = 8
   AND v_invoice.status = 'pending_mapping'
   AND v_invoice.content_sha256 = '95c7600b43895db2ddaf27f87d3d859b353795017260a299222a71a3689ede3f'
   AND v_invoice.base_amount=214.40 AND v_invoice.tax_amount=13.27
   AND v_invoice.total_amount=227.67
   AND v_line.id = '8a4e3177-014e-471c-a111-3bc275ec4974'::uuid
   AND v_line.original_name = 'RAM SENCERA 1,5L C/6'
   AND v_line.quantity=13 AND v_line.unit_price=11.02
   AND v_line.total_price=143.30
   AND v_mapping.id = 'f188a23d-a9a3-48b0-9299-fcab44e140fe'::uuid
   AND v_mapping.status='confirmed'
   AND v_effective_mapping.conversion_factor=9
   AND v_ingredient.id = '789d0b3a-ef8c-459b-980f-9af288746840'::uuid
   AND v_ingredient.name='Leche entera'
   AND v_purchase_quantity=117
   AND v_physical_quantity=117000
   AND abs(v_line.quantity*v_line.unit_price-v_line.total_price)
     <=v_line.quantity*0.005+0.0051
   AND EXISTS(
     SELECT 1 FROM public.purchase_interpretation_proposals p
     JOIN public.purchase_interpretation_proposals parent ON parent.id=p.supersedes_proposal_id
     JOIN public.document_extractions e ON e.id=p.document_extraction_id
     JOIN public.purchase_email_documents mail ON mail.invoice_id=v_invoice.id
     WHERE p.id=v_line.interpretation_proposal_id
       AND p.purchase_invoice_id=v_invoice.id AND p.status='ready_for_review'
       AND p.mapping_version_id=v_mapping.id
       AND p.ingredient_id=v_ingredient.id
       AND p.source_file_hash=v_invoice.content_sha256
       AND p.review_reasons='{}'::text[] AND p.warnings='{}'::text[]
       AND p.physical_quantity=v_physical_quantity AND p.purchase_quantity=v_purchase_quantity
       AND p.base_unit='ml' AND p.purchase_unit='l'
       AND p.normalized_unit_price=round(v_line.total_price/v_purchase_quantity,8)
       AND p.provenance->'revision'->>'kind'='verified_serhs_original_net_price_v1'
       AND p.provenance->'revision'->>'source_hash'=v_invoice.content_sha256
       AND p.pricing->>'verified_net_price_from_original'='true'
       AND parent.purchase_invoice_id=v_invoice.id
       AND parent.provenance->>'source'='mistral_canonical'
       AND parent.review_reasons=ARRAY['descuento_sin_porcentaje_verificado','cantidad_precio_importe_no_reconcilian']::text[]
       AND e.invoice_id=v_invoice.id AND e.status='success'
       AND e.file_version_hash=v_invoice.content_sha256
       AND e.raw_json_artifact->>'extractor'='mistral'
       AND mail.status='imported' AND mail.supplier_id=8
       AND mail.content_sha256=v_invoice.content_sha256
       AND mail.storage_path=v_invoice.file_path
       AND lower(mail.sender_email)='grupserhs@grupserhs.com'
       AND EXISTS(SELECT 1 FROM public.purchase_supplier_sender_addresses adr
         WHERE lower(adr.sender_email)=lower(mail.sender_email)
          AND adr.supplier_id=8 AND adr.confirmed_by_owner)
   )
  THEN
    v_normalized_price := v_line.total_price / v_purchase_quantity;
  END IF;
  IF v_purchase_quantity <= 0 OR v_physical_quantity IS NULL OR v_physical_quantity <= 0
     OR v_normalized_price < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'No se puede normalizar la cantidad física o el precio de la línea.');
  END IF;

  -- Valida primero la forma y la suma de todas las asignaciones. Una recepción
  -- sin pedido es válida: la lista vacía no genera filas de conciliación.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_allocations) AS a(value)
    WHERE jsonb_typeof(a.value) <> 'object'
       OR COALESCE(a.value->>'purchase_order_item_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR jsonb_typeof(a.value->'quantity_in_order_unit') <> 'number'
       OR jsonb_typeof(a.value->'quantity_in_invoice_line_unit') <> 'number'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Cada asignación debe indicar una línea de pedido y dos cantidades numéricas positivas.');
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_allocations) AS a(value)
    GROUP BY a.value->>'purchase_order_item_id'
    HAVING count(*) > 1
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Una línea de pedido solo puede aparecer una vez por recepción.');
  END IF;

  FOR v_allocation IN
    SELECT a.value
    FROM jsonb_array_elements(p_allocations) AS a(value)
    ORDER BY (a.value->>'purchase_order_item_id')::uuid
  LOOP
    v_allocation_order_quantity := (v_allocation->>'quantity_in_order_unit')::numeric;
    v_allocation_line_quantity := (v_allocation->>'quantity_in_invoice_line_unit')::numeric;
    IF v_allocation_order_quantity <= 0 OR v_allocation_line_quantity <= 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Las cantidades asignadas deben ser positivas.');
    END IF;
    SELECT * INTO v_order_item
    FROM public.purchase_order_items
    WHERE id = (v_allocation->>'purchase_order_item_id')::uuid
    FOR UPDATE;
    IF NOT FOUND OR v_order_item.ingredient_id <> v_ingredient.id THEN
      RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Una asignación no pertenece al ingrediente de esta recepción.');
    END IF;
    SELECT COALESCE(sum(a.quantity_in_order_unit), 0)
    INTO v_already_received_for_order
    FROM public.purchase_order_item_receipt_allocations a
    WHERE a.purchase_order_item_id = v_order_item.id
      AND a.status = 'confirmed'::public.purchase_receipt_allocation_status
      AND NOT EXISTS (
        SELECT 1
        FROM public.purchase_order_item_receipt_allocations successor
        WHERE successor.supersedes_id = a.id
          AND successor.status = 'confirmed'::public.purchase_receipt_allocation_status
      );
    IF v_already_received_for_order + v_allocation_order_quantity > v_order_item.quantity + 0.00000001 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'La asignación supera la cantidad pendiente de una línea de pedido.');
    END IF;
    v_allocated_line_quantity := v_allocated_line_quantity + v_allocation_line_quantity;
    v_effective_allocation_count := v_effective_allocation_count + 1;
  END LOOP;
  IF v_allocated_line_quantity > v_line.quantity + 0.00000001 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review', 'message', 'Las asignaciones superan la cantidad recibida en la línea.');
  END IF;

  -- Native email delivery receipts retain the original date and evidence.
  -- Historical corrections never overwrite a later or manually held cost.
  SELECT p.document_extraction_id INTO v_native_extraction_id
  FROM public.purchase_interpretation_proposals p
  WHERE p.id=v_line.interpretation_proposal_id
    AND p.provenance->>'source'='sanilec_native_delivery_pdf';
  v_native_delivery:=FOUND;
  v_movement_at:=v_now;
  IF v_native_delivery THEN
    IF private.sanilec_delivery_source_block(v_line.interpretation_proposal_id) IS NOT NULL THEN
      RETURN jsonb_build_object('ok',false,'code','native_source_invalid','message','La evidencia nativa no es válida.');
    END IF;
    v_native_roll_length:=substring(upper(v_line.original_name) from '[0-9]+[[:space:]]*X[[:space:]]*([0-9]+)[[:space:]]*MTS\.?');
    IF v_ingredient.purchase_unit='m' AND v_native_roll_length IS NOT NULL
       AND v_effective_mapping.conversion_factor IS DISTINCT FROM v_native_roll_length::numeric THEN
      RETURN jsonb_build_object('ok',false,'code','roll_length_conflict','message','La longitud del rollo no coincide con la presentación.');
    END IF;
    IF EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.ingredient_id=v_ingredient.id
       AND s.movement_date >= (v_invoice.invoice_date::timestamp AT TIME ZONE 'Europe/Madrid')
       AND (s.origin IN ('inventory_count','manager_adjustment','migration','reversal')
         OR (s.origin='legacy' AND s.movement_type='PURCHASE' AND s.movement_date < ((v_invoice.invoice_date+3)::timestamp AT TIME ZONE 'Europe/Madrid')))) THEN
      RETURN jsonb_build_object('ok',false,'code','later_stock_reconciliation','message','Hay una regularización posterior a la entrega.');
    END IF;
    v_movement_at:=(v_invoice.invoice_date::timestamp AT TIME ZONE 'Europe/Madrid');
    v_preserve_reference_price:=v_invoice.invoice_date < (v_now AT TIME ZONE 'Europe/Madrid')::date-2
      OR EXISTS(SELECT 1 FROM public.ingredient_price_history ph
        WHERE ph.ingredient_id=v_ingredient.id AND
        ((ph.source='manual' AND ph.changed_at::date>=v_invoice.invoice_date)
          OR (ph.source='native_invoice_evidence' AND coalesce(ph.provenance->>'delivery_date','9999-12-31')>=v_invoice.invoice_date::text)
          OR (ph.source='receipt_confirmation' AND EXISTS(
              SELECT 1 FROM public.purchase_invoices other WHERE other.id=ph.purchase_invoice_id AND other.invoice_date>=v_invoice.invoice_date))))
      OR (coalesce(v_ingredient.updated_at::date>=v_invoice.invoice_date,false) AND NOT EXISTS(
          SELECT 1 FROM public.ingredient_price_history ph WHERE ph.ingredient_id=v_ingredient.id AND ph.new_price=v_ingredient.current_price))
      OR (v_ingredient.current_price>0 AND abs(v_normalized_price-v_ingredient.current_price)>v_ingredient.current_price*0.25);
  END IF;
  v_price_before := v_ingredient.current_price;
  -- Una entrega gratuita mantiene el precio de referencia.
  v_price_after := CASE WHEN v_ingredient.price_locked OR v_preserve_reference_price OR v_normalized_price = 0
    THEN v_price_before ELSE v_normalized_price END;
  v_price_changed := NOT v_ingredient.price_locked AND NOT v_preserve_reference_price AND v_normalized_price > 0
    AND abs(v_price_before - v_normalized_price) > 0.00000001;

  IF p_dry_run THEN
    RETURN jsonb_build_object(
      'ok', true,
      'preview', true,
      'line_name', v_line.original_name,
      'ingredient_id', v_ingredient.id,
      'ingredient_name', v_ingredient.name,
      'mapping_version_id', v_effective_mapping.id,
      'mapping_will_be_confirmed', v_mapping_requires_confirmation,
      'line_billing_unit', v_effective_mapping.line_billing_unit,
      'line_content_qty', v_effective_mapping.line_content_qty,
      'line_content_unit', v_effective_mapping.line_content_unit,
      'conversion_factor', v_effective_mapping.conversion_factor,
      'physical_quantity', v_physical_quantity,
      'base_unit', v_base_unit,
      'purchase_quantity', v_purchase_quantity,
      'purchase_unit', v_purchase_unit,
      'observed_unit_price', v_observed_price,
      'normalized_unit_price', v_normalized_price,
      'price_before', v_price_before,
      'price_after', v_price_after,
      'price_locked', v_ingredient.price_locked,
      'price_changed', v_price_changed,
      'allocation_count', v_effective_allocation_count
    );
  END IF;

  IF v_mapping_requires_confirmation THEN
    INSERT INTO public.purchase_mapping_versions (
      legacy_mapping_id, supplier_id, supplier_item_name, ingredient_id,
      conversion_factor, line_billing_unit, line_content_qty, line_content_unit,
      status, supersedes_id, source_document_extraction_id, idempotency_key,
      proposed_by, confirmed_by, confirmed_at, note
    ) VALUES (
      v_mapping.legacy_mapping_id, v_mapping.supplier_id, v_mapping.supplier_item_name, v_mapping.ingredient_id,
      v_mapping.conversion_factor, v_mapping.line_billing_unit, v_mapping.line_content_qty, v_mapping.line_content_unit,
      'confirmed'::public.purchase_mapping_version_status, v_mapping.id, v_mapping.source_document_extraction_id,
      'receipt-map:' || v_key, v_mapping.proposed_by, v_actor_id, v_now,
      'Confirmada por apply_receipt_line'
    )
    RETURNING * INTO v_effective_mapping;
  END IF;

  INSERT INTO public.stock_movements (
    id, movement_type, ingredient_id, quantity, unit, unit_price, total_amount,
    movement_date, reference_doc, original_description, processed_by,
    reference_type, reference_id, idempotency_key, origin, actor_profile_id,
    mapping_version_id, source_document_extraction_id, correlation_id, provenance
  ) VALUES (
    v_movement_id, 'PURCHASE', v_ingredient.id, v_physical_quantity, v_base_unit,
    v_normalized_price, v_normalized_price * v_purchase_quantity,
    v_movement_at, 'RECEIPT:' || v_confirmation_id::text, v_line.original_name,
    'apply_receipt_line', 'purchase_invoice_line'::public.stock_reference_type,
    v_line.id, v_key, 'receipt_confirmation'::public.stock_movement_origin,
    v_actor_id, v_effective_mapping.id, CASE WHEN v_native_delivery THEN v_native_extraction_id ELSE v_effective_mapping.source_document_extraction_id END,
    v_confirmation_id,
    jsonb_build_object(
      'schema_version', 'k4',
      'native_delivery', v_native_delivery,
      'document_date', v_invoice.invoice_date,
      'receipt_confirmation_id', v_confirmation_id,
      'purchase_invoice_id', v_invoice.id,
      'purchase_invoice_line_id', v_line.id,
      'supplier_id', v_invoice.supplier_id,
      'mapping_version_id', v_effective_mapping.id,
      'observed_unit_price', v_observed_price,
      'normalized_unit_price', v_normalized_price,
      'purchase_unit', v_purchase_unit,
      'purchase_quantity', v_purchase_quantity,
      'base_unit', v_base_unit,
      'physical_quantity', v_physical_quantity
    )
  );

  INSERT INTO public.purchase_receipt_confirmations (
    id, purchase_invoice_line_id, purchase_invoice_id, supplier_id, ingredient_id,
    mapping_version_id, source_document_extraction_id, stock_movement_id,
    actor_profile_id, idempotency_key, physical_quantity, base_unit,
    purchase_quantity, purchase_unit, observed_unit_price, normalized_unit_price,
    price_before, price_after, price_locked, price_changed, confirmed_at, provenance
  ) VALUES (
    v_confirmation_id, v_line.id, v_invoice.id, v_invoice.supplier_id, v_ingredient.id,
    v_effective_mapping.id, CASE WHEN v_native_delivery THEN v_native_extraction_id ELSE v_effective_mapping.source_document_extraction_id END, v_movement_id,
    v_actor_id, v_key, v_physical_quantity, v_base_unit,
    v_purchase_quantity, v_purchase_unit, v_observed_price, v_normalized_price,
    v_price_before, v_price_after, v_ingredient.price_locked, v_price_changed, v_now,
    jsonb_build_object(
      'schema_version', 'k4',
      'native_delivery', v_native_delivery,
      'reference_price_preserved', v_preserve_reference_price,
      'line_status_at_confirmation', v_line.status,
      'allocation_count', v_effective_allocation_count,
      'source_document_path', v_invoice.file_path
    )
  );

  FOR v_allocation IN
    SELECT a.value
    FROM jsonb_array_elements(p_allocations) AS a(value)
    ORDER BY (a.value->>'purchase_order_item_id')::uuid
  LOOP
    INSERT INTO public.purchase_order_item_receipt_allocations (
      purchase_order_item_id, purchase_invoice_line_id,
      quantity_in_order_unit, quantity_in_invoice_line_unit,
      mapping_version_id, status, idempotency_key,
      proposed_by, confirmed_by, confirmed_at, note
    ) VALUES (
      (v_allocation->>'purchase_order_item_id')::uuid, v_line.id,
      (v_allocation->>'quantity_in_order_unit')::numeric,
      (v_allocation->>'quantity_in_invoice_line_unit')::numeric,
      v_effective_mapping.id, 'confirmed'::public.purchase_receipt_allocation_status,
      'receipt-allocation:' || v_confirmation_id::text || ':' || (v_allocation->>'purchase_order_item_id'),
      v_actor_id, v_actor_id, v_now, 'Confirmada por apply_receipt_line'
    );
  END LOOP;

  IF v_price_changed THEN
    PERFORM set_config('app.receipt_confirmation_price_write', 'on', true);
    UPDATE public.ingredients
    SET current_price = v_normalized_price,
        updated_at = v_now
    WHERE id = v_ingredient.id
    RETURNING current_price INTO v_price_after;

    IF abs(v_price_after - v_normalized_price) > 0.00000001 THEN
      RAISE EXCEPTION 'K4_NEEDS_REVIEW: El modelo de precio no produjo el precio normalizado esperado.';
    END IF;

    INSERT INTO public.ingredient_price_history (
      ingredient_id, old_price, new_price, changed_by, changed_at, source,
      purchase_invoice_id, purchase_invoice_line_id, mapping_version_id,
      receipt_confirmation_id, stock_movement_id, idempotency_key, provenance
    ) VALUES (
      v_ingredient.id, v_price_before, v_price_after, v_actor_id, v_now,
      'receipt_confirmation', v_invoice.id, v_line.id, v_effective_mapping.id,
      v_confirmation_id, v_movement_id, 'receipt-price:' || v_key,
      jsonb_build_object(
        'schema_version', 'k4',
        'observed_unit_price', v_observed_price,
        'normalized_unit_price', v_normalized_price,
        'purchase_unit', v_purchase_unit,
        'price_model', 'canonical_purchase_unit'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'confirmation_id', v_confirmation_id,
    'stock_movement_id', v_movement_id,
    'mapping_version_id', v_effective_mapping.id,
    'physical_quantity', v_physical_quantity,
    'base_unit', v_base_unit,
    'purchase_quantity', v_purchase_quantity,
    'purchase_unit', v_purchase_unit,
    'observed_unit_price', v_observed_price,
    'normalized_unit_price', v_normalized_price,
    'price_before', v_price_before,
    'price_after', v_price_after,
    'price_locked', v_ingredient.price_locked,
    'price_changed', v_price_changed,
    'allocation_count', v_effective_allocation_count
  );
END;
$function$

;
CREATE OR REPLACE FUNCTION public.apply_receipt_line(p_invoice_line_id uuid, p_mapping_version_id uuid, p_allocations jsonb DEFAULT '[]'::jsonb, p_idempotency_key text DEFAULT NULL::text, p_dry_run boolean DEFAULT false, p_interpretation_proposal_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_invoice public.purchase_invoices%ROWTYPE;
  v_version text := 'mistral-ocr-4-1-document-observation-v2';
BEGIN
  IF p_interpretation_proposal_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review',
      'message', 'La recepción exige una propuesta Mistral vigente.');
  END IF;

  -- The native Sanilec delivery profile has its own source-bound validator.
  -- Manual review still goes through the existing authenticated K4 path;
  -- the service-only automated RPC is not exposed to the user role.
  IF EXISTS(SELECT 1 FROM public.purchase_interpretation_proposals p
    JOIN public.purchase_invoice_lines l ON l.interpretation_proposal_id=p.id
    WHERE p.id=p_interpretation_proposal_id AND l.id=p_invoice_line_id
      AND l.superseded_by_extraction_id IS NULL
      AND p.provenance->>'source'='sanilec_native_delivery_pdf') THEN
    -- K4 validates the native source in its existing SECURITY DEFINER path.
    RETURN private.apply_receipt_line_with_proposal_idempotent(
      p_invoice_line_id,p_mapping_version_id,p_allocations,p_idempotency_key,p_dry_run,p_interpretation_proposal_id);
  END IF;

  SELECT i.* INTO v_invoice
  FROM public.purchase_invoice_lines l
  JOIN public.purchase_invoices i ON i.id = l.invoice_id
  JOIN public.purchase_interpretation_proposals p
    ON p.id = l.interpretation_proposal_id
  JOIN public.document_extractions e ON e.id = p.document_extraction_id
  WHERE l.id = p_invoice_line_id
    AND l.superseded_by_extraction_id IS NULL
    AND p.id = p_interpretation_proposal_id
    AND e.invoice_id = i.id
    AND e.extractor_version = v_version
    AND e.status = 'success';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review',
      'message', 'La línea activa no procede de una extracción Mistral vigente.');
  END IF;

  -- Dos fotos del mismo papel tienen líneas distintas. La idempotencia por
  -- línea no basta para impedir que ambas creen stock.
  IF v_invoice.duplicate_of_invoice_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'duplicate_invoice',
      'message', 'Esta captura duplica otro albarán y no admite recepción.');
  END IF;

  IF v_invoice.expected_pages IS NULL OR
     (CASE WHEN v_invoice.source = 'email'
      AND lower(v_invoice.file_path) LIKE '%.pdf'
    THEN NOT EXISTS(
      SELECT 1 FROM public.document_extractions verified
      WHERE verified.invoice_id = v_invoice.id
        AND verified.file_version_hash = v_invoice.content_sha256
        AND verified.extractor_version = v_version
        AND verified.status = 'success'
        AND jsonb_typeof(verified.raw_json_artifact->'response'->'pages') = 'array'
        AND jsonb_array_length(verified.raw_json_artifact->'response'->'pages') = v_invoice.expected_pages
    )
    ELSE 1 + (SELECT count(*) FROM public.purchase_invoice_attachments a
      WHERE a.invoice_id = v_invoice.id) < v_invoice.expected_pages END)
     OR NOT EXISTS (
       SELECT 1 FROM public.document_extractions e
       WHERE e.invoice_id = v_invoice.id
         AND e.file_version_hash = v_invoice.content_sha256
         AND e.extractor_version = v_version AND e.status = 'success'
     )
     OR EXISTS (
       SELECT 1 FROM public.purchase_invoice_attachments a
       WHERE a.invoice_id = v_invoice.id
         AND NOT EXISTS (
           SELECT 1 FROM public.document_extractions e
           WHERE e.invoice_id = v_invoice.id
             AND e.file_version_hash = a.content_sha256
             AND e.extractor_version = v_version AND e.status = 'success'
         )
     ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_review',
      'message', 'Falta una extracción Mistral válida para alguna hoja del albarán.');
  END IF;

  RETURN private.apply_receipt_line_with_proposal_idempotent(
    p_invoice_line_id, p_mapping_version_id, p_allocations,
    p_idempotency_key, p_dry_run, p_interpretation_proposal_id
  );
END;
$function$

;
