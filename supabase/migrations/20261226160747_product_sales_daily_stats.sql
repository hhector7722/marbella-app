-- Read-only product statistics. Same detail coverage and business-day scope as Ventas.
CREATE OR REPLACE FUNCTION public.get_product_sales_series(p_start_date date, p_end_date date, p_product_id integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.current_employee_role()::text, '') NOT IN ('manager','admin') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_product_id IS NULL
     OR p_end_date < p_start_date OR p_end_date - p_start_date > 365 THEN
    RAISE EXCEPTION 'invalid product or period' USING ERRCODE = '22023';
  END IF;
  WITH days AS MATERIALIZED (
    SELECT DISTINCT t.fecha FROM public.tickets_marbella t
    WHERE t.fecha BETWEEN p_start_date AND p_end_date
      AND t.fecha >= DATE '2026-02-14'
  ), sold AS MATERIALIZED (
    SELECT t.fecha, t.numero_documento, l.unidades, l.importe_total,
      extract(hour from timezone('Europe/Madrid', public.fn_parse_ticket_hora_cierre_ts(t.fecha,t.hora_cierre,t.fecha_real)))::int AS hour
    FROM public.ticket_lines_marbella l
    JOIN public.tickets_marbella t ON t.numero_documento = l.numero_documento
    WHERE l.articulo_id = p_product_id AND t.fecha BETWEEN p_start_date AND p_end_date
      AND t.fecha >= DATE '2026-02-14'
  ), daily AS (
    SELECT fecha, sum(unidades) AS units, sum(importe_total) AS sales FROM sold GROUP BY fecha
  ), hourly AS (
    SELECT hour, sum(unidades) AS units, sum(importe_total) AS sales FROM sold
    WHERE hour BETWEEN 0 AND 23 GROUP BY hour
  )
  SELECT jsonb_build_object(
    'units', coalesce(sum(sold.unidades),0), 'sales', coalesce(sum(sold.importe_total),0),
    'tickets', count(DISTINCT sold.numero_documento),
    'days', coalesce((SELECT jsonb_agg(jsonb_build_object('date',days.fecha,'units',coalesce(daily.units,0),'sales',coalesce(daily.sales,0)) ORDER BY days.fecha) FROM days LEFT JOIN daily USING(fecha)), '[]'::jsonb),
    'hours', coalesce((SELECT jsonb_agg(jsonb_build_object('hour',hour,'units',units,'sales',sales) ORDER BY hour) FROM hourly), '[]'::jsonb),
    'historicalDays', (SELECT count(DISTINCT closing_date) FROM public.cash_closings WHERE closing_date BETWEEN p_start_date AND p_end_date AND tpv_terminal='HIST_BDP_PDF')
  ) INTO result FROM sold;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_product_sales_series(date,date,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_product_sales_series(date,date,integer) TO authenticated;
