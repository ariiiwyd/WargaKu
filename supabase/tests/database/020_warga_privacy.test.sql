-- Uji RLS · 020 · Warga hanya melihat & mengubah data keluarganya sendiri
begin;
select plan(24);
select tests.seed();

select tests.as_user('warga_a1');
set local role authenticated;

-- ---------- Membaca --------------------------------------------------
select set_eq($$ select id from public.residents $$, array[tests.id('res_a1'), tests.id('res_a1_2')], 'Warga hanya melihat anggota keluarganya');
select is((select count(*)::int from public.households), 1, 'Warga hanya melihat KK-nya sendiri');
select is((select count(*)::int from public.letter_requests), 1, 'Warga hanya melihat permohonan surat keluarganya');
select is((select count(*)::int from public.dues_invoices), 1, 'Warga hanya melihat tagihan keluarganya');
select is((select count(*)::int from public.cash_transactions), 0, 'Warga tidak melihat rincian buku kas');
select isnt_empty($$ select * from public.public_cash_summary(tests.id('rt_a')) $$, 'Warga tetap bisa melihat ringkasan kas RT');
select is((select count(*)::int from public.notifications), 1, 'Warga hanya melihat notifikasinya sendiri');
select is((select count(*)::int from public.audit_logs), 0, 'Warga tidak melihat audit log');
select is((select count(*)::int from public.dues_reminders), 0, 'Warga tidak melihat riwayat pengingat iuran');
select is((select count(*)::int from public.profiles), 1, 'Warga hanya melihat profilnya sendiri');
select is((select count(*)::int from public.push_subscriptions), 1, 'Warga hanya melihat perangkat notifikasinya sendiri');
select is((select count(*)::int from public.residents where nik is not null and household_id <> tests.id('kk_a1')), 0, 'NIK keluarga lain tidak terbaca');

-- ---------- Mengubah -------------------------------------------------
select is(tests.rows($$ update public.notifications set read_at = now() where id = tests.id('notif_a1') $$), 1, 'Warga bisa menandai notifikasinya dibaca');
select is(tests.rows($$ update public.notifications set read_at = now() where id = tests.id('notif_a2') $$), 0, 'Warga tidak bisa menandai notifikasi orang lain');
select throws_ok($$ update public.notifications set title = 'Diubah' where id = tests.id('notif_a1') $$, '42501', null, 'Isi notifikasi tidak bisa diubah warga');
select lives_ok(
  $$ insert into public.letter_requests (neighborhood_id, resident_id, letter_type_id, purpose) values (tests.id('rt_a'), tests.id('res_a1_2'), tests.id('lt_a'), 'Mendaftar sekolah lanjutan') $$,
  'Warga bisa mengajukan surat untuk anggota keluarganya');
select throws_ok(
  $$ insert into public.letter_requests (neighborhood_id, resident_id, letter_type_id, purpose) values (tests.id('rt_a'), tests.id('res_a2'), tests.id('lt_a'), 'Mengurus surat orang lain') $$,
  '42501', null, 'Warga tidak bisa mengajukan surat atas nama keluarga lain');
select throws_ok($$ update public.letter_requests set status = 'approved' where id = tests.id('letter_a1') $$, '42501', null, 'Warga tidak bisa mengubah status suratnya sendiri');
select throws_ok($$ select public.approve_letter_request(tests.id('letter_a1'), true, null) $$, '42501', null, 'Warga tidak bisa menyetujui surat');
select throws_ok(
  $$ select public.create_invoice(tests.id('kk_a1'), tests.id('dt_a'), 2026, 2) $$, '42501', null, 'Warga tidak bisa membuat tagihan');
select throws_ok(
  $$ insert into public.cash_transactions (neighborhood_id, transaction_number, transaction_type, amount, transaction_date) values (tests.id('rt_a'), 'X', 'income', 1, current_date) $$,
  '42501', null, 'Warga tidak bisa menulis buku kas');
select is(tests.rows($$ update public.residents set full_name = 'Diubah' where id = tests.id('res_a1') $$), 0, 'Warga tidak bisa mengubah data warga (termasuk dirinya)');
select throws_ok($$ select * from public.send_dues_reminders(array[tests.id('kk_a2')], 'app') $$, '42501', null, 'Warga tidak bisa mengirim pengingat iuran');
select throws_ok($$ select * from public.import_residents(tests.id('rt_a'), '[]') $$, '42501', null, 'Warga tidak bisa mengimpor data warga');
reset role;

select * from finish();
rollback;
