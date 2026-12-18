-- =====================================================================
-- WargaKu · Migration 0019 · Foto profil
-- Setiap akun boleh memasang satu foto profil (JPEG persegi, kecil).
-- Disimpan di bucket privat "avatars" dengan path <user_id>/<uuid>.jpg
-- dan dibaca lewat signed URL. Yang boleh melihat foto = yang boleh
-- membaca profil pemiliknya (diri sendiri & pengurus), mengikuti RLS
-- public.profiles. profiles.avatar_url hanya boleh berisi path milik
-- akun itu sendiri, bukan alamat web luar.
-- =====================================================================

alter table public.profiles
  add constraint profiles_avatar_path_check
  check (avatar_url is null or avatar_url ~ ('^' || id::text || '/[0-9a-f-]{36}\.jpg$')) not valid;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 524288, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Baca: pemilik, atau siapa pun yang boleh membaca profil pemilik (RLS profiles berlaku di sini).
create policy "read visible avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars'
         and exists (select 1 from public.profiles p where p.id::text = (storage.foldername(name))[1]));

-- Tulis & hapus: hanya di folder akun sendiri.
create policy "upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
