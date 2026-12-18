-- =====================================================================
-- WargaKu · Migration 0016 · Lampiran permohonan surat
-- - Pemohon (keluarganya) atau Ketua RT/Sekretaris melampirkan dokumen
--   pendukung (foto KTP/KK, surat lain) ke permohonan surat.
-- - File di bucket privat "letter-attachments":
--     <neighborhood_id>/<request_id>/<uuid>.<jpg|png|pdf>
--   Nama file asli tidak dipakai sebagai path (PRD §7.4).
-- - Dibaca oleh Ketua RT, Sekretaris, dan keluarga pemohon saja.
-- - Tambah/hapus hanya selama permohonan "submitted" atau "revision";
--   maks. 5 lampiran per permohonan. Setelah diteruskan, lampiran tetap.
-- - Jenis surat dapat menyebut lampiran yang diminta dan mewajibkannya.
-- =====================================================================

-- ---------- Jenis surat: lampiran yang diminta -------------------------
alter table public.letter_types add column if not exists attachment_note text not null default '';
alter table public.letter_types add column if not exists attachment_required boolean not null default false;
grant update (attachment_note, attachment_required) on public.letter_types to authenticated;

update public.letter_types
   set attachment_note = 'Foto KTP dan Kartu Keluarga, serta surat keterangan penghasilan bila ada'
 where code = 'SKTM' and attachment_note = '';

-- ---------- Helper: permohonan milik keluarga saya ----------------------
create or replace function public.can_attach_letter(p_request_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.letter_requests lr
     where lr.id = p_request_id
       and lr.status in ('submitted', 'revision')
       and (lr.resident_id in (select public.my_resident_ids())
            or public.has_rt_role(lr.neighborhood_id, array['ketua_rt','sekretaris']::public.app_role[])));
$$;

create or replace function public.can_read_letter(p_request_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.letter_requests lr
     where lr.id = p_request_id
       and (lr.resident_id in (select public.my_resident_ids())
            or public.has_rt_role(lr.neighborhood_id, array['ketua_rt','sekretaris']::public.app_role[])));
$$;

revoke all on function public.can_attach_letter(uuid) from public, anon;
revoke all on function public.can_read_letter(uuid) from public, anon;
grant execute on function public.can_attach_letter(uuid) to authenticated;
grant execute on function public.can_read_letter(uuid) to authenticated;

-- Segmen kedua path = request_id (null bila bukan uuid).
create or replace function public.storage_request(p_name text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return split_part(p_name, '/', 2)::uuid;
exception when others then
  return null;
end $$;

-- ---------- Tabel letter_attachments ------------------------------------
alter table public.letter_attachments
  add constraint letter_attachments_name_length check (char_length(file_name) between 1 and 120) not valid;

drop policy if exists "read letter attachments" on public.letter_attachments;
drop policy if exists "insert own letter attachment" on public.letter_attachments;

create policy "read letter attachments" on public.letter_attachments for select to authenticated
  using (public.can_read_letter(request_id));
create policy "attach to letter" on public.letter_attachments for insert to authenticated
  with check (uploaded_by = (select auth.uid())
              and public.can_attach_letter(request_id)
              and storage_path like neighborhood_id::text || '/' || request_id::text || '/%');
create policy "remove own attachment" on public.letter_attachments for delete to authenticated
  using (uploaded_by = (select auth.uid()) and public.can_attach_letter(request_id));

revoke update on public.letter_attachments from authenticated;

create or replace function public.letter_attachment_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.request_id::text));
  if (select count(*) from public.letter_attachments where request_id = new.request_id) >= 5 then
    raise exception 'Maksimal 5 lampiran per permohonan';
  end if;
  return new;
end $$;
revoke all on function public.letter_attachment_limit() from public, anon, authenticated;

drop trigger if exists letter_attachment_limit on public.letter_attachments;
create trigger letter_attachment_limit before insert on public.letter_attachments
  for each row execute function public.letter_attachment_limit();

-- ---------- Storage ------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('letter-attachments', 'letter-attachments', false, 5242880, array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;

create policy "read letter attachment files" on storage.objects for select to authenticated
  using (bucket_id = 'letter-attachments'
         and public.can_read_letter(public.storage_request(name)));
create policy "upload letter attachment files" on storage.objects for insert to authenticated
  with check (bucket_id = 'letter-attachments'
              and owner = (select auth.uid())
              and public.can_attach_letter(public.storage_request(name))
              and exists (select 1 from public.letter_requests lr
                           where lr.id = public.storage_request(name)
                             and lr.neighborhood_id = public.storage_rt(name)));
create policy "delete own letter attachment files" on storage.objects for delete to authenticated
  using (bucket_id = 'letter-attachments'
         and owner = (select auth.uid())
         and public.can_attach_letter(public.storage_request(name)));
