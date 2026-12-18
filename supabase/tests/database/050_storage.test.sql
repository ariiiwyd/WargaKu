-- Uji RLS · 050 · Berkas privat: lampiran surat, foto profil, kop surat
begin;
select plan(14);
select tests.seed();

-- ---------- Ketua RT melihat berkas RT-nya (sebelum ada unggahan baru) ----
select tests.as_user('ketua_a');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'avatars'), 2, 'Ketua RT melihat foto anggota RT-nya');
select is((select count(*)::int from storage.objects where bucket_id = 'letter-attachments'), 2, 'Ketua RT melihat semua lampiran surat RT-nya');
reset role;

-- ---------- Lampiran surat ------------------------------------------
select tests.as_user('warga_a1');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'letter-attachments'), 1, 'Warga hanya melihat lampiran surat keluarganya');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('letter-attachments', tests.id('rt_a') || '/' || tests.id('letter_a1') || '/' || gen_random_uuid() || '.jpg') $$,
  'Warga bisa melampirkan berkas ke permohonannya');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('letter-attachments', tests.id('rt_a') || '/' || tests.id('letter_a2') || '/' || gen_random_uuid() || '.jpg') $$,
  '42501', null, 'Warga tidak bisa melampirkan berkas ke permohonan keluarga lain');
reset role;


select tests.as_user('ketua_b');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'letter-attachments'), 0, 'Ketua RT lain tidak melihat lampiran surat RT A');
reset role;

-- ---------- Foto profil -------------------------------------------
select tests.as_user('warga_a1');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'avatars'), 1, 'Warga hanya melihat foto profilnya sendiri');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('avatars', tests.id('warga_a1') || '/' || gen_random_uuid() || '.jpg') $$,
  'Warga bisa mengunggah foto ke foldernya sendiri');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('avatars', tests.id('warga_a2') || '/' || gen_random_uuid() || '.jpg') $$,
  '42501', null, 'Warga tidak bisa mengunggah foto ke folder akun lain');
select is(tests.rows($$ delete from storage.objects where bucket_id = 'avatars' and name like tests.id('warga_a2') || '/%' $$), 0, 'Warga tidak bisa menghapus foto akun lain');
reset role;


select tests.as_user('ketua_b');
set local role authenticated;
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name not like tests.id('ketua_b') || '/%'), 0, 'Ketua RT lain tidak melihat foto anggota RT A');
reset role;

-- ---------- Kop surat ---------------------------------------------
select tests.as_user('sekretaris_a');
set local role authenticated;
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('letterheads', tests.id('rt_a') || '/' || gen_random_uuid() || '.png') $$,
  '42501', null, 'Hanya Ketua RT yang bisa mengunggah kop surat');
reset role;
select tests.as_user('ketua_a');
set local role authenticated;
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('letterheads', tests.id('rt_a') || '/' || gen_random_uuid() || '.png') $$,
  'Ketua RT bisa mengunggah kop surat RT-nya');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('letterheads', tests.id('rt_b') || '/' || gen_random_uuid() || '.png') $$,
  '42501', null, 'Ketua RT tidak bisa mengunggah kop untuk RT lain');
reset role;

select * from finish();
rollback;
