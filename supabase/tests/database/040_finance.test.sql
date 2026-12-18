-- Uji RLS · 040 · Pembayaran iuran atomik & buku kas tidak bisa diubah
begin;
select plan(18);
select tests.seed();

-- ---------- Warga mengirim bukti bayar ---------------------------------
select tests.as_user('warga_a1');
set local role authenticated;
select lives_ok(
  $$ insert into public.dues_payments (id, neighborhood_id, invoice_id, household_id, amount, payment_method, payment_date)
     values (tests.id('pay_a1'), tests.id('rt_a'), tests.id('inv_a1'), tests.id('kk_a1'), 30000, 'tunai', current_date) $$,
  'Warga bisa mengirim pembayaran untuk tagihan keluarganya');
select throws_ok(
  $$ insert into public.dues_payments (neighborhood_id, invoice_id, household_id, amount, payment_method, payment_date)
     values (tests.id('rt_a'), tests.id('inv_a2'), tests.id('kk_a2'), 50000, 'tunai', current_date) $$,
  '42501', null, 'Warga tidak bisa mengirim pembayaran atas nama keluarga lain');
select throws_ok(
  $$ insert into public.dues_payments (neighborhood_id, invoice_id, household_id, amount, payment_method, payment_date)
     values (tests.id('rt_a'), tests.id('inv_a1'), tests.id('kk_a1'), 20000, 'transfer', current_date) $$,
  null, 'Unggah bukti transfer', 'Pembayaran transfer wajib menyertakan bukti');
select lives_ok(
  $$ insert into public.dues_payments (id, neighborhood_id, invoice_id, household_id, amount, payment_method, payment_date, status, verified_by)
     values (tests.id('pay_a1b'), tests.id('rt_a'), tests.id('inv_a1'), tests.id('kk_a1'), 20000, 'tunai', current_date, 'verified', tests.id('warga_a1')) $$,
  'Kiriman berstatus "verified" diterima sebagai pembayaran biasa');
select is((select status::text || '/' || coalesce(verified_by::text, '-') from public.dues_payments where id = tests.id('pay_a1b')), 'pending/-',
  '…tetapi statusnya dipaksa menunggu verifikasi');
select throws_ok(
  $$ insert into public.dues_payments (neighborhood_id, invoice_id, household_id, amount, payment_method, payment_date)
     values (tests.id('rt_a'), tests.id('inv_a1'), tests.id('kk_a1'), 1000, 'tunai', current_date) $$,
  null, null, 'Total pembayaran tidak bisa melebihi sisa tagihan');
select throws_ok($$ update public.dues_payments set status = 'verified' where id = tests.id('pay_a1') $$, '42501', null, 'Warga tidak bisa mengubah status pembayaran');
select throws_ok($$ select public.verify_dues_payment(tests.id('pay_a1')) $$, '42501', null, 'Warga tidak bisa memverifikasi pembayaran');
reset role;

-- ---------- Bendahara memverifikasi ----------------------------------
select tests.as_user('bendahara_a');
set local role authenticated;
select lives_ok($$ select public.verify_dues_payment(tests.id('pay_a1')) $$, 'Bendahara memverifikasi pembayaran');
select throws_ok($$ select public.verify_dues_payment(tests.id('pay_a1')) $$, null, null, 'Pembayaran yang sama tidak bisa diverifikasi dua kali');
reset role;
select is((select status::text || ' ' || paid_amount::int from public.dues_invoices where id = tests.id('inv_a1')), 'partial 30000', 'Tagihan menjadi terbayar sebagian sesuai nominal');
select is((select count(*)::int from public.cash_transactions where payment_id = tests.id('pay_a1') and amount = 30000), 1, 'Tepat satu pemasukan kas tercatat untuk pembayaran itu');

-- ---------- Buku kas hanya bertambah ---------------------------------
select tests.as_user('bendahara_a');
set local role authenticated;
select throws_ok($$ update public.cash_transactions set amount = 1 where id = tests.id('cash_a2') $$, '42501', null, 'Bendahara tidak bisa mengubah transaksi kas');
select throws_ok($$ delete from public.cash_transactions where id = tests.id('cash_a2') $$, '42501', null, 'Bendahara tidak bisa menghapus transaksi kas');
select lives_ok($$ select public.reverse_cash_transaction(tests.id('cash_a2'), 'Salah catat nominal') $$, 'Koreksi dilakukan dengan transaksi pembalik');
select throws_ok(
  $$ select public.reverse_cash_transaction((select id from public.cash_transactions where payment_id = tests.id('pay_a1')), 'Coba koreksi iuran') $$,
  null, null, 'Pemasukan iuran tidak bisa dikoreksi langsung');
reset role;
select is((select count(*)::int from public.cash_transactions where reverses_id = tests.id('cash_a2')), 1, 'Transaksi pembalik tercatat');

select tests.as_user('ketua_a');
set local role authenticated;
select throws_ok($$ delete from public.cash_transactions where id = tests.id('cash_a1') $$, '42501', null, 'Ketua RT pun tidak bisa menghapus transaksi kas');
reset role;

select * from finish();
rollback;
