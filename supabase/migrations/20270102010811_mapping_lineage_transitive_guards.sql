-- Retire all ancestors of a reusable mapping, including those separated by drafts.
CREATE OR REPLACE FUNCTION private.mapping_has_reusable_successor(p_mapping_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path TO ''
AS $function$
 WITH RECURSIVE descendants(id) AS (
   SELECT id FROM public.purchase_mapping_versions WHERE supersedes_id=p_mapping_id
   UNION
   SELECT m.id FROM public.purchase_mapping_versions m JOIN descendants d ON m.supersedes_id=d.id
 )
 SELECT EXISTS(
  SELECT 1 FROM descendants d JOIN public.purchase_mapping_versions s ON s.id=d.id
  WHERE s.status='confirmed' OR (s.status='proposed' AND s.legacy_mapping_id IS NOT NULL
    AND s.idempotency_key='k5-legacy-import:'||s.legacy_mapping_id::text)
 );
$function$;
REVOKE ALL ON FUNCTION private.mapping_has_reusable_successor(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.apply_native_invoice_cost(p_proposal_id uuid, p_dry_run boolean)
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
 OR private.mapping_has_reusable_successor(m.id)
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
 IF v_old<=0 OR abs(v_price-v_old)>v_old*0.25 THEN
  -- Significant changes need corroboration from distinct physical delivery
  -- notes, not duplicated copies of one invoice. Each line is a reconciled
  -- native observation with current matching identity, unit and price.
  SELECT count(DISTINCT qe.raw_json_artifact->'response'->'rows'->q.source_row_index->>'deliveryNoteNumber')
  INTO v_support_count
  FROM public.purchase_interpretation_proposals q
  JOIN public.purchase_invoice_lines ql ON ql.interpretation_proposal_id=q.id AND ql.superseded_by_extraction_id IS NULL
  JOIN public.purchase_invoices qi ON qi.id=q.purchase_invoice_id
  JOIN public.document_extractions qe ON qe.id=q.document_extraction_id AND qe.invoice_id=qi.id
  JOIN public.purchase_mapping_versions qm ON qm.id=q.mapping_version_id
  WHERE q.ingredient_id=g.id AND qm.ingredient_id=g.id AND qm.supplier_id=1
  AND qi.supplier_id=1 AND qi.source='email' AND qi.document_kind='monthly_invoice'
  AND qi.status NOT IN ('discarded','ocr_failed') AND qi.duplicate_of_invoice_id IS NULL
  AND qe.status='success' AND qe.file_version_hash=qi.content_sha256 AND q.source_file_hash=qe.file_version_hash
  AND qe.raw_json_artifact->>'extractor'='ametller_native_pdf'
  AND qe.raw_json_artifact->'response'->>'inventory_effects'='false'
  AND qe.raw_json_artifact->'canonical'->'lines'->q.source_row_index=q.observed
  AND q.provenance->>'source'='ametller_native_pdf' AND q.status='ready_for_review'
  AND cardinality(q.review_reasons)=0 AND cardinality(q.warnings)=0
  AND ql.status='mapped' AND ql.mapped_ingredient_id=g.id
  AND q.observed->>'supplier_product_code_raw'=p.observed->>'supplier_product_code_raw'
  AND q.observed->>'billing_unit_raw'=p.observed->>'billing_unit_raw'
  AND q.purchase_unit=g.purchase_unit AND qm.conversion_factor=m.conversion_factor
  AND (qm.status='confirmed' OR (qm.status='proposed' AND qm.legacy_mapping_id IS NOT NULL AND qm.idempotency_key='k5-legacy-import:'||qm.legacy_mapping_id::text))
  AND NOT private.mapping_has_reusable_successor(qm.id)
  AND (qe.raw_json_artifact->'response'->'rows'->q.source_row_index->>'deliveryNoteDate')::date BETWEEN v_date-30 AND v_date
  AND (qe.raw_json_artifact->'response'->'rows'->q.source_row_index->>'deliveryNoteNumber') IS NOT NULL
  AND round((q.observed->>'unit_price_raw')::numeric/nullif(qm.conversion_factor,0),8)=v_price;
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
 jsonb_build_object('schema_version','native-invoice-cost-v1','document_extraction_id',e.id,
 'proposal_id',p.id,'original_document_sha256',e.file_version_hash,'delivery_date',v_date,
 'delivery_note',v_row->>'deliveryNoteNumber','inventory_effects',false,'corroborating_delivery_notes',v_support_count));
 RETURN jsonb_build_object('ok',true,'reason','applied','previous',v_old,'proposed',v_price);
END; $function$;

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

  v_price_before := v_ingredient.current_price;
  -- Una entrega gratuita mantiene el precio de referencia.
  v_price_after := CASE WHEN v_ingredient.price_locked OR v_normalized_price = 0
    THEN v_price_before ELSE v_normalized_price END;
  v_price_changed := NOT v_ingredient.price_locked AND v_normalized_price > 0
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
    v_now, 'RECEIPT:' || v_confirmation_id::text, v_line.original_name,
    'apply_receipt_line', 'purchase_invoice_line'::public.stock_reference_type,
    v_line.id, v_key, 'receipt_confirmation'::public.stock_movement_origin,
    v_actor_id, v_effective_mapping.id, v_effective_mapping.source_document_extraction_id,
    v_confirmation_id,
    jsonb_build_object(
      'schema_version', 'k4',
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
    v_effective_mapping.id, v_effective_mapping.source_document_extraction_id, v_movement_id,
    v_actor_id, v_key, v_physical_quantity, v_base_unit,
    v_purchase_quantity, v_purchase_unit, v_observed_price, v_normalized_price,
    v_price_before, v_price_after, v_ingredient.price_locked, v_price_changed, v_now,
    jsonb_build_object(
      'schema_version', 'k4',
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
$function$;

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
 IF NOT FOUND OR p.status<>'ready_for_review' OR p.supplier_id NOT IN (5,8,9,10,11)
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
 OR e.raw_json_artifact->'response'->>'profile' IS DISTINCT FROM (CASE i.supplier_id WHEN 5 THEN 'abril_financial_v1' WHEN 8 THEN 'serhs_financial_v1' WHEN 9 THEN 'sanilec_financial_v1' WHEN 10 THEN 'froneri_financial_v1' WHEN 11 THEN 'sant_aniol_financial_v1' END)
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
 OR (i.supplier_id<>8 AND COALESCE(v_row->>'deliveryNoteDate','') !~ '^\d{4}-\d{2}-\d{2}$')
 OR COALESCE(v_row->>'unitPrice','') !~ '^\d+(\.\d{1,6})?$'
 OR COALESCE(v_row->>'quantity','') !~ '^\d+(\.\d{1,6})?$'
 OR COALESCE(v_row->>'netAmount','') !~ '^\d+(\.\d{1,2})?$'
 THEN RETURN jsonb_build_object('ok',false,'reason','source_row_mismatch'); END IF;
 v_date:=COALESCE((v_row->>'deliveryNoteDate')::date,i.invoice_date);
 IF v_date>i.invoice_date OR (v_row->>'quantity')::numeric<=0 OR (v_row->>'unitPrice')::numeric<=0
 OR (v_row->>'netAmount')::numeric<=0
 THEN RETURN jsonb_build_object('ok',true,'reason','free_or_credit_no_cost'); END IF;
 IF i.supplier_id=8 THEN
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
 OR p.line_unit IS DISTINCT FROM m.line_billing_unit
 OR p.line_quantity IS DISTINCT FROM (v_row->>'quantity')::numeric
 OR p.line_total IS DISTINCT FROM (v_row->>'netAmount')::numeric
 OR p.purchase_quantity IS DISTINCT FROM p.line_quantity*m.conversion_factor
 THEN RETURN jsonb_build_object('ok',false,'reason','mapping_changed'); END IF;
 v_price:=round((CASE WHEN i.supplier_id=8 THEN (v_row->>'netAmount')::numeric/(v_row->>'quantity')::numeric ELSE (v_row->>'unitPrice')::numeric END)/m.conversion_factor,8);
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
 AND round((CASE WHEN i.supplier_id=8 THEN (v_lines->q.source_row_index->>'netAmount')::numeric/nullif((v_lines->q.source_row_index->>'quantity')::numeric,0) ELSE (v_lines->q.source_row_index->>'unitPrice')::numeric END)/nullif(qm.conversion_factor,0),8) IS DISTINCT FROM v_price)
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
  AND round((CASE WHEN i.supplier_id=8 THEN (q.observed->>'line_total_raw')::numeric/nullif((q.observed->>'quantity_raw')::numeric,0) ELSE (q.observed->>'unit_price_raw')::numeric END)/nullif(qm.conversion_factor,0),8)=v_price;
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
