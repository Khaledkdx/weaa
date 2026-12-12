-- Accept form attachments in Supabase Storage with the same limits as the website.
update storage.buckets
set public = false,
    file_size_limit = 5 * 1024 * 1024,
    allowed_mime_types = array['image/jpeg', 'image/png', 'application/pdf']
where id = 'join-attachments';

create policy "public can upload join form attachments"
on storage.objects for insert to anon, authenticated
with check (
  bucket_id = 'join-attachments'
  and (
    name ~ '^(join-forms|company-sales)/[0-9a-f-]{36}/[A-Za-z0-9_-]+[.](pdf|jpeg|jpg|png)$'
    or name ~ '^[0-9]{13}_[A-Za-z0-9._-]+[.](pdf|jpeg|jpg|png)$'
  )
);
