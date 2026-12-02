CREATE OR REPLACE FUNCTION public.certify_unit_stock_count(p_count_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_role text;
 v_created_at timestamptz;
 v_author uuid;
 v_status text;
 v_required_ids uuid[];
 v_required integer;
 v_counted integer;
BEGIN
 IF (select auth.uid()) IS NULL THEN
   RAISE EXCEPTION 'No autorizado';
 END IF;
 SELECT role INTO v_role FROM public.profiles WHERE id=(select auth.uid());
 IF v_role NOT IN ('manager','admin') THEN
   RAISE EXCEPTION 'Solo gerencia puede certificar el stock';
 END IF;

 SELECT created_at,created_by,status INTO v_created_at,v_author,v_status
 FROM public.inventory_counts WHERE id=p_count_id FOR UPDATE;
 IF v_status IS DISTINCT FROM 'pending' THEN
   RAISE EXCEPTION 'El recuento ya no está pendiente o no existe';
 END IF;
 IF v_created_at < timestamptz '2026-10-09 00:00:00+02' THEN
   RAISE EXCEPTION 'Este recuento corresponde al inventario anterior y no puede ser el nuevo punto de partida';
 END IF;

 -- Use the capture time, so products added later cannot invalidate a saved count.
 SELECT coalesce(array_agg(id), ARRAY[]::uuid[]) INTO v_required_ids
 FROM public.ingredients
 WHERE inventory_visible=true AND archived_at IS NULL AND base_unit='ud'
   AND (created_at IS NULL OR created_at <= (v_created_at AT TIME ZONE 'UTC'));
 v_required := cardinality(v_required_ids);
 IF v_required=0 THEN
   RAISE EXCEPTION 'No hay productos unitarios activos en inventario';
 END IF;

 -- Exige un valor EXPLÍCITO incluso para stock físico cero. No rellenamos huecos.
 SELECT count(*) INTO v_counted
 FROM public.inventory_count_lines l
 WHERE l.count_id=p_count_id AND l.ingredient_id=ANY(v_required_ids)
   AND l.unit IN ('ud','u','un')
   AND l.physical_stock >= 0
   AND l.physical_stock = trunc(l.physical_stock)
   AND l.physical_stock = l.quantity_barra+l.quantity_camara;

 IF v_counted <> v_required THEN
   RAISE EXCEPTION 'Recuento incompleto: % de % artículos unitarios contados. Indica también 0 para los que no tengas.',v_counted,v_required;
 END IF;

 IF EXISTS(
  SELECT 1 FROM public.inventory_count_lines l
  WHERE l.count_id=p_count_id AND l.ingredient_id=ANY(v_required_ids)
  GROUP BY l.ingredient_id HAVING count(*)<>1
 ) THEN
   RAISE EXCEPTION 'El recuento incluye productos duplicados';
 END IF;

 INSERT INTO stock_v2.unit_stock_counts(count_id,counted_at,certified_by,product_count)
 VALUES(p_count_id,v_created_at,(select auth.uid()),v_required);

 INSERT INTO stock_v2.unit_stock_count_lines(count_id,ingredient_id,physical_units)
 SELECT l.count_id,l.ingredient_id,l.physical_stock::integer
 FROM public.inventory_count_lines l
 WHERE l.count_id=p_count_id AND l.ingredient_id=ANY(v_required_ids);

 UPDATE public.inventory_counts
 SET status='certified',certified_by=(select auth.uid()),certified_at=now()
 WHERE id=p_count_id;

 RETURN jsonb_build_object('count_id',p_count_id,'certified_unit_products',v_required,
   'stock_source','stock_v2','legacy_stock_modified',false);
END;$function$;
