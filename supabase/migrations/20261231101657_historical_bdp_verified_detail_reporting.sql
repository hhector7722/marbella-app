
-- The verified BDP detail backfill covers both terminals from 2024-11-01
-- through 2026-12-30 inclusive. Retain the original PDF closings as audit
-- evidence, but do not use them in place of (or in addition to) detail for
-- the certified period. Preserve existing function security and signatures.
DO $historical_detail$
DECLARE
 v_def text;
 v_t_pred text := $p$NOT EXISTS (SELECT 1 FROM public.cash_closings historical_pdf
   WHERE historical_pdf.tpv_terminal='HIST_BDP_PDF'
     AND historical_pdf.closing_date=t.fecha
     AND historical_pdf.closing_date NOT BETWEEN DATE '2024-11-01' AND DATE '2026-12-30')$p$;
 v_l_pred text := $p$NOT EXISTS (SELECT 1 FROM public.cash_closings historical_pdf
   WHERE historical_pdf.tpv_terminal='HIST_BDP_PDF'
     AND historical_pdf.closing_date=tl.fecha_negocio
     AND historical_pdf.closing_date NOT BETWEEN DATE '2024-11-01' AND DATE '2026-12-30')$p$;
 v_old_t text := $p$t.fecha NOT BETWEEN DATE '2026-01-01' AND DATE '2026-02-13'$p$;
 v_old_l text := $p$tl.fecha_negocio NOT BETWEEN DATE '2026-01-01' AND DATE '2026-02-13'$p$;
 v_daily text := $p$WHERE c.closing_date=target_date AND c.tpv_terminal='HIST_BDP_PDF'$p$;
 v_pdf text := $p$WHERE c.tpv_terminal='HIST_BDP_PDF'$p$;
 v_outside text := $p$ AND c.closing_date NOT BETWEEN DATE '2024-11-01' AND DATE '2026-12-30'$p$;
 v_product_cutoff text := $p$t.fecha >= DATE '2026-02-14'$p$;
 v_product_pdf text := $p$AND tpv_terminal='HIST_BDP_PDF')$p$;
 v_fn regprocedure;
BEGIN
 v_def := pg_get_functiondef('public.get_daily_sales_stats(date)'::regprocedure);
 IF strpos(v_def,v_daily)=0 THEN RAISE EXCEPTION 'Missing daily PDF anchor'; END IF;
 EXECUTE replace(v_def,v_daily,v_daily||v_outside);
 FOREACH v_fn IN ARRAY ARRAY[
   'public.get_ventas_crossfilter(date,date,integer,integer,text,integer,integer)'::regprocedure,
   'public.get_full_period_ticket_sales_detail(date,date)'::regprocedure
 ] LOOP
   v_def := pg_get_functiondef(v_fn);
   IF strpos(v_def,v_pdf)=0 THEN RAISE EXCEPTION 'Missing historical PDF anchor in %',v_fn; END IF;
   EXECUTE replace(v_def,v_pdf,v_pdf||v_outside);
 END LOOP;
 v_def := pg_get_functiondef('public.get_ventas_crossfilter_detail_raw(date,date,integer,integer,text,integer,integer)'::regprocedure);
 IF strpos(v_def,v_old_t)=0 THEN RAISE EXCEPTION 'Missing crossfilter detail anchor'; END IF;
 EXECUTE replace(v_def,v_old_t,v_t_pred);
 v_def := pg_get_functiondef('public.get_full_period_ticket_sales_detail_raw(date,date)'::regprocedure);
 IF strpos(v_def,v_old_t)=0 OR strpos(v_def,v_old_l)=0 THEN RAISE EXCEPTION 'Missing full-period detail anchors'; END IF;
 EXECUTE replace(replace(v_def,v_old_t,v_t_pred),v_old_l,v_l_pred);
 v_def := pg_get_functiondef('public.get_product_sales_series(date,date,integer)'::regprocedure);
 IF (length(v_def)-length(replace(v_def,v_product_cutoff,'')))/length(v_product_cutoff)<>2
   OR strpos(v_def,v_product_pdf)=0 THEN RAISE EXCEPTION 'Missing product-series detail anchors'; END IF;
 v_def := replace(v_def,v_product_cutoff,v_t_pred);
 v_def := replace(v_def,v_product_pdf,$p$AND tpv_terminal='HIST_BDP_PDF' AND closing_date NOT BETWEEN DATE '2024-11-01' AND DATE '2026-12-30')$p$);
 EXECUTE v_def;
END;
$historical_detail$;
