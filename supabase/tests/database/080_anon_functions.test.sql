-- Uji · 080 · Pengguna anonim tidak bisa memanggil fungsi apa pun di schema public
begin;
select plan(8);
select tests.seed();

-- Tidak ada satu pun fungsi biasa di public yang bisa dijalankan anon.
select is(
  (select coalesce(string_agg(p.proname, ', ' order by p.proname), '')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
      and p.proname <> 'storage_request'
      and has_function_privilege('anon', p.oid, 'execute')),
  '', 'Tidak ada fungsi public yang bisa dijalankan anon');

-- Contoh serangan nyata ditolak.
select set_config('uji.rt', tests.id('rt_a')::text, true), set_config('uji.user', tests.id('warga_a1')::text, true);
set local role anon;
select throws_ok($$ select public.notify_user(current_setting('uji.rt')::uuid, current_setting('uji.user')::uuid, 'Palsu', 'Palsu', 'system', null) $$,
  '42501', null, 'Anonim tidak bisa mengirim notifikasi');
select throws_ok($$ select public.write_audit(current_setting('uji.rt')::uuid, 'palsu', 'residents', null, null, null) $$,
  '42501', null, 'Anonim tidak bisa menulis audit log');
select throws_ok($$ select public.next_document_number(current_setting('uji.rt')::uuid, 'request', '2026') $$,
  '42501', null, 'Anonim tidak bisa menaikkan nomor surat');
reset role;

-- Pengguna yang login juga tidak bisa memanggil fungsi internal langsung…
select tests.as_user('ketua_a');
set local role authenticated;
select throws_ok($$ select public.notify_user(current_setting('uji.rt')::uuid, current_setting('uji.user')::uuid, 'Palsu', 'Palsu', 'system', null) $$,
  '42501', null, 'Ketua RT pun tidak bisa memanggil notify_user langsung');
-- …tetapi fungsi bantu RLS tetap berjalan.
select ok(public.is_rt_member(current_setting('uji.rt')::uuid), 'is_rt_member tetap bisa dipakai pengguna login');
select ok((select count(*) from public.member_names(current_setting('uji.rt')::uuid)) > 0, 'member_names tetap bisa dipakai pengguna login');
select lives_ok($$ select * from public.public_cash_summary(current_setting('uji.rt')::uuid) $$, 'Ringkasan kas tetap bisa dibaca anggota');
reset role;

select * from finish();
rollback;
