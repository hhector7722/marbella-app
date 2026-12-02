INSERT INTO storage.buckets (id, name, public, allowed_mime_types)
VALUES ('camera-incidents', 'camera-incidents', false, ARRAY['application/json', 'video/mp4'])
ON CONFLICT (id) DO UPDATE SET public = false, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- The verified server routes use service_role. Broad existing policies must
-- not grant direct access to incident metadata or media through Storage.
CREATE POLICY camera_incidents_require_server
ON storage.objects AS RESTRICTIVE
FOR ALL TO anon, authenticated
USING (bucket_id <> 'camera-incidents')
WITH CHECK (bucket_id <> 'camera-incidents');
