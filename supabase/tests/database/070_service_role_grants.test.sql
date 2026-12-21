-- Uji · 070 · Hak tabel service_role untuk Edge Function invite-user & send-push
begin;
select plan(12);
select tests.seed();

-- invite-user
select ok(has_table_privilege('service_role', 'public.residents', 'select'), 'service_role membaca warga');
select ok(has_table_privilege('service_role', 'public.residents', 'update'), 'service_role menautkan akun ke warga');
select ok(has_table_privilege('service_role', 'public.user_memberships', 'select,insert'), 'service_role membaca & menambah keanggotaan');
select ok(has_table_privilege('service_role', 'public.profiles', 'select,insert,update'), 'service_role membuat/memperbarui profil (upsert)');
select ok(has_table_privilege('service_role', 'public.audit_logs', 'insert'), 'service_role menulis audit log');

-- send-push
select ok(has_table_privilege('service_role', 'public.notifications', 'select'), 'service_role membaca notifikasi');
select ok(has_table_privilege('service_role', 'public.push_subscriptions', 'select,update,delete'), 'service_role mengelola perangkat push');

-- Seperlunya saja
select ok(not has_table_privilege('service_role', 'public.residents', 'delete'), 'service_role tidak bisa menghapus warga');
select ok(not has_table_privilege('service_role', 'public.cash_transactions', 'select'), 'service_role tidak menyentuh buku kas');

-- Alur invite-user sungguhan sebagai service_role (melewati RLS)
-- Simpan id dulu: service_role tidak punya akses ke schema tests.
select set_config('uji.warga', tests.id('res_a1')::text, true), set_config('uji.rt', tests.id('rt_a')::text, true);
set local role service_role;
select is((select count(*)::int from public.residents where id = current_setting('uji.warga')::uuid), 1, 'Fungsi server menemukan warga');
select lives_ok($$ update public.residents set phone = phone where id = current_setting('uji.warga')::uuid $$, 'Fungsi server dapat memperbarui warga');
select lives_ok($$ insert into public.audit_logs (neighborhood_id, action, table_name) values (current_setting('uji.rt')::uuid, 'invite_user', 'user_memberships') $$, 'Fungsi server dapat menulis audit log');
reset role;

select * from finish();
rollback;
