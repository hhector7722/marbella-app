insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('owner-audit-recordings', 'owner-audit-recordings', false, 4096, array['application/json']);

create policy owner_audit_recordings_service_only
on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'owner-audit-recordings')
with check (bucket_id <> 'owner-audit-recordings');


insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('owner-audit-clips', 'owner-audit-clips', false, 2097152, array['video/mp4']);

create policy owner_audit_clips_service_only
on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'owner-audit-clips')
with check (bucket_id <> 'owner-audit-clips');
