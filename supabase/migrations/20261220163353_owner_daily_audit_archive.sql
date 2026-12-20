-- El archivo diario se sirve exclusivamente desde el backend autenticado.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('owner-daily-audits', 'owner-daily-audits', false, 8388608, ARRAY['image/png'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Evita que una política permisiva de otro bucket dé acceso accidental.
CREATE POLICY "owner daily audits backend only"
ON storage.objects AS RESTRICTIVE
FOR ALL TO anon, authenticated
USING (bucket_id <> 'owner-daily-audits')
WITH CHECK (bucket_id <> 'owner-daily-audits');
