-- Add independent presentation visibility, while published remains the verified-data flag.
ALTER TABLE public.bdp_native_recipe_variants ADD COLUMN visible_on_carta boolean NOT NULL DEFAULT true;
GRANT SELECT (visible_on_carta) ON public.bdp_native_recipe_variants TO anon, authenticated;
GRANT UPDATE (visible_on_carta,title_es,title_ca,title_en,photo_url) ON public.bdp_native_recipe_variants TO authenticated;
CREATE POLICY "Carta managers edit native presentations" ON public.bdp_native_recipe_variants
 FOR UPDATE TO authenticated USING (published AND public.can_manage_carta())
 WITH CHECK (published AND public.can_manage_carta());
ALTER TABLE public.bdp_native_recipe_variants ADD CONSTRAINT native_carta_titles_valid
 CHECK (length(btrim(title_es)) BETWEEN 1 AND 120 AND length(btrim(title_ca)) BETWEEN 1 AND 120 AND length(btrim(title_en)) BETWEEN 1 AND 120
 AND (photo_url IS NULL OR (length(photo_url)<=2048 AND photo_url LIKE 'https://%')));

-- Only established native identities are accepted; do not generate numeric pseudo-PLUs.
CREATE FUNCTION private.resolve_native_event_product(p_product_id text, p_staff boolean)
RETURNS TABLE(name text,price numeric,category text,price_pavello numeric)
LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT v.title_es,v.price_carta,
        nullif(concat_ws(' · ',nullif(btrim(b.category_parent_name),''),nullif(btrim(b.category_child_name),'')),''),
        v.price_pavello
 FROM public.bdp_native_recipe_variants v
 JOIN public.v_staff_encargo_menu_items b ON b.articulo_id=v.articulo_id
 JOIN public.bdp_articulos a ON a.id=v.articulo_id
 JOIN public.recipes r ON r.id=v.recipe_id
 WHERE p_product_id=v.articulo_id::text||':'||v.native_proportion::text
   AND v.published AND NOT a.archivado_en_bdp AND r.is_sellable
   AND ((p_staff AND public.can_manage_encargos()) OR (v.visible_on_carta AND b.is_carta_active
       AND EXISTS (SELECT 1 FROM public.v_public_menu_items p WHERE p.articulo_id=v.articulo_id)))
$$;
REVOKE ALL ON FUNCTION private.resolve_native_event_product(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.resolve_native_event_product(text,boolean) TO service_role;
CREATE FUNCTION private.event_variant_allowed(p_product_id text,p_enabled text[])
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT p_enabled IS NULL OR p_product_id=ANY(p_enabled)
  OR EXISTS (SELECT 1 FROM public.bdp_native_recipe_variants v
    WHERE v.articulo_id::text||':'||v.native_proportion::text=p_product_id
      AND ((v.native_proportion=1 AND v.articulo_id::text=ANY(p_enabled))
        OR (v.legacy_articulo_id IS NOT NULL AND v.legacy_articulo_id::text=ANY(p_enabled))))
$$;
REVOKE ALL ON FUNCTION private.event_variant_allowed(text,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.event_variant_allowed(text,text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.create_event_order(p_slug text, p_responsible_name text, p_items jsonb, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_event_id uuid;
  v_event_date date;
  v_event_time time;
  v_event_active boolean;
  v_enabled_ids text[];
  v_event_ts timestamptz;

  v_responsible text;
  v_total numeric := 0;
  v_item jsonb;
  v_pid text;
  v_qty integer;
  v_name text;
  v_price numeric;
  v_category text;
  v_items_out jsonb := '[]'::jsonb;
  v_any boolean := false;
  v_order_id uuid;

  y int;
  mo int;
  d int;
  hh int;
  mi int;
BEGIN
  v_responsible := trim(coalesce(p_responsible_name, ''));
  IF v_responsible = '' THEN
    RAISE EXCEPTION 'responsable_requerido';
  END IF;

  IF p_slug IS NULL OR trim(p_slug) = '' THEN
    RAISE EXCEPTION 'slug_requerido';
  END IF;

  SELECT e.id, e.event_date, e.event_time, e.is_active, e.enabled_product_ids
  INTO v_event_id, v_event_date, v_event_time, v_event_active, v_enabled_ids
  FROM public.events e
  WHERE e.slug = trim(p_slug)
  LIMIT 1;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF v_event_active IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('ok', false, 'error', 'event_inactive');
  END IF;

  y := EXTRACT(YEAR FROM v_event_date)::int;
  mo := EXTRACT(MONTH FROM v_event_date)::int;
  d := EXTRACT(DAY FROM v_event_date)::int;
  hh := EXTRACT(HOUR FROM v_event_time)::int;
  mi := EXTRACT(MINUTE FROM v_event_time)::int;
  v_event_ts := make_timestamptz(y, mo, d, hh, mi, 0, 'Europe/Madrid');

  IF v_event_ts < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'event_past');
  END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'items_invalidos';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid := trim(coalesce(v_item->>'product_id', ''));
    v_qty := NULLIF(trim(coalesce(v_item->>'quantity', '')), '')::int;

    IF v_pid = '' THEN
      RAISE EXCEPTION 'product_id_requerido';
    END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'quantity_invalida';
    END IF;

    IF v_enabled_ids IS NOT NULL AND NOT private.event_variant_allowed(v_pid,v_enabled_ids) THEN
      RAISE EXCEPTION 'producto_no_permitido: %', v_pid;
    END IF;

    v_name := NULL;
    v_price := NULL;
    v_category := NULL;

    IF position(':' in v_pid)>0 THEN
      IF coalesce((v_item->>'is_half')::boolean,false) THEN RAISE EXCEPTION 'variante_no_admite_media_racion'; END IF;
      SELECT n.name,n.price,n.category INTO v_name,v_price,v_category
      FROM private.resolve_native_event_product(v_pid,false) n;
    ELSE
    SELECT ep.name, ep.price, ep.category
    INTO v_name, v_price, v_category
    FROM public.event_products ep
    WHERE ep.product_id = v_pid
      AND ep.is_active = true
    LIMIT 1;

    IF v_name IS NULL OR v_price IS NULL THEN
      SELECT
        trim(coalesce(v.carta_nombre, '')),
        v.precio::numeric,
        nullif(
          trim(
            both ' · '
            from concat_ws(
              ' · ',
              nullif(trim(coalesce(v.category_parent_name, '')), ''),
              nullif(trim(coalesce(v.category_child_name, '')), '')
            )
          ),
          ''
        )
      INTO v_name, v_price, v_category
      FROM public.v_public_menu_items v
      WHERE v.articulo_id::text = v_pid
      LIMIT 1;
    END IF;

    END IF;

    IF v_name IS NULL OR v_name = '' OR v_price IS NULL THEN
      RAISE EXCEPTION 'producto_no_disponible: %', v_pid;
    END IF;

  INSERT INTO public.event_products (product_id, name, price, category, is_active)
  VALUES (v_pid, v_name, v_price, v_category, true)
  ON CONFLICT (product_id) DO UPDATE SET
    name = EXCLUDED.name,
    price = EXCLUDED.price,
    category = COALESCE(EXCLUDED.category, public.event_products.category),
    is_active = true,
    updated_at = now();

    v_any := true;
    v_total := v_total + (v_price * v_qty);
    v_items_out := v_items_out || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_pid,
        'name', v_name,
        'quantity', v_qty,
        'unit_price', v_price
      )
    );
  END LOOP;

  IF v_any IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'items_vacios';
  END IF;

  INSERT INTO public.event_orders(event_id, responsible_name, items, total_amount, notes)
  VALUES (v_event_id, v_responsible, v_items_out, v_total, NULLIF(trim(coalesce(p_notes,'')), ''))
  RETURNING id INTO v_order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_order_id,
    'event_id', v_event_id,
    'responsible_name', v_responsible,
    'items', v_items_out,
    'total_amount', v_total,
    'status', 'pending'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_staff_event_order(p_event_id uuid, p_items jsonb, p_notes text DEFAULT NULL::text, p_responsible_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_event_id uuid;
  v_event_date date;
  v_event_time time;
  v_event_name text;
  v_enabled_ids text[];
  v_reservation_id uuid;
  v_responsible text;
  v_total numeric := 0;
  v_item jsonb;
  v_pid text;
  v_qty integer;
  v_line_notes text;
  v_half_notes text;
  v_is_half boolean;
  v_price_mode text;
  v_name text;
  v_price numeric;
  v_category text;
  v_base_name text;
  v_base_price numeric;
  v_items_out jsonb := '[]'::jsonb;
  v_any boolean := false;
  v_order_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'no_autenticado'; END IF;
  IF NOT public.can_manage_encargos() THEN RAISE EXCEPTION 'sin_permiso'; END IF;

  SELECT e.id, e.event_date, e.event_time, e.name, e.enabled_product_ids, e.reservation_id
  INTO v_event_id, v_event_date, v_event_time, v_event_name, v_enabled_ids, v_reservation_id
  FROM public.events e
  WHERE e.id = p_event_id
  LIMIT 1;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  v_responsible := NULLIF(trim(coalesce(p_responsible_name, '')), '');
  IF v_responsible IS NULL THEN v_responsible := NULLIF(trim(coalesce(v_event_name, '')), ''); END IF;
  IF v_responsible IS NULL THEN v_responsible := 'Personal'; END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'items_invalidos'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := trim(coalesce(v_item->>'product_id', ''));
    v_qty := NULLIF(trim(coalesce(v_item->>'quantity', '')), '')::int;
    v_line_notes := NULLIF(trim(coalesce(v_item->>'notes', '')), '');
    v_is_half := coalesce((v_item->>'is_half')::boolean, false)
      OR lower(coalesce(v_line_notes, '')) IN ('1/2', '½', 'medio', 'mitad', 'half');
    v_price_mode := CASE
      WHEN lower(coalesce(v_item->>'price_mode', 'standard')) = 'pavello' THEN 'pavello'
      ELSE 'standard'
    END;

    IF v_pid = '' THEN RAISE EXCEPTION 'product_id_requerido'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'quantity_invalida'; END IF;

    IF v_enabled_ids IS NOT NULL AND array_length(v_enabled_ids, 1) > 0 AND NOT private.event_variant_allowed(v_pid,v_enabled_ids) THEN
      RAISE EXCEPTION 'producto_no_permitido: %', v_pid;
    END IF;

    v_name := NULL;
    v_price := NULL;
    v_category := NULL;

    IF position(':' in v_pid)>0 THEN
      IF v_is_half THEN RAISE EXCEPTION 'variante_no_admite_media_racion'; END IF;
      SELECT n.name,n.price,n.category INTO v_name,v_price,v_category
      FROM private.resolve_native_event_product(v_pid,true) n;
    ELSE
    SELECT ep.name, ep.price, ep.category
    INTO v_name, v_price, v_category
    FROM public.event_products ep
    WHERE ep.product_id = v_pid
      AND ep.is_active = true
    LIMIT 1;

    IF v_name IS NULL OR v_price IS NULL THEN
      SELECT
        trim(coalesce(v.carta_nombre, '')),
        v.precio::numeric,
        nullif(
          trim(
            both ' · '
            from concat_ws(
              ' · ',
              nullif(trim(coalesce(v.category_parent_name, '')), ''),
              nullif(trim(coalesce(v.category_child_name, '')), '')
            )
          ),
          ''
        )
      INTO v_name, v_price, v_category
      FROM public.v_staff_encargo_menu_items v
      WHERE v.articulo_id::text = v_pid
      LIMIT 1;
    END IF;

    END IF;

    IF v_name IS NULL OR v_name = '' OR v_price IS NULL THEN
      RAISE EXCEPTION 'producto_no_disponible: %', v_pid;
    END IF;

    v_base_name := v_name;
    v_base_price := v_price;

    INSERT INTO public.event_products (product_id, name, price, category, is_active)
    VALUES (v_pid, v_base_name, v_base_price, v_category, true)
    ON CONFLICT (product_id) DO UPDATE SET
      name = EXCLUDED.name,
      price = EXCLUDED.price,
      category = COALESCE(EXCLUDED.category, public.event_products.category),
      is_active = true,
      updated_at = now();

    SELECT a.out_name, a.out_price, a.out_notes
    INTO v_name, v_price, v_half_notes
    FROM public.fn_event_order_apply_racion(v_pid, v_base_name, v_base_price, v_is_half) a;

    v_line_notes := coalesce(v_half_notes, v_line_notes);
    v_price := public.fn_event_order_apply_price_mode(v_pid, v_price, v_is_half, v_price_mode);

    v_any := true;
    v_total := v_total + (v_price * v_qty);
    v_items_out := v_items_out || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_pid,
        'name', v_name,
        'quantity', v_qty,
        'unit_price', v_price,
        'notes', v_line_notes,
        'is_half', v_is_half,
        'price_mode', v_price_mode
      )
    );
  END LOOP;

  IF v_any IS DISTINCT FROM true THEN RAISE EXCEPTION 'items_vacios'; END IF;

  INSERT INTO public.event_orders(event_id, responsible_name, items, total_amount, notes, status)
  VALUES (
    v_event_id,
    v_responsible,
    v_items_out,
    v_total,
    NULLIF(trim(coalesce(p_notes, '')), ''),
    'confirmed'
  )
  RETURNING id INTO v_order_id;

  UPDATE public.events
  SET filled_by = COALESCE(filled_by, 'staff'), updated_at = now()
  WHERE id = v_event_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_order_id,
    'event_id', v_event_id,
    'responsible_name', v_responsible,
    'items', v_items_out,
    'total_amount', v_total,
    'status', 'confirmed'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_event_order_apply_price_mode(p_product_id text, p_standard_price numeric, p_is_half boolean, p_price_mode text DEFAULT 'standard'::text)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pavello numeric;
BEGIN
  IF lower(coalesce(p_price_mode, 'standard')) <> 'pavello' THEN
    RETURN p_standard_price;
  END IF;

  IF position(':' in p_product_id)>0 THEN
    IF NOT public.can_manage_encargos() OR p_is_half IS TRUE THEN RAISE EXCEPTION 'variante_no_disponible'; END IF;
    SELECT v.price_pavello INTO v_pavello FROM public.bdp_native_recipe_variants v
      WHERE v.articulo_id::text||':'||v.native_proportion::text=p_product_id AND v.published;
    IF v_pavello IS NULL OR v_pavello<=0 THEN RAISE EXCEPTION 'tarifa_pabellon_no_disponible'; END IF;
    RETURN v_pavello;
  END IF;
  IF p_is_half IS TRUE THEN
    SELECT coalesce(
      nullif(r.sale_price_half_pavello, 0),
      nullif(r.price_pavello_half::numeric, 0)
    )
    INTO v_pavello
    FROM public.map_tpv_receta m
    JOIN public.recipes r ON r.id = m.recipe_id
    WHERE m.articulo_id::text = p_product_id
    LIMIT 1;
  ELSE
    SELECT nullif(r.sales_price_pavello, 0)
    INTO v_pavello
    FROM public.map_tpv_receta m
    JOIN public.recipes r ON r.id = m.recipe_id
    WHERE m.articulo_id::text = p_product_id
    LIMIT 1;
  END IF;

  RETURN coalesce(v_pavello, p_standard_price);
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_resolve_event_order_product(p_product_id text)
 RETURNS TABLE(name text, price numeric, category text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_name text;
  v_price numeric;
  v_category text;
BEGIN
  IF position(':' in p_product_id)>0 THEN
    RETURN QUERY SELECT n.name,n.price,n.category FROM private.resolve_native_event_product(p_product_id,false) n;
    RETURN;
  END IF;
  SELECT ep.name, ep.price, ep.category
  INTO v_name, v_price, v_category
  FROM public.event_products ep
  WHERE ep.product_id = p_product_id
    AND ep.is_active = true
  LIMIT 1;

  IF v_name IS NULL OR v_price IS NULL THEN
    SELECT
      trim(coalesce(v.carta_nombre, '')),
      v.precio::numeric,
      nullif(
        trim(
          both ' · '
          from concat_ws(
            ' · ',
            nullif(trim(coalesce(v.category_parent_name, '')), ''),
            nullif(trim(coalesce(v.category_child_name, '')), '')
          )
        ),
        ''
      )
    INTO v_name, v_price, v_category
    FROM public.v_public_menu_items v
    WHERE v.articulo_id::text = p_product_id
    LIMIT 1;
  END IF;

  IF v_name IS NULL OR v_name = '' OR v_price IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY SELECT v_name, v_price, v_category;
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_client_event_order_by_token(p_token uuid, p_items jsonb, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_event_id uuid;
  v_event_name text;
  v_event_date date;
  v_event_time time;
  v_event_active boolean;
  v_enabled_ids text[];
  v_client_edit boolean;
  v_submitted_at timestamptz;
  v_reservation_id uuid;
  v_guest_count integer;
  v_event_ts timestamptz;
  v_order_id uuid;
  v_responsible text;
  v_total numeric := 0;
  v_item jsonb;
  v_pid text;
  v_qty integer;
  v_name text;
  v_price numeric;
  v_category text;
  v_base_name text;
  v_base_price numeric;
  v_is_half boolean;
  v_line_notes text;
  v_half_notes text;
  v_items_out jsonb := '[]'::jsonb;
  v_any boolean := false;
  v_body text;
  v_date_line text;
  v_kind_line text;
  y int; mo int; d int; hh int; mi int;
  v_dow int;
  v_mon int;
  v_day_name text;
  v_mon_name text;
  v_webhook_url text;
  v_record_json jsonb;
BEGIN
  IF p_token IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'token_requerido'); END IF;

  SELECT e.id, e.name, e.event_date, e.event_time, e.is_active,
    e.enabled_product_ids, e.client_edit_enabled, e.client_order_submitted_at,
    e.reservation_id, e.guest_count
  INTO v_event_id, v_event_name, v_event_date, v_event_time, v_event_active,
    v_enabled_ids, v_client_edit, v_submitted_at,
    v_reservation_id, v_guest_count
  FROM public.events e WHERE e.client_edit_token = p_token LIMIT 1;

  IF v_event_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;
  IF v_submitted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'already_submitted'); END IF;
  IF v_client_edit IS DISTINCT FROM true THEN RETURN jsonb_build_object('ok', false, 'error', 'client_edit_disabled'); END IF;
  IF v_event_active IS DISTINCT FROM true THEN RETURN jsonb_build_object('ok', false, 'error', 'event_inactive'); END IF;

  y := EXTRACT(YEAR FROM v_event_date)::int;
  mo := EXTRACT(MONTH FROM v_event_date)::int;
  d := EXTRACT(DAY FROM v_event_date)::int;
  hh := EXTRACT(HOUR FROM v_event_time)::int;
  mi := EXTRACT(MINUTE FROM v_event_time)::int;
  v_event_ts := make_timestamptz(y, mo, d, hh, mi, 0, 'Europe/Madrid');
  IF v_event_ts < now() THEN RETURN jsonb_build_object('ok', false, 'error', 'event_past'); END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'items_invalidos'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := trim(coalesce(v_item->>'product_id', ''));
    v_qty := NULLIF(trim(coalesce(v_item->>'quantity', '')), '')::int;
    v_line_notes := NULLIF(trim(coalesce(v_item->>'notes', '')), '');
    v_is_half := coalesce((v_item->>'is_half')::boolean, false)
      OR lower(coalesce(v_line_notes, '')) IN ('1/2', '½', 'medio', 'mitad', 'half');

    IF v_pid = '' THEN RAISE EXCEPTION 'product_id_requerido'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'quantity_invalida'; END IF;
    IF v_enabled_ids IS NOT NULL AND NOT private.event_variant_allowed(v_pid,v_enabled_ids) THEN
      RAISE EXCEPTION 'producto_no_permitido: %', v_pid;
    END IF;

    IF position(':' in v_pid)>0 AND v_is_half THEN RAISE EXCEPTION 'variante_no_admite_media_racion'; END IF;
    SELECT rp.name, rp.price, rp.category INTO v_name, v_price, v_category
    FROM public.fn_resolve_event_order_product(v_pid) rp LIMIT 1;
    IF v_name IS NULL OR v_name = '' OR v_price IS NULL THEN
      RAISE EXCEPTION 'producto_no_disponible: %', v_pid;
    END IF;

    v_base_name := v_name;
    v_base_price := v_price;

    INSERT INTO public.event_products (product_id, name, price, category, is_active)
    VALUES (v_pid, v_base_name, v_base_price, v_category, true)
    ON CONFLICT (product_id) DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price,
      category = COALESCE(EXCLUDED.category, public.event_products.category),
      is_active = true, updated_at = now();

    SELECT a.out_name, a.out_price, a.out_notes
    INTO v_name, v_price, v_half_notes
    FROM public.fn_event_order_apply_racion(v_pid, v_base_name, v_base_price, v_is_half) a;

    v_line_notes := coalesce(v_half_notes, v_line_notes);

    v_any := true;
    v_total := v_total + (v_price * v_qty);
    v_items_out := v_items_out || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_pid,
        'name', v_name,
        'quantity', v_qty,
        'unit_price', v_price,
        'notes', v_line_notes,
        'is_half', v_is_half
      )
    );
  END LOOP;

  IF v_any IS DISTINCT FROM true THEN RAISE EXCEPTION 'items_vacios'; END IF;
  v_responsible := coalesce(nullif(trim(v_event_name), ''), 'Cliente');

  SELECT o.id INTO v_order_id FROM public.event_orders o
  WHERE o.event_id = v_event_id AND o.status IN ('pending', 'confirmed')
  ORDER BY CASE WHEN o.status = 'confirmed' THEN 0 ELSE 1 END, o.created_at ASC LIMIT 1;

  IF v_order_id IS NULL THEN
    INSERT INTO public.event_orders (event_id, responsible_name, items, total_amount, notes, status)
    VALUES (v_event_id, v_responsible, v_items_out, v_total, NULLIF(trim(coalesce(p_notes, '')), ''), 'pending')
    RETURNING id INTO v_order_id;
  ELSE
    UPDATE public.event_orders SET items = v_items_out, total_amount = v_total,
      notes = COALESCE(NULLIF(trim(coalesce(p_notes, '')), ''), notes),
      responsible_name = v_responsible, status = 'pending'
    WHERE id = v_order_id;
  END IF;

  UPDATE public.events SET
    client_edit_enabled = false,
    client_order_submitted_at = now(),
    filled_by = COALESCE(filled_by, 'client'),
    updated_at = now()
  WHERE id = v_event_id;

  v_dow := EXTRACT(DOW FROM v_event_date)::int;
  v_mon := EXTRACT(MONTH FROM v_event_date)::int;
  v_day_name := CASE v_dow
    WHEN 0 THEN 'Domingo' WHEN 1 THEN 'Lunes' WHEN 2 THEN 'Martes' WHEN 3 THEN 'Miércoles'
    WHEN 4 THEN 'Jueves' WHEN 5 THEN 'Viernes' ELSE 'Sábado'
  END;
  v_mon_name := CASE v_mon
    WHEN 1 THEN 'enero' WHEN 2 THEN 'febrero' WHEN 3 THEN 'marzo' WHEN 4 THEN 'abril'
    WHEN 5 THEN 'mayo' WHEN 6 THEN 'junio' WHEN 7 THEN 'julio' WHEN 8 THEN 'agosto'
    WHEN 9 THEN 'septiembre' WHEN 10 THEN 'octubre' WHEN 11 THEN 'noviembre' ELSE 'diciembre'
  END;
  v_date_line := v_day_name || ' ' || d::text || ' ' || v_mon_name
    || ' · ' || lpad(hh::text, 2, '0') || ':' || lpad(mi::text, 2, '0');
  v_kind_line := CASE
    WHEN v_reservation_id IS NOT NULL THEN 'Reserva con pedido'
    ELSE 'Pedido'
  END;
  v_body := trim(coalesce(v_event_name, 'Cliente'))
    || E'\n' || v_date_line
    || E'\n' || v_kind_line;

  -- In-app: mismos destinatarios que reservas (campana NotificationsBell)
  INSERT INTO public.user_notifications (
    user_id, type, title, body, action_url, entity_type, entity_id
  )
  SELECT
    p.id,
    'client_order_submitted',
    'Nuevo pedido recibido',
    v_body,
    '/staff/reservas?eventId=' || v_event_id::text,
    'event',
    v_event_id
  FROM public.profiles p
  WHERE lower(split_part(trim(p.first_name), ' ', 1)) IN (
    'alba',
    'fernando',
    'hector',
    'willy'
  );

  -- Push: mismo webhook / destinatarios que reservas
  SELECT value INTO v_webhook_url FROM public.app_settings
  WHERE key = 'push_webhook_url';

  IF v_webhook_url IS NOT NULL THEN
    v_record_json := jsonb_build_object(
      'type', 'INSERT',
      'table', 'events',
      'kind', 'client_order_submitted',
      'record', jsonb_build_object(
        'id', v_event_id,
        'customer_name', coalesce(v_event_name, 'Cliente'),
        'event_date', v_event_date::text,
        'event_time', to_char(v_event_time, 'HH24:MI'),
        'guest_count', v_guest_count,
        'kind_line', v_kind_line,
        'reservation_id', v_reservation_id
      )
    );

    PERFORM net.http_post(
      v_webhook_url,
      v_record_json,
      NULL,
      jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Pgnet', 'true'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'id', v_order_id, 'event_id', v_event_id,
    'responsible_name', v_responsible, 'items', v_items_out,
    'total_amount', v_total, 'status', 'pending',
    'client_edit_closed', true, 'client_order_submitted', true
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_staff_event_order(p_order_id uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_event_id uuid;
  v_enabled_ids text[];
  v_total numeric := 0;
  v_item jsonb;
  v_pid text;
  v_qty integer;
  v_line_notes text;
  v_half_notes text;
  v_is_half boolean;
  v_price_mode text;
  v_name text;
  v_price numeric;
  v_category text;
  v_base_name text;
  v_base_price numeric;
  v_items_out jsonb := '[]'::jsonb;
  v_any boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'no_autenticado'; END IF;
  IF NOT public.can_manage_encargos() THEN RAISE EXCEPTION 'sin_permiso'; END IF;

  SELECT o.id, o.event_id
  INTO v_order_id, v_event_id
  FROM public.event_orders o
  WHERE o.id = p_order_id
  LIMIT 1;

  IF v_order_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  SELECT e.enabled_product_ids
  INTO v_enabled_ids
  FROM public.events e
  WHERE e.id = v_event_id
  LIMIT 1;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'items_invalidos'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_pid := trim(coalesce(v_item->>'product_id', ''));
    v_qty := NULLIF(trim(coalesce(v_item->>'quantity', '')), '')::int;
    v_line_notes := NULLIF(trim(coalesce(v_item->>'notes', '')), '');
    v_is_half := coalesce((v_item->>'is_half')::boolean, false)
      OR lower(coalesce(v_line_notes, '')) IN ('1/2', '½', 'medio', 'mitad', 'half');
    v_price_mode := CASE
      WHEN lower(coalesce(v_item->>'price_mode', 'standard')) = 'pavello' THEN 'pavello'
      ELSE 'standard'
    END;

    IF v_pid = '' THEN RAISE EXCEPTION 'product_id_requerido'; END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'quantity_invalida'; END IF;

    IF v_enabled_ids IS NOT NULL AND array_length(v_enabled_ids, 1) > 0 AND NOT private.event_variant_allowed(v_pid,v_enabled_ids) THEN
      RAISE EXCEPTION 'producto_no_permitido: %', v_pid;
    END IF;

    v_name := NULL;
    v_price := NULL;
    v_category := NULL;

    IF position(':' in v_pid)>0 THEN
      IF v_is_half THEN RAISE EXCEPTION 'variante_no_admite_media_racion'; END IF;
      SELECT n.name,n.price,n.category INTO v_name,v_price,v_category
      FROM private.resolve_native_event_product(v_pid,true) n;
    ELSE
    SELECT ep.name, ep.price, ep.category
    INTO v_name, v_price, v_category
    FROM public.event_products ep
    WHERE ep.product_id = v_pid
      AND ep.is_active = true
    LIMIT 1;

    IF v_name IS NULL OR v_price IS NULL THEN
      SELECT
        trim(coalesce(v.carta_nombre, '')),
        v.precio::numeric,
        nullif(
          trim(
            both ' · '
            from concat_ws(
              ' · ',
              nullif(trim(coalesce(v.category_parent_name, '')), ''),
              nullif(trim(coalesce(v.category_child_name, '')), '')
            )
          ),
          ''
        )
      INTO v_name, v_price, v_category
      FROM public.v_staff_encargo_menu_items v
      WHERE v.articulo_id::text = v_pid
      LIMIT 1;
    END IF;

    END IF;

    IF v_name IS NULL OR v_name = '' OR v_price IS NULL THEN
      RAISE EXCEPTION 'producto_no_disponible: %', v_pid;
    END IF;

    v_base_name := v_name;
    v_base_price := v_price;

    INSERT INTO public.event_products (product_id, name, price, category, is_active)
    VALUES (v_pid, v_base_name, v_base_price, v_category, true)
    ON CONFLICT (product_id) DO UPDATE SET
      name = EXCLUDED.name,
      price = EXCLUDED.price,
      category = COALESCE(EXCLUDED.category, public.event_products.category),
      is_active = true,
      updated_at = now();

    SELECT a.out_name, a.out_price, a.out_notes
    INTO v_name, v_price, v_half_notes
    FROM public.fn_event_order_apply_racion(v_pid, v_base_name, v_base_price, v_is_half) a;

    v_line_notes := coalesce(v_half_notes, v_line_notes);
    v_price := public.fn_event_order_apply_price_mode(v_pid, v_price, v_is_half, v_price_mode);

    v_any := true;
    v_total := v_total + (v_price * v_qty);
    v_items_out := v_items_out || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_pid,
        'name', v_name,
        'quantity', v_qty,
        'unit_price', v_price,
        'notes', v_line_notes,
        'is_half', v_is_half,
        'price_mode', v_price_mode
      )
    );
  END LOOP;

  IF v_any IS DISTINCT FROM true THEN RAISE EXCEPTION 'items_vacios'; END IF;

  UPDATE public.event_orders
  SET items = v_items_out,
      total_amount = v_total
  WHERE id = v_order_id;

  UPDATE public.events
  SET filled_by = COALESCE(filled_by, 'staff'), updated_at = now()
  WHERE id = v_event_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_order_id,
    'event_id', v_event_id,
    'items', v_items_out,
    'total_amount', v_total
  );
END;
$function$;
