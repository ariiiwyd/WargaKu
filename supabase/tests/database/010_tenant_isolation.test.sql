-- Uji RLS · 010 · Isolasi antar-RT, akun tanpa RT, dan pengguna anonim
begin;
select plan(18);
select tests.seed();

-- ---------- Ketua RT B tidak bisa menyentuh data RT A -------------------
select tests.as_user('ketua_b');
set local role authenticated;
select is((select count(*)::int from public.residents where neighborhood_id = tests.id('rt_a')), 0, 'Ketua RT B tidak melihat warga RT A');
select is((select count(*)::int from public.residents), 1, 'Ketua RT B melihat warga RT-nya sendiri');
select is((select count(*)::int from public.households where neighborhood_id = tests.id('rt_a')), 0, 'Ketua RT B tidak melihat KK RT A');
select is((select count(*)::int from public.letter_requests where neighborhood_id = tests.id('rt_a')), 0, 'Ketua RT B tidak melihat surat RT A');
select is((select count(*)::int from public.dues_invoices where neighborhood_id = tests.id('rt_a')), 0, 'Ketua RT B tidak melihat tagihan RT A');
select is((select count(*)::int from public.cash_transactions where neighborhood_id = tests.id('rt_a')), 0, 'Ketua RT B tidak melihat buku kas RT A');
select is((select count(*)::int from public.complaints where neighborhood_id = tests.id('rt_a')), 0, 'Ketua RT B tidak melihat pengaduan RT A');
select is((select count(*)::int from public.profiles where id = tests.id('warga_a1')), 0, 'Ketua RT B tidak melihat profil warga RT A');
select throws_ok(
  $$ insert into public.residents (neighborhood_id, household_id, full_name, gender) values (tests.id('rt_a'), tests.id('kk_a1'), 'Penyusup', 'L') $$,
  '42501', null, 'Ketua RT B tidak bisa menambah warga ke RT A');
select is(tests.rows($$ update public.residents set full_name = 'Diubah' where id = tests.id('res_a1') $$), 0, 'Ketua RT B tidak bisa mengubah warga RT A');
select throws_ok(
  $$ select * from public.import_residents(tests.id('rt_a'), '[{"row":2,"house_number":"X","address":"Y","full_name":"Z","gender":"L"}]') $$,
  '42501', null, 'Ketua RT B tidak bisa mengimpor warga ke RT A');
reset role;

-- ---------- Akun yang bukan anggota RT mana pun -------------------------
select tests.as_user('luar');
set local role authenticated;
select is((select count(*)::int from public.residents), 0, 'Akun tanpa RT tidak melihat warga');
select is((select count(*)::int from public.announcements), 0, 'Akun tanpa RT tidak melihat pengumuman');
select is((select count(*)::int from public.notifications), 0, 'Akun tanpa RT tidak melihat notifikasi');
reset role;

-- ---------- Pengguna anonim (belum masuk) -------------------------------
set local role anon;
-- anon tidak diberi hak tabel apa pun (migration 0006), jadi ditolak sebelum RLS.
select throws_ok($$ select count(*) from public.residents $$, '42501', null, 'Anonim tidak melihat warga');
select throws_ok($$ select count(*) from public.neighborhoods $$, '42501', null, 'Anonim tidak melihat data RT');
select throws_ok($$ select count(*) from public.cash_transactions $$, '42501', null, 'Anonim tidak melihat buku kas');
select is((select count(*)::int from storage.objects), 0, 'Anonim tidak melihat berkas');
reset role;

select * from finish();
rollback;
