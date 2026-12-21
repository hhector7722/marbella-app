-- Read the indexed legacy receipt prefix once, rather than rescanning for each line.
CREATE OR REPLACE FUNCTION public.get_purchase_line_rectification_counts(p_line_ids uuid[])
RETURNS TABLE(line_id uuid, rectified_count integer)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  WITH ids AS (
    SELECT DISTINCT id AS line_id
    FROM unnest(COALESCE(p_line_ids[1:200], '{}'::uuid[])) AS requested(id)
    WHERE id IS NOT NULL
  ), rectifications AS MATERIALIZED (
    SELECT left(sm.reference_doc, 49) AS prefix,
      substring(sm.reference_doc FROM '-REV([0-9]{1,9})-')::integer AS revision
    FROM public.stock_movements sm
    WHERE sm.reference_doc ~>=~ 'ALB-LINE-'::varchar
      AND sm.reference_doc ~<~ 'ALB-LINE.'::varchar
      AND sm.reference_doc LIKE 'ALB-LINE-%-REV%'
  )
  SELECT ids.line_id, COALESCE(MAX(r.revision), 0)
  FROM ids
  LEFT JOIN rectifications r
    ON r.prefix = 'ALB-LINE-' || ids.line_id::text || '-REV'
  GROUP BY ids.line_id;
$function$;
