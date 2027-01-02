CREATE FUNCTION private.resolve_bdp_ticket_recipe(p_articulo_id integer,p_nombre text)
RETURNS TABLE(recipe_id uuid,factor_porcion numeric, native_proportion smallint, variant_name text)
LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT v.recipe_id,1::numeric,v.native_proportion,v.title_es
  FROM public.bdp_native_recipe_variants v
  WHERE v.articulo_id=p_articulo_id
    AND upper(regexp_replace(btrim(coalesce(p_nombre,'')), '[[:space:]]+', ' ', 'g'))
      IN (upper(v.native_label), upper(v.title_ca))
  UNION ALL
  SELECT m.recipe_id,m.factor_porcion,NULL::smallint,NULL::text
  FROM public.map_tpv_receta m
  WHERE m.articulo_id=p_articulo_id
    AND NOT EXISTS (SELECT 1 FROM public.bdp_native_recipe_variants v WHERE v.articulo_id=p_articulo_id)
$$;
REVOKE ALL ON FUNCTION private.resolve_bdp_ticket_recipe(integer,text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.resolve_bdp_ticket_recipe(integer,text) TO service_role;

CREATE OR REPLACE FUNCTION public.process_ticket_stock_deduction(p_numero_documento text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_recipe_id uuid;
  v_ingredient_id uuid;
  v_multiplier numeric;
  v_errors jsonb;
  v_movement_count integer := 0;
  v_has_issue boolean := false;
  v_ticket_line_count integer := 0;
  v_mapped_line_count integer := 0;
  v_unmapped_line_count integer := 0;
  v_unmapped_article_ids jsonb := '[]'::jsonb;
BEGIN
  IF btrim(coalesce(p_numero_documento, '')) = '' THEN
    RAISE EXCEPTION 'El número de ticket es obligatorio';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ticket-stock:' || p_numero_documento, 0));

  EXECUTE 'DROP TABLE IF EXISTS pg_temp.ticket_stock_b9';

  IF EXISTS (
    SELECT 1
    FROM private.ticket_stock_deduction_runs
    WHERE numero_documento = p_numero_documento
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.stock_movements
    WHERE reference_doc = 'TICKET-' || p_numero_documento
      AND movement_type = 'SALE'
  ) THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.ticket_lines_marbella
    WHERE numero_documento = p_numero_documento
  ) THEN
    RAISE EXCEPTION 'ticket % sin líneas persistidas; no se puede cerrar el stock', p_numero_documento;
  END IF;

  SELECT mtr.recipe_id
  INTO v_recipe_id
  FROM public.ticket_lines_marbella tl
  JOIN LATERAL private.resolve_bdp_ticket_recipe(tl.articulo_id,tl.nombre) mtr ON true
  WHERE tl.numero_documento = p_numero_documento
    AND (
      mtr.factor_porcion IS NULL
      OR mtr.factor_porcion <= 0
      OR mtr.factor_porcion = 'NaN'::numeric
      OR mtr.factor_porcion = 'Infinity'::numeric
      OR mtr.factor_porcion = '-Infinity'::numeric
    )
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'factor_porcion inválido para recipe_id %', v_recipe_id;
  END IF;

  SELECT nets.recipe_id, nets.multiplier
  INTO v_recipe_id, v_multiplier
  FROM (
    SELECT
      mtr.recipe_id,
      sum(tl.unidades * mtr.factor_porcion) AS multiplier
    FROM public.ticket_lines_marbella tl
    JOIN LATERAL private.resolve_bdp_ticket_recipe(tl.articulo_id,tl.nombre) mtr ON true
    WHERE tl.numero_documento = p_numero_documento
    GROUP BY mtr.recipe_id
  ) nets
  WHERE nets.multiplier < 0
     OR nets.multiplier = 'NaN'::numeric
     OR nets.multiplier = 'Infinity'::numeric
     OR nets.multiplier = '-Infinity'::numeric
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'multiplicador neto inválido para recipe_id %: %', v_recipe_id, v_multiplier;
  END IF;

  EXECUTE $sql$
    CREATE TEMP TABLE pg_temp.ticket_stock_b9 (
      recipe_id uuid,
      is_half boolean,
      ok boolean,
      ingredient_count integer,
      ingredient_id uuid,
      quantity_base numeric,
      unit_base text,
      errors jsonb
    ) ON COMMIT DROP
  $sql$;

  EXECUTE $sql$
    INSERT INTO pg_temp.ticket_stock_b9 (
      recipe_id, is_half, ok, ingredient_count, ingredient_id, quantity_base, unit_base, errors
    )
    SELECT
      nets.recipe_id,
      nets.is_half,
      rows.ok,
      rows.ingredient_count,
      rows.ingredient_id,
      rows.quantity_base,
      rows.unit_base,
      rows.errors
    FROM (
      SELECT
        mtr.recipe_id,
        (tl.articulo_id = 83 AND COALESCE(tl.nombre, '') ~* '^[[:space:]]*1/2[.]') AS is_half,
        sum(tl.unidades * mtr.factor_porcion) AS multiplier
      FROM public.ticket_lines_marbella tl
      JOIN LATERAL private.resolve_bdp_ticket_recipe(tl.articulo_id,tl.nombre) mtr ON true
      WHERE tl.numero_documento = $1
      GROUP BY mtr.recipe_id, (tl.articulo_id = 83 AND COALESCE(tl.nombre, '') ~* '^[[:space:]]*1/2[.]')
      HAVING sum(tl.unidades * mtr.factor_porcion) > 0
    ) nets
    CROSS JOIN LATERAL public.recipe_stock_requirements_v2_portion_rows(
      nets.recipe_id,
      nets.multiplier,
      nets.is_half
    ) AS rows
  $sql$
  USING p_numero_documento;

  EXECUTE $sql$
    SELECT EXISTS (
      SELECT 1
      FROM pg_temp.ticket_stock_b9
      WHERE ok IS DISTINCT FROM true
    )
  $sql$
  INTO v_has_issue;

  IF v_has_issue THEN
    EXECUTE $sql$
      SELECT recipe_id, errors
      FROM pg_temp.ticket_stock_b9
      WHERE ok IS DISTINCT FROM true
      LIMIT 1
    $sql$
    INTO v_recipe_id, v_errors;
    RAISE EXCEPTION 'expansión de stock inválida para recipe_id %: %', v_recipe_id, v_errors;
  END IF;

  EXECUTE $sql$
    SELECT EXISTS (
      SELECT 1
      FROM pg_temp.ticket_stock_b9
      WHERE ingredient_id IS NOT NULL
        AND (quantity_base IS NULL OR unit_base IS NULL OR btrim(unit_base) = '')
    )
  $sql$
  INTO v_has_issue;

  IF v_has_issue THEN
    EXECUTE $sql$
      SELECT recipe_id
      FROM pg_temp.ticket_stock_b9
      WHERE ingredient_id IS NOT NULL
        AND (quantity_base IS NULL OR unit_base IS NULL OR btrim(unit_base) = '')
      LIMIT 1
    $sql$
    INTO v_recipe_id;
    RAISE EXCEPTION 'expansión de stock sin cantidad segura para recipe_id %', v_recipe_id;
  END IF;

  EXECUTE $sql$
    SELECT EXISTS (
      SELECT 1
      FROM pg_temp.ticket_stock_b9
      WHERE ingredient_id IS NOT NULL
      GROUP BY ingredient_id
      HAVING count(DISTINCT unit_base) > 1
    )
  $sql$
  INTO v_has_issue;

  IF v_has_issue THEN
    EXECUTE $sql$
      SELECT ingredient_id
      FROM pg_temp.ticket_stock_b9
      WHERE ingredient_id IS NOT NULL
      GROUP BY ingredient_id
      HAVING count(DISTINCT unit_base) > 1
      LIMIT 1
    $sql$
    INTO v_ingredient_id;
    RAISE EXCEPTION 'ingrediente % sin una sola unidad base en el ticket', v_ingredient_id;
  END IF;

  EXECUTE $sql$
    INSERT INTO public.stock_movements (
      movement_type, ingredient_id, quantity, unit, movement_date,
      reference_doc, original_description, processed_by,
      reference_type, reference_external_id, idempotency_key, origin, provenance
    )
    SELECT
      'SALE',
      agg.ingredient_id,
      agg.quantity_base,
      agg.unit_base,
      now(),
      'TICKET-' || $1,
      'Deducción automática TPV - Ticket ' || $1,
      'process_ticket_stock_deduction',
      'sale_ticket'::public.stock_reference_type,
      $1,
      'sale:' || $1 || ':' || agg.ingredient_id::text,
      'sale_webhook'::public.stock_movement_origin,
      jsonb_build_object(
        'source', 'bdp_webhook',
        'command', 'process_ticket_stock_deduction',
        'schema_version', 'b9-recursive-v1',
        'expansion', 'recipe_stock_requirements_v2_rows'
      )
    FROM (
      SELECT
        ingredient_id,
        unit_base,
        sum(quantity_base) AS quantity_base
      FROM pg_temp.ticket_stock_b9
      WHERE ingredient_id IS NOT NULL
      GROUP BY ingredient_id, unit_base
    ) agg
    WHERE agg.quantity_base IS NOT NULL
      AND agg.quantity_base > 0
    ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
  $sql$
  USING p_numero_documento;

  GET DIAGNOSTICS v_movement_count = ROW_COUNT;

  SELECT
    count(*)::integer,
    count(mtr.recipe_id)::integer,
    (count(*) - count(mtr.recipe_id))::integer,
    COALESCE((
      SELECT jsonb_agg(missing.articulo_id ORDER BY missing.articulo_id)
      FROM (
        SELECT DISTINCT tl_missing.articulo_id
        FROM public.ticket_lines_marbella tl_missing
        WHERE tl_missing.numero_documento = p_numero_documento
          AND NOT EXISTS (
            SELECT 1
            FROM private.resolve_bdp_ticket_recipe(tl_missing.articulo_id,tl_missing.nombre) mapped
          )
      ) missing
    ), '[]'::jsonb)
  INTO
    v_ticket_line_count,
    v_mapped_line_count,
    v_unmapped_line_count,
    v_unmapped_article_ids
  FROM public.ticket_lines_marbella tl
  LEFT JOIN LATERAL private.resolve_bdp_ticket_recipe(tl.articulo_id,tl.nombre) mtr ON true
  WHERE tl.numero_documento = p_numero_documento;

  INSERT INTO private.ticket_stock_deduction_runs (
    numero_documento, movement_count, provenance
  ) VALUES (
    p_numero_documento,
    v_movement_count,
    jsonb_build_object(
      'source', 'bdp_webhook',
      'command', 'process_ticket_stock_deduction',
      'schema_version', 'b9-recursive-v1',
      'ticket_line_count', v_ticket_line_count,
      'mapped_line_count', v_mapped_line_count,
      'unmapped_line_count', v_unmapped_line_count,
      'unmapped_article_ids', v_unmapped_article_ids
    )
  );

  EXECUTE 'DROP TABLE IF EXISTS pg_temp.ticket_stock_b9';
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_product_margin_ranking(p_limit integer DEFAULT 20, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date)
 RETURNS TABLE(product_name text, recipe_id uuid, total_units_sold numeric, avg_sale_price numeric, recipe_cost numeric, margin_per_unit numeric, total_margin_contribution numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_limit int := COALESCE(NULLIF(p_limit, 0), 20);
BEGIN
  IF NOT public.is_manager_or_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_date_from IS NOT NULL AND p_date_to IS NOT NULL AND p_date_from > p_date_to THEN
    RAISE EXCEPTION 'get_product_margin_ranking: p_date_from no puede ser posterior a p_date_to';
  END IF;

  v_limit := LEAST(GREATEST(v_limit, 1), 500);

  RETURN QUERY
  WITH top_products AS (
    SELECT
      tl.articulo_id, m.recipe_id, m.factor_porcion, m.native_proportion, m.variant_name,
      SUM(tl.unidades)::numeric AS units_sold,
      CASE
        WHEN SUM(tl.unidades) > 0 THEN round(SUM(tl.importe_total) / SUM(tl.unidades), 2)
        ELSE 0::numeric
      END AS sale_price_avg
    FROM public.ticket_lines_marbella tl
    INNER JOIN LATERAL private.resolve_bdp_ticket_recipe(tl.articulo_id,tl.nombre) m ON true
    WHERE (p_date_from IS NULL OR COALESCE((timezone('Europe/Madrid', tl.fecha_real))::date, tl.fecha_negocio) >= p_date_from)
      AND (p_date_to IS NULL OR COALESCE((timezone('Europe/Madrid', tl.fecha_real))::date, tl.fecha_negocio) <= p_date_to)
    GROUP BY tl.articulo_id,m.recipe_id,m.factor_porcion,m.native_proportion,m.variant_name
    ORDER BY SUM(tl.unidades) DESC
    LIMIT v_limit
  ),
  distinct_recipes AS (
    SELECT DISTINCT tp.recipe_id FROM top_products tp
  ),
  recipe_cost_payloads AS MATERIALIZED (
    SELECT
      dr.recipe_id,
      public.get_recipe_cost_v2(dr.recipe_id) AS payload
    FROM distinct_recipes dr
  ),
  recipe_cost_basis AS (
    SELECT
      rcp.recipe_id,
      rcp.payload,
      EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(rcp.payload->'components', '[]'::jsonb)) AS component
        WHERE component->>'kind' = 'ingredient'
      ) AS has_cost_basis
    FROM recipe_cost_payloads rcp
  ),
  sales AS (
    SELECT
      tp.articulo_id,
      tp.recipe_id,
      COALESCE(tp.variant_name,
        NULLIF(btrim(a.nombre), ''),
        NULLIF(btrim(r.name), ''),
        'Artículo ' || tp.articulo_id::text
      ) AS pname,
      tp.units_sold,
      tp.sale_price_avg,
      CASE
        WHEN COALESCE((rcb.payload->>'ok')::boolean, false)
          AND rcb.payload->>'total_cost_eur' IS NOT NULL
          AND rcb.has_cost_basis
          AND tp.factor_porcion IS NOT NULL
          AND tp.factor_porcion > 0
          AND tp.factor_porcion <> 'NaN'::numeric
          AND tp.factor_porcion <> 'Infinity'::numeric
          AND tp.factor_porcion <> '-Infinity'::numeric
          AND (rcb.payload->>'total_cost_eur')::numeric <> 'NaN'::numeric
          AND (rcb.payload->>'total_cost_eur')::numeric <> 'Infinity'::numeric
          AND (rcb.payload->>'total_cost_eur')::numeric <> '-Infinity'::numeric
        THEN round((rcb.payload->>'total_cost_eur')::numeric * tp.factor_porcion, 2)
        ELSE NULL
      END AS unit_recipe_cost
    FROM top_products tp
    LEFT JOIN recipe_cost_basis rcb ON rcb.recipe_id = tp.recipe_id
    LEFT JOIN public.bdp_articulos a ON a.id = tp.articulo_id
    LEFT JOIN public.recipes r ON r.id = tp.recipe_id
  )
  SELECT
    s.pname AS product_name,
    s.recipe_id,
    round(s.units_sold, 3) AS total_units_sold,
    s.sale_price_avg AS avg_sale_price,
    s.unit_recipe_cost AS recipe_cost,
    CASE
      WHEN s.unit_recipe_cost IS NULL THEN NULL
      ELSE round(s.sale_price_avg - s.unit_recipe_cost, 2)
    END AS margin_per_unit,
    CASE
      WHEN s.unit_recipe_cost IS NULL THEN NULL
      ELSE round((s.sale_price_avg - s.unit_recipe_cost) * s.units_sold, 2)
    END AS total_margin_contribution
  FROM sales s
  ORDER BY total_margin_contribution DESC NULLS LAST;
END;
$function$
;
