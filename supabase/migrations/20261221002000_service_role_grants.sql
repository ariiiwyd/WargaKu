-- =====================================================================
-- WargaKu · Migration 0020 · Hak tabel untuk Edge Function (service_role)
-- Project Supabase baru tidak otomatis memberi hak tabel ke service_role,
-- dan migration 0006 hanya memberi hak ke authenticated. Akibatnya
-- invite-user gagal membaca residents ("permission denied") dan send-push
-- tidak bisa membaca notifikasi/perangkat. service_role melewati RLS, jadi
-- hak diberikan seperlunya: hanya tabel & aksi yang dipakai fungsi server.
-- Edge Function baru yang menyentuh tabel lain perlu grant di migration baru.
-- =====================================================================

grant usage on schema public to service_role;

-- invite-user: buat akun, tautkan ke warga & role, atur ulang kata sandi, audit.
grant select, update on public.residents to service_role;
grant select, insert on public.user_memberships to service_role;
grant select, insert, update on public.profiles to service_role;
grant insert on public.audit_logs to service_role;

-- send-push: baca notifikasi, kirim ke perangkat, bersihkan perangkat kedaluwarsa.
grant select on public.notifications to service_role;
grant select, update, delete on public.push_subscriptions to service_role;
