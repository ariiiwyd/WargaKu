-- Uji RLS · 060 · Fitur baru: notifikasi HP, foto profil, jenis surat,
-- pengingat tunggakan, dan impor warga
begin;
select plan(19);
select tests.seed();

-- ---------- Notifikasi HP --------------------------------------------
-- Perangkat bersama: warga A2 mengaktifkan notifikasi di HP yang tadinya milik A1.
select tests.as_user('warga_a2');
set local role authenticated;
select lives_ok($$ select public.save_push_subscription('https://push.contoh.test/a1', 'k9', 'x9', 'uji') $$, 'Perangkat bisa dipindahkan ke akun yang sedang masuk');
select is(tests.rows($$ select public.delete_push_subscription('https://push.contoh.test/lain') $$), 1, 'Menghapus perangkat yang tidak ada tidak galat');
reset role;
select is((select user_id from public.push_subscriptions where endpoint = 'https://push.contoh.test/a1'), tests.id('warga_a2'), 'Perangkat kini milik akun yang terakhir mengaktifkan');

select tests.as_user('warga_a1');
set local role authenticated;
select is((select count(*)::int from public.push_subscriptions), 0, 'Akun sebelumnya tidak lagi melihat perangkat itu');
select lives_ok($$ select public.delete_push_subscription('https://push.contoh.test/a2') $$, 'Menghapus perangkat orang lain tidak galat…');
reset role;
select is((select count(*)::int from public.push_subscriptions where endpoint = 'https://push.contoh.test/a2'), 1, '…tetapi perangkat itu tetap ada');
select tests.as_user('warga_a1');
set local role authenticated;
select throws_ok($$ insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (tests.id('warga_a2'), 'https://x.test', 'a', 'b') $$,
  '42501', null, 'Tabel perangkat tidak bisa ditulis langsung (hanya lewat fungsi)');
reset role;

-- Pemicu push: tanpa rahasia Vault tidak ada panggilan; dengan rahasia, satu panggilan per INSERT.
delete from net.http_request_queue;
insert into public.notifications (neighborhood_id, user_id, title, message, type) values (tests.id('rt_a'), tests.id('warga_a2'), 'Uji', 'Uji', 'system');
select is((select count(*)::int from net.http_request_queue), 0, 'Tanpa rahasia Vault, push tidak dikirim');
insert into vault.secrets (name, secret) values ('push_function_url', 'https://fungsi.contoh.test/send-push'), ('push_webhook_secret', 'rahasia-uji');
insert into public.notifications (neighborhood_id, user_id, title, message, type) values
  (tests.id('rt_a'), tests.id('warga_a2'), 'Uji 1', 'Uji', 'system'),
  (tests.id('rt_a'), tests.id('ketua_a'), 'Uji 2', 'Uji', 'system');
select is((select count(*)::int from net.http_request_queue), 1, 'Satu INSERT banyak notifikasi = satu panggilan push');
select is((select jsonb_array_length(body -> 'ids') from net.http_request_queue), 1, 'Hanya notifikasi untuk akun yang punya perangkat yang dikirim');
select is((select headers ->> 'x-push-secret' from net.http_request_queue), 'rahasia-uji', 'Panggilan push membawa rahasia webhook');

-- ---------- Foto profil ----------------------------------------------
select tests.as_user('warga_a2');
set local role authenticated;
select throws_ok($$ update public.profiles set avatar_url = 'https://situs-luar.test/foto.jpg' where id = tests.id('warga_a2') $$, '23514', null, 'Foto profil tidak bisa berupa alamat web luar');
select throws_ok($sql$ update public.profiles set avatar_url = tests.id('warga_a1') || '/' || gen_random_uuid() || '.jpg' where id = tests.id('warga_a2') $sql$, '23514', null, 'Foto profil tidak bisa menunjuk folder akun lain');
reset role;

-- ---------- Jenis & isi surat ----------------------------------------
select tests.as_user('sekretaris_a');
set local role authenticated;
select lives_ok($$ insert into public.letter_templates (neighborhood_id, letter_type_id, body) values (tests.id('rt_a'), tests.id('lt_a'), 'Yang bertanda tangan di bawah ini menerangkan bahwa {nama} benar warga kami.') $$, 'Sekretaris bisa menyimpan isi surat versi baru');
select throws_ok($$ update public.letter_templates set body = 'Ditimpa' $$, '42501', null, 'Isi surat lama tidak bisa ditimpa (riwayat terjaga)');
reset role;
select is((select count(*)::int from public.letter_templates where letter_type_id = tests.id('lt_a') and is_active), 1, 'Hanya satu versi isi surat yang aktif');

-- ---------- Pengingat tunggakan ----------------------------------------
select tests.as_user('bendahara_a');
set local role authenticated;
select is((select sent from public.send_dues_reminders(array[tests.id('kk_a1')], 'app')), true, 'Bendahara mengirim pengingat untuk tagihan lewat jatuh tempo');
select is((select reason from public.send_dues_reminders(array[tests.id('kk_a1')], 'app')), 'Sudah diingatkan dalam 3 hari terakhir', 'Pengingat aplikasi tidak bisa diulang dalam 3 hari');
reset role;

-- ---------- Impor warga ----------------------------------------------
select tests.as_user('sekretaris_a');
set local role authenticated;
select results_eq(
  $$ select result from public.import_residents(tests.id('rt_a'), '[
       {"row":2,"house_number":"A-9","address":"Jl. A No. 9","family_card_number":"3671010101019999","nik":"3671011201809999","full_name":"Warga Baru","gender":"L","family_relationship":"Kepala Keluarga"},
       {"row":3,"house_number":"A-1","nik":"3671011201800001","full_name":"Warga A1","gender":"L"}
     ]') order by row_no $$,
  array['created', 'skipped'],
  'Impor membuat warga baru dan melewati NIK yang sudah terdaftar');
reset role;

select * from finish();
rollback;
