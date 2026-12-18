-- =====================================================================
-- WargaKu · Migration 0017 · Impor data warga dari Excel
-- Ketua RT / Sekretaris mengirim baris yang sudah dibaca & dirapikan
-- aplikasi. Fungsi ini memproses semuanya dalam satu transaksi:
--   rumah (dicari dari nomor rumah, dibuat bila belum ada)
--   → KK (dicari dari No. KK; tanpa No. KK memakai KK tanpa nomor di
--     rumah itu, atau membuat satu)
--   → warga (dilewati bila NIK sudah terdaftar, atau bila tanpa NIK dan
--     nama + tanggal lahir yang sama sudah ada di KK itu).
-- Setiap baris berdiri sendiri: baris yang gagal tidak meninggalkan rumah
-- atau KK kosong, dan tidak membatalkan baris lain.
-- Hasil per baris dikembalikan; ringkasan dicatat di audit log tanpa
-- NIK/No. KK.
-- =====================================================================

create or replace function public.import_residents(p_neighborhood_id uuid, p_rows jsonb)
returns table (row_no int, result text, message text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  r jsonb;
  v_no int;
  v_house_no text;
  v_house public.houses;
  v_kk text;
  v_nik text;
  v_name text;
  v_birth date;
  v_joined date;
  v_gender text;
  v_status public.resident_status;
  v_hh_id uuid;
  v_hh_house uuid;
  v_res_id uuid;
  v_new_houses int := 0;
  v_new_kks int := 0;
  v_created int := 0;
  v_skipped int := 0;
begin
  if not public.has_rt_role(p_neighborhood_id, array['ketua_rt','sekretaris']::public.app_role[]) then
    raise exception 'Tidak berwenang mengimpor data warga' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Format data impor tidak valid'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Maksimal 2.000 baris sekali impor'; end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    v_no := coalesce((r->>'row')::int, 0);
    v_house_no := nullif(trim(r->>'house_number'), '');
    v_kk := nullif(regexp_replace(coalesce(r->>'family_card_number', ''), '\D', '', 'g'), '');
    v_nik := nullif(regexp_replace(coalesce(r->>'nik', ''), '\D', '', 'g'), '');
    v_name := nullif(trim(r->>'full_name'), '');
    v_gender := upper(nullif(trim(r->>'gender'), ''));

    -- ----- Validasi dasar (aplikasi sudah memeriksa; ini penjaga terakhir)
    if v_name is null then
      row_no := v_no; result := 'error'; message := 'Nama wajib diisi'; return next; continue;
    end if;
    if v_house_no is null then
      row_no := v_no; result := 'error'; message := 'Nomor rumah wajib diisi'; return next; continue;
    end if;
    if v_nik is not null and v_nik !~ '^\d{16}$' then
      row_no := v_no; result := 'error'; message := 'NIK harus 16 digit'; return next; continue;
    end if;
    if v_kk is not null and v_kk !~ '^\d{16}$' then
      row_no := v_no; result := 'error'; message := 'No. KK harus 16 digit'; return next; continue;
    end if;
    if v_gender is null or v_gender not in ('L', 'P') then
      row_no := v_no; result := 'error'; message := 'Jenis kelamin harus L atau P'; return next; continue;
    end if;
    begin
      v_birth := nullif(r->>'birth_date', '')::date;
      v_joined := nullif(r->>'joined_at', '')::date;
      v_status := coalesce(nullif(r->>'resident_status', ''), 'tetap')::public.resident_status;
    exception when others then
      row_no := v_no; result := 'error'; message := 'Tanggal atau status tidak valid'; return next; continue;
    end;
    if v_status in ('pindah', 'meninggal') then
      row_no := v_no; result := 'error'; message := 'Status harus tetap, kontrak, atau pendatang'; return next; continue;
    end if;

    -- ----- Duplikat warga
    if v_nik is not null and exists (select 1 from public.residents x where x.neighborhood_id = p_neighborhood_id and x.nik = v_nik) then
      row_no := v_no; result := 'skipped'; message := 'NIK sudah terdaftar'; v_skipped := v_skipped + 1; return next; continue;
    end if;

    begin
      -- ----- Rumah
      select * into v_house from public.houses o
       where o.neighborhood_id = p_neighborhood_id and lower(o.house_number) = lower(v_house_no);
      if not found then
        if coalesce(trim(r->>'address'), '') = '' then
          row_no := v_no; result := 'error'; message := 'Alamat wajib diisi untuk rumah baru'; return next; continue;
        end if;
        insert into public.houses (neighborhood_id, house_number, address, status)
        values (p_neighborhood_id, v_house_no, trim(r->>'address'), 'vacant')
        returning * into v_house;
        v_new_houses := v_new_houses + 1;
      end if;

      -- ----- KK
      v_hh_id := null;
      if v_kk is not null then
        select h.id, h.house_id into v_hh_id, v_hh_house from public.households h
         where h.neighborhood_id = p_neighborhood_id and h.family_card_number = v_kk;
        if v_hh_id is not null and v_hh_house <> v_house.id then
          raise exception using message = 'No. KK ini sudah terdaftar di rumah lain', errcode = 'P0001';
        end if;
      else
        select h.id into v_hh_id from public.households h
         where h.house_id = v_house.id and h.family_card_number is null and h.status = 'active'
         order by h.created_at limit 1;
      end if;
      if v_hh_id is null then
        insert into public.households (neighborhood_id, house_id, family_card_number)
        values (p_neighborhood_id, v_house.id, v_kk)
        returning id into v_hh_id;
        v_new_kks := v_new_kks + 1;
      end if;

      if v_nik is null and exists (
        select 1 from public.residents x
         where x.household_id = v_hh_id and lower(x.full_name) = lower(v_name) and x.birth_date is not distinct from v_birth) then
        raise exception using message = 'duplikat', errcode = 'P0002';
      end if;

      -- ----- Warga
      insert into public.residents (neighborhood_id, household_id, nik, full_name, gender, birth_place, birth_date,
                                    family_relationship, occupation, phone, resident_status, joined_at)
      values (p_neighborhood_id, v_hh_id, v_nik, v_name, v_gender, nullif(trim(r->>'birth_place'), ''), v_birth,
              nullif(trim(r->>'family_relationship'), ''), nullif(trim(r->>'occupation'), ''),
              left(nullif(trim(r->>'phone'), ''), 30), v_status, v_joined)
      returning id into v_res_id;

      if lower(coalesce(r->>'family_relationship', '')) = 'kepala keluarga' then
        update public.households set head_resident_id = v_res_id where id = v_hh_id and head_resident_id is null;
      end if;

      row_no := v_no; result := 'created'; message := null; v_created := v_created + 1; return next;
    exception
      when sqlstate 'P0002' then
        row_no := v_no; result := 'skipped'; message := 'Warga dengan nama & tanggal lahir sama sudah ada di KK ini';
        v_skipped := v_skipped + 1; return next;
      when sqlstate 'P0001' then
        row_no := v_no; result := 'error'; message := sqlerrm; return next;
      when unique_violation then
        row_no := v_no; result := 'skipped'; message := 'Data sudah terdaftar'; v_skipped := v_skipped + 1; return next;
      when others then
        row_no := v_no; result := 'error'; message := 'Data tidak valid'; return next;
    end;
  end loop;

  perform public.write_audit(p_neighborhood_id, 'import_residents', 'residents', null, null,
    jsonb_build_object('name', format('%s warga, %s rumah baru, %s KK baru', v_created, v_new_houses, v_new_kks),
                       'created', v_created, 'skipped', v_skipped, 'new_houses', v_new_houses, 'new_kks', v_new_kks));
end $$;

revoke all on function public.import_residents(uuid, jsonb) from public, anon;
grant execute on function public.import_residents(uuid, jsonb) to authenticated;
