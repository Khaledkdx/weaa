-- Supabase stores records and administrator identities. New attachments live in private R2.
create table if not exists public.admin_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.admin_members enable row level security;
revoke all on public.admin_members from anon, authenticated;
grant select (user_id, active) on public.admin_members to authenticated;
create policy admin_member_self on public.admin_members for select to authenticated
  using (user_id = (select auth.uid()));

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create or replace function private.is_weaa_admin() returns boolean
language sql stable security invoker set search_path = ''
as $$ select exists (select 1 from public.admin_members where user_id = (select auth.uid()) and active); $$;
revoke all on function private.is_weaa_admin() from public, anon;
grant execute on function private.is_weaa_admin() to authenticated;

drop policy if exists "authenticated can insert cms content" on public.cms_content;
drop policy if exists "authenticated can update cms content" on public.cms_content;
create policy admin_content_insert on public.cms_content for insert to authenticated
  with check ((select private.is_weaa_admin()));
create policy admin_content_update on public.cms_content for update to authenticated
  using ((select private.is_weaa_admin())) with check ((select private.is_weaa_admin()));

drop policy if exists "authenticated can read service requests" on public.service_requests;
drop policy if exists "authenticated can update service requests" on public.service_requests;
create policy admin_service_read on public.service_requests for select to authenticated
  using ((select private.is_weaa_admin()));
create policy admin_service_update on public.service_requests for update to authenticated
  using ((select private.is_weaa_admin())) with check ((select private.is_weaa_admin()));

drop policy if exists "authenticated can read join requests" on public.join_requests;
drop policy if exists "authenticated can update join requests" on public.join_requests;
create policy admin_join_read on public.join_requests for select to authenticated
  using ((select private.is_weaa_admin()));
create policy admin_join_update on public.join_requests for update to authenticated
  using ((select private.is_weaa_admin())) with check ((select private.is_weaa_admin()));

drop policy if exists "authenticated can read service payments" on public.service_payments;
drop policy if exists "authenticated can update service payments" on public.service_payments;
create policy admin_payment_read on public.service_payments for select to authenticated
  using ((select private.is_weaa_admin()));
create policy admin_payment_update on public.service_payments for update to authenticated
  using ((select private.is_weaa_admin())) with check ((select private.is_weaa_admin()));

-- Explicit Data API grants also work when a new project's default grants are revoked.
grant usage on schema public to anon, authenticated;
grant select on public.cms_content to anon, authenticated;
grant insert, update on public.cms_content to authenticated;
grant insert on public.service_requests, public.join_requests to anon, authenticated;
grant select, update on public.service_requests, public.join_requests, public.service_payments to authenticated;
grant all on public.cms_content, public.service_requests, public.join_requests, public.service_payments, public.admin_members to service_role;

-- Keep old metadata if present, while preventing another Supabase Storage quota buildup.
drop policy if exists "public can upload join attachments" on storage.objects;
drop policy if exists "authenticated can read join attachments" on storage.objects;
create policy admin_legacy_attachment_read on storage.objects for select to authenticated
  using (bucket_id = 'join-attachments' and (select private.is_weaa_admin()));
