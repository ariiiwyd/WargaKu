-- Uji RLS · 030 · Batas wewenang tiap peran pengurus di RT yang sama
begin;
select plan(20);
select tests.seed();

-- ---------- Sekretaris: data warga & surat, bukan keuangan --------------
select tests.as_user('sekretaris_a');
set local role authenticated;
select is((select count(*)::int from public.residents), 3, 'Sekretaris melihat semua warga RT-nya');
select is((select count(*)::int from public.households where family_card_number is not null), 2, 'Sekretaris melihat No. KK');
select throws_ok($$ select public.create_invoice(tests.id('kk_a1'), tests.id('dt_a'), 2026, 2) $$, '42501', null, 'Sekretaris tidak bisa membuat tagihan');
select throws_ok($$ select public.record_cash_income(tests.id('rt_a'), tests.id('cat_a_in'), 1000, current_date, 'Uji') $$, '42501', null, 'Sekretaris tidak bisa mencatat kas');
select throws_ok($$ select public.approve_letter_request(tests.id('letter_a1'), true, null) $$, '42501', null, 'Sekretaris tidak bisa menerbitkan surat (khusus Ketua RT)');
reset role;

-- ---------- Bendahara: keuangan, tanpa NIK & No. KK -------------------
select tests.as_user('bendahara_a');
set local role authenticated;
select is((select count(*)::int from public.residents), 0, 'Bendahara tidak membaca tabel warga (NIK)');
select is((select count(*)::int from public.households), 0, 'Bendahara tidak membaca tabel KK (No. KK)');
select is((select count(*)::int from public.households_safe), 2, 'Bendahara melihat rumah lewat households_safe tanpa No. KK');
select is((select count(*)::int from public.cash_transactions), 2, 'Bendahara melihat buku kas RT-nya');
select lives_ok($$ select public.create_invoice(tests.id('kk_a1'), tests.id('dt_a'), 2026, 2) $$, 'Bendahara bisa membuat tagihan');
select throws_ok($$ select public.approve_letter_request(tests.id('letter_a1'), true, null) $$, '42501', null, 'Bendahara tidak bisa menerbitkan surat');
select throws_ok($$ select * from public.import_residents(tests.id('rt_a'), '[]') $$, '42501', null, 'Bendahara tidak bisa mengimpor warga');
reset role;

-- ---------- Pengurus: tanpa data pribadi & keuangan ------------------
select tests.as_user('pengurus_a');
set local role authenticated;
select is((select count(*)::int from public.residents), 0, 'Pengurus tidak membaca tabel warga (NIK)');
select is((select count(*)::int from public.cash_transactions), 0, 'Pengurus tidak melihat buku kas');
select is((select count(*)::int from public.letter_requests), 0, 'Pengurus tidak melihat permohonan surat');
select is((select count(*)::int from public.audit_logs), 0, 'Pengurus tidak melihat audit log');
reset role;

-- ---------- Ketua RT -------------------------------------------------
select tests.as_user('ketua_a');
set local role authenticated;
select is((select count(*)::int from public.residents), 3, 'Ketua RT melihat semua warga RT-nya');
select is((select count(*)::int from public.cash_transactions), 2, 'Ketua RT melihat buku kas RT-nya');
select is((select count(*)::int from public.audit_logs where neighborhood_id = tests.id('rt_b')), 0, 'Ketua RT tidak melihat audit log RT lain');
select is(tests.rows($$ update public.profiles set full_name = 'Diubah' where id = tests.id('warga_a1') $$), 0, 'Ketua RT tidak bisa mengubah profil akun orang lain');
reset role;

select * from finish();
rollback;
