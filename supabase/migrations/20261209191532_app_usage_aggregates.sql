CREATE OR REPLACE FUNCTION public.get_app_usage_aggregates(
  p_profile_ids uuid[],
  p_start timestamptz DEFAULT NULL,
  p_end timestamptz DEFAULT NULL
)
RETURNS TABLE (
  profile_id uuid, total_events bigint, login_count bigint, session_count bigint,
  page_view_count bigint, action_count bigint, smartphone_count bigint,
  desktop_count bigint, tablet_count bigint, first_seen_at timestamptz,
  last_seen_at timestamptz, device_type text
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  WITH grouped AS (
    SELECT e.profile_id, count(*) AS total_events,
      count(*) FILTER (WHERE e.event_type = 'login') AS login_count,
      count(*) FILTER (WHERE e.event_type = 'session') AS session_count,
      count(*) FILTER (WHERE e.event_type = 'page_view') AS page_view_count,
      count(*) FILTER (WHERE e.event_type = 'action') AS action_count,
      count(*) FILTER (WHERE e.metadata->>'deviceType' = 'smartphone') AS smartphone_count,
      count(*) FILTER (WHERE e.metadata->>'deviceType' = 'desktop') AS desktop_count,
      count(*) FILTER (WHERE e.metadata->>'deviceType' = 'tablet') AS tablet_count,
      min(e.created_at) AS first_seen_at, max(e.created_at) AS last_seen_at
    FROM public.app_usage_events e
    WHERE e.profile_id = ANY(p_profile_ids)
      AND (p_start IS NULL OR e.created_at >= p_start)
      AND (p_end IS NULL OR e.created_at <= p_end)
    GROUP BY e.profile_id
  )
  SELECT g.*, d.device_type
  FROM grouped g
  LEFT JOIN LATERAL (
    SELECT e.metadata->>'deviceType' AS device_type
    FROM public.app_usage_events e
    WHERE e.profile_id = g.profile_id
      AND (p_start IS NULL OR e.created_at >= p_start)
      AND (p_end IS NULL OR e.created_at <= p_end)
      AND e.metadata->>'deviceType' IN ('smartphone','desktop','tablet')
    ORDER BY e.created_at DESC, e.id DESC LIMIT 1
  ) d ON true
  ORDER BY g.last_seen_at DESC;
$$;
REVOKE ALL ON FUNCTION public.get_app_usage_aggregates(uuid[], timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_app_usage_aggregates(uuid[], timestamptz, timestamptz) TO authenticated;

