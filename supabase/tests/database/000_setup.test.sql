-- =====================================================================
-- Uji RLS WargaKu · 000 · Fungsi bantu uji (schema tests)
-- File ini DI-COMMIT agar fungsi bantu dipakai file uji berikutnya.
-- Hanya membuat fungsi; data contoh dibuat ulang oleh tests.seed() di
-- dalam transaksi tiap file dan selalu di-rollback.
--
-- Dua RT: A (lengkap dengan semua peran) dan B (pembanding antar-RT).
--   ketua_a, sekretaris_a, bendahara_a, pengurus_a  → pengurus RT A
--   warga_a1 (KK A1, bersama anggota tanpa akun), warga_a2 (KK A2)
--   ketua_b → Ketua RT B;  luar → punya akun tapi bukan anggota RT mana pun
-- =====================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(1);

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

-- UUID tetap per nama, agar mudah dirujuk di uji.
create or replace function tests.id(p_name text) returns uuid language sql immutable as $$
  select md5('wargaku-test-' || p_name)::uuid
$$;

-- Berperan sebagai pengguna: isi klaim JWT (berlaku sampai akhir transaksi).
-- Setelah memanggil ini, jalankan `set local role authenticated;`.
create or replace function tests.as_user(p_name text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', tests.id(p_name)::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id(p_name), 'role', 'authenticated')::text, true);
end $$;

-- Jalankan perintah ubah data dengan hak pemanggil (RLS berlaku), kembalikan jumlah baris terdampak.
create or replace function tests.rows(p_sql text) returns int language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on all functions in schema tests to anon, authenticated;

create or replace function tests.seed() returns void language plpgsql as $$
declare
  a uuid := tests.id('rt_a');
  b uuid := tests.id('rt_b');
  u text;
begin
  insert into public.neighborhoods (id, name, rt_number, rw_number, village, district, city, province, postal_code, address) values
    (a, 'RT A', '001', '001', 'Sukamaju', 'Cibodas', 'Kota Tangerang', 'Banten', '15138', 'Jl. A'),
    (b, 'RT B', '002', '001', 'Sukamaju', 'Cibodas', 'Kota Tangerang', 'Banten', '15138', 'Jl. B');

  foreach u in array array['ketua_a', 'sekretaris_a', 'bendahara_a', 'pengurus_a', 'warga_a1', 'warga_a2', 'ketua_b', 'luar'] loop
    insert into auth.users (id, email, raw_user_meta_data)
    values (tests.id(u), u || '@contoh.test', jsonb_build_object('full_name', initcap(replace(u, '_', ' '))));
  end loop;

  -- Rumah & KK
  insert into public.houses (id, neighborhood_id, house_number, address) values
    (tests.id('house_a1'), a, 'A-1', 'Jl. A No. 1'),
    (tests.id('house_a2'), a, 'A-2', 'Jl. A No. 2'),
    (tests.id('house_b1'), b, 'B-1', 'Jl. B No. 1');
  insert into public.households (id, neighborhood_id, house_id, house_number, address, family_card_number) values
    (tests.id('kk_a1'), a, tests.id('house_a1'), 'A-1', 'Jl. A No. 1', '3671010101010001'),
    (tests.id('kk_a2'), a, tests.id('house_a2'), 'A-2', 'Jl. A No. 2', '3671010101010002'),
    (tests.id('kk_b1'), b, tests.id('house_b1'), 'B-1', 'Jl. B No. 1', '3671010101010003');

  -- Warga (NIK diisi untuk menguji kerahasiaan)
  insert into public.residents (id, neighborhood_id, household_id, user_id, nik, full_name, gender, family_relationship) values
    (tests.id('res_a1'),   a, tests.id('kk_a1'), tests.id('warga_a1'), '3671011201800001', 'Warga A1', 'L', 'Kepala Keluarga'),
    (tests.id('res_a1_2'), a, tests.id('kk_a1'), null,                 '3671011201800002', 'Anak A1',  'P', 'Anak'),
    (tests.id('res_a2'),   a, tests.id('kk_a2'), tests.id('warga_a2'), '3671011201800003', 'Warga A2', 'P', 'Kepala Keluarga'),
    (tests.id('res_b1'),   b, tests.id('kk_b1'), tests.id('ketua_b'),  '3671011201800004', 'Ketua B',  'L', 'Kepala Keluarga');

  insert into public.user_memberships (neighborhood_id, user_id, role, resident_id) values
    (a, tests.id('ketua_a'), 'ketua_rt', null),
    (a, tests.id('sekretaris_a'), 'sekretaris', null),
    (a, tests.id('bendahara_a'), 'bendahara', null),
    (a, tests.id('pengurus_a'), 'pengurus', null),
    (a, tests.id('warga_a1'), 'warga', tests.id('res_a1')),
    (a, tests.id('warga_a2'), 'warga', tests.id('res_a2')),
    (b, tests.id('ketua_b'), 'ketua_rt', tests.id('res_b1'));

  -- Surat
  insert into public.letter_types (id, neighborhood_id, code, name) values
    (tests.id('lt_a'), a, 'SP', 'Surat Pengantar'),
    (tests.id('lt_b'), b, 'SP', 'Surat Pengantar');
  insert into public.letter_requests (id, neighborhood_id, resident_id, letter_type_id, purpose, created_by) values
    (tests.id('letter_a1'), a, tests.id('res_a1'), tests.id('lt_a'), 'Mengurus KTP baru di kelurahan', tests.id('warga_a1')),
    (tests.id('letter_a2'), a, tests.id('res_a2'), tests.id('lt_a'), 'Mengurus SKCK di kepolisian', tests.id('warga_a2')),
    (tests.id('letter_b1'), b, tests.id('res_b1'), tests.id('lt_b'), 'Mengurus KTP baru di kelurahan', tests.id('ketua_b'));

  -- Iuran & kas
  insert into public.dues_types (id, neighborhood_id, name, amount, billing_period) values
    (tests.id('dt_a'), a, 'Iuran Kebersihan', 50000, 'bulanan'),
    (tests.id('dt_b'), b, 'Iuran Kebersihan', 50000, 'bulanan');
  insert into public.dues_invoices (id, neighborhood_id, household_id, dues_type_id, invoice_number, period_month, period_year, amount, due_date) values
    (tests.id('inv_a1'), a, tests.id('kk_a1'), tests.id('dt_a'), 'INV-A1', 1, 2026, 50000, '2026-01-10'),
    (tests.id('inv_a2'), a, tests.id('kk_a2'), tests.id('dt_a'), 'INV-A2', 1, 2026, 50000, '2026-01-10'),
    (tests.id('inv_b1'), b, tests.id('kk_b1'), tests.id('dt_b'), 'INV-B1', 1, 2026, 50000, '2026-01-10');
  insert into public.cash_categories (id, neighborhood_id, name, transaction_type) values
    (tests.id('cat_a_in'), a, 'Iuran Warga', 'income'),
    (tests.id('cat_a_out'), a, 'Kebersihan', 'expense'),
    (tests.id('cat_b_in'), b, 'Iuran Warga', 'income');
  insert into public.cash_transactions (id, neighborhood_id, category_id, transaction_number, transaction_type, amount, transaction_date, description) values
    (tests.id('cash_a1'), a, tests.id('cat_a_in'), 'KAS-A1', 'income', 300000, '2026-01-05', 'Iuran Januari'),
    (tests.id('cash_a2'), a, tests.id('cat_a_out'), 'KAS-A2', 'expense', 100000, '2026-01-06', 'Angkut sampah'),
    (tests.id('cash_b1'), b, tests.id('cat_b_in'), 'KAS-B1', 'income', 999000, '2026-01-05', 'Iuran Januari');

  -- Pengaduan & notifikasi
  insert into public.complaint_categories (id, neighborhood_id, name) values (tests.id('cc_a'), a, 'Kebersihan');
  insert into public.complaints (id, neighborhood_id, resident_id, category_id, title, description, created_by) values
    (tests.id('comp_a1'), a, tests.id('res_a1'), tests.id('cc_a'), 'Sampah menumpuk', 'Belum diangkut 3 hari', tests.id('warga_a1')),
    (tests.id('comp_a2'), a, tests.id('res_a2'), tests.id('cc_a'), 'Lampu mati', 'Lampu jalan gang 2', tests.id('warga_a2'));
  insert into public.notifications (id, neighborhood_id, user_id, title, message, type) values
    (tests.id('notif_a1'), a, tests.id('warga_a1'), 'Tagihan baru', 'Iuran Januari', 'invoice'),
    (tests.id('notif_a2'), a, tests.id('warga_a2'), 'Tagihan baru', 'Iuran Januari', 'invoice');

  -- Berkas di storage (hanya baris metadata)
  insert into storage.objects (bucket_id, name, owner) values
    ('letter-attachments', a || '/' || tests.id('letter_a1') || '/' || tests.id('file_a1') || '.jpg', tests.id('warga_a1')),
    ('letter-attachments', a || '/' || tests.id('letter_a2') || '/' || tests.id('file_a2') || '.jpg', tests.id('warga_a2')),
    ('avatars', tests.id('warga_a1') || '/' || tests.id('photo_a1') || '.jpg', tests.id('warga_a1')),
    ('avatars', tests.id('warga_a2') || '/' || tests.id('photo_a2') || '.jpg', tests.id('warga_a2')),
    ('avatars', tests.id('ketua_b') || '/' || tests.id('photo_b1') || '.jpg', tests.id('ketua_b'));
  update public.profiles set avatar_url = id || '/' || tests.id('photo_a1') || '.jpg' where id = tests.id('warga_a1');

  -- Perangkat notifikasi HP
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
    (tests.id('warga_a1'), 'https://push.contoh.test/a1', 'k1', 'x1'),
    (tests.id('warga_a2'), 'https://push.contoh.test/a2', 'k2', 'x2');
end $$;

select ok(true, 'fungsi bantu uji tersedia');
select * from finish();
commit;
