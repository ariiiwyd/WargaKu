-- =====================================================================
-- WargaKu · Migration 0021 · Tutup fungsi internal dari pengguna anonim
-- Supabase memberi hak EXECUTE fungsi di schema public ke anon secara
-- bawaan. Migration awal mencabutnya dari public & authenticated saja,
-- sehingga siapa pun yang memegang anon key (ada di bundel browser) bisa
-- memanggil lewat /rest/v1/rpc:
--   write_audit          → menulis audit log palsu ke RT mana pun
--   notify_user/household/roles → mengirim notifikasi (dan push ke HP) ke akun mana pun
--   next_document_number → menaikkan penomoran surat/permohonan (nomor loncat)
-- Fungsi bantu RLS (has_rt_role, is_rt_member, …) tidak berbahaya untuk anon
-- (auth.uid() kosong), tetapi ikut ditutup: anon tidak memakai fungsi apa pun.
-- Migration berikutnya: setiap fungsi baru → revoke … from public, anon.
-- =====================================================================

-- Hanya dipanggil dari trigger/RPC lain (SECURITY DEFINER), tidak oleh pengguna.
revoke all on function public.write_audit(uuid, text, text, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.notify_user(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_household(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.notify_roles(uuid, public.app_role[], text, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.next_document_number(uuid, text, text) from public, anon, authenticated;

-- Fungsi bantu RLS & baca: tetap untuk authenticated, tidak untuk anon.
revoke all on function public.has_rt_role(uuid, public.app_role[]) from public, anon;
revoke all on function public.is_rt_member(uuid) from public, anon;
revoke all on function public.my_household_ids() from public, anon;
revoke all on function public.my_resident_ids() from public, anon;
revoke all on function public.public_cash_summary(uuid) from public, anon;
revoke all on function public.member_names(uuid) from public, anon;
grant execute on function public.has_rt_role(uuid, public.app_role[]) to authenticated;
grant execute on function public.is_rt_member(uuid) to authenticated;
grant execute on function public.my_household_ids() to authenticated;
grant execute on function public.my_resident_ids() to authenticated;
grant execute on function public.public_cash_summary(uuid) to authenticated;
grant execute on function public.member_names(uuid) to authenticated;
