-- =====================================================================
-- WargaKu · Migration 0014 · Kelola jenis surat & isi surat
-- - Ketua RT / Sekretaris menambah jenis surat, mengatur isian tambahan
--   (letter_types.required_fields) dan kalimat isi surat (letter_templates).
-- - Template hanya bisa ditambah (versi baru), tidak diubah/dihapus, agar
--   surat yang sudah terbit tetap memakai kalimat saat ia disetujui.
-- - Semua anggota RT boleh membaca template: warga membuat PDF suratnya
--   sendiri. Template tidak memuat data pribadi.
-- - Kode jenis surat tidak bisa diubah setelah dibuat.
-- =====================================================================

-- ---------- letter_types: isian tambahan & kode tetap ------------------
-- required_fields: [{ "key": "nama_usaha", "label": "Nama usaha", "required": true }]
alter table public.letter_types
  add constraint letter_types_fields_array check (jsonb_typeof(required_fields) = 'array') not valid;
alter table public.letter_types
  add constraint letter_types_code_format check (code ~ '^[A-Z0-9]{2,10}$') not valid;

revoke update on public.letter_types from authenticated;
grant update (name, description, required_fields, is_active) on public.letter_types to authenticated;

-- ---------- letter_templates: versi bertambah, tidak diubah -------------
alter table public.letter_templates
  add constraint letter_templates_body_length check (char_length(body) between 20 and 4000);
create unique index if not exists letter_templates_type_version
  on public.letter_templates (letter_type_id, version);

drop policy if exists "adm read templates" on public.letter_templates;
drop policy if exists "adm update templates" on public.letter_templates;
create policy "members read templates" on public.letter_templates for select to authenticated
  using (public.is_rt_member(neighborhood_id));
revoke update, delete on public.letter_templates from authenticated;

-- Nomor versi diisi otomatis; versi sebelumnya ditandai tidak aktif.
create or replace function public.letter_template_versioning()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.letter_type_id::text));
  select coalesce(max(version), 0) + 1 into new.version
    from public.letter_templates where letter_type_id = new.letter_type_id;
  new.is_active := true;
  new.created_at := now();
  update public.letter_templates set is_active = false
   where letter_type_id = new.letter_type_id and is_active;
  return new;
end $$;
revoke all on function public.letter_template_versioning() from public, anon, authenticated;

drop trigger if exists letter_template_versioning on public.letter_templates;
create trigger letter_template_versioning before insert on public.letter_templates
  for each row execute function public.letter_template_versioning();

-- ---------- Isi awal untuk jenis surat bawaan ---------------------------
-- Kalimat sama dengan yang sebelumnya tertanam di aplikasi. Tanggal dibuat
-- di masa lalu agar surat yang sudah terbit tetap memakai kalimat ini.
insert into public.letter_templates (neighborhood_id, letter_type_id, body)
select t.neighborhood_id, t.id, v.body
from public.letter_types t
join (values
  ('SP',   'Orang tersebut di atas adalah benar warga kami yang berdomisili di alamat tersebut dan berkelakuan baik. Surat pengantar ini diberikan untuk melengkapi persyaratan administrasi pada instansi terkait.'),
  ('SKD',  'Orang tersebut di atas adalah benar warga yang berdomisili di wilayah kami sejak {domisili_sejak} sampai dengan saat ini.'),
  ('SKU',  'Orang tersebut di atas adalah benar warga kami yang memiliki dan menjalankan usaha di lingkungan RT kami, sebagaimana keterangan di atas.'),
  ('SKTM', 'Berdasarkan pengamatan dan data yang ada pada kami, keluarga orang tersebut di atas tergolong keluarga kurang mampu secara ekonomi.')
) as v(code, body) on v.code = t.code
where not exists (select 1 from public.letter_templates x where x.letter_type_id = t.id);

update public.letter_templates set created_at = '2000-01-01T00:00:00Z' where version = 1;

update public.letter_types set required_fields =
  '[{"key":"nama_usaha","label":"Nama usaha","required":true},
    {"key":"jenis_usaha","label":"Jenis usaha","required":false},
    {"key":"alamat_usaha","label":"Alamat usaha","required":true}]'::jsonb
 where code = 'SKU' and required_fields = '[]'::jsonb;
update public.letter_types set required_fields =
  '[{"key":"penghasilan_bulanan","label":"Perkiraan penghasilan keluarga per bulan","required":false}]'::jsonb
 where code = 'SKTM' and required_fields = '[]'::jsonb;

-- ---------- Catat perubahan di riwayat aktivitas -------------------------
drop trigger if exists audit_letter_types on public.letter_types;
create trigger audit_letter_types after insert or update on public.letter_types
  for each row execute function public.audit_row_change();
drop trigger if exists audit_letter_templates on public.letter_templates;
create trigger audit_letter_templates after insert on public.letter_templates
  for each row execute function public.audit_row_change();
