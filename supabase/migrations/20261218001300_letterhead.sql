-- =====================================================================
-- WargaKu · Migration 0013 · Kop surat (gambar) milik RT
-- Ketua RT boleh mengunggah gambar kop resmi (PNG/JPG). Bila ada, PDF
-- surat memakai gambar ini sebagai kop; bila tidak, kop dibuat otomatis
-- dari Identitas RT seperti sebelumnya.
-- Path file: <neighborhood_id>/<uuid>.<png|jpg> di bucket privat
-- "letterheads"; dibaca lewat signed URL berumur pendek.
-- =====================================================================

alter table public.neighborhoods add column if not exists letterhead_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('letterheads', 'letterheads', false, 2097152, array['image/jpeg','image/png'])
on conflict (id) do nothing;

-- Semua anggota RT boleh membaca (warga juga mengunduh suratnya sendiri).
create policy "members read letterhead" on storage.objects for select to authenticated
  using (bucket_id = 'letterheads' and public.is_rt_member(public.storage_rt(name)));

-- Hanya Ketua RT yang mengunggah, mengganti, dan menghapus.
create policy "ketua upload letterhead" on storage.objects for insert to authenticated
  with check (bucket_id = 'letterheads'
              and public.has_rt_role(public.storage_rt(name), array['ketua_rt']::public.app_role[]));
create policy "ketua update letterhead" on storage.objects for update to authenticated
  using (bucket_id = 'letterheads'
         and public.has_rt_role(public.storage_rt(name), array['ketua_rt']::public.app_role[]))
  with check (bucket_id = 'letterheads'
              and public.has_rt_role(public.storage_rt(name), array['ketua_rt']::public.app_role[]));
create policy "ketua delete letterhead" on storage.objects for delete to authenticated
  using (bucket_id = 'letterheads'
         and public.has_rt_role(public.storage_rt(name), array['ketua_rt']::public.app_role[]));
