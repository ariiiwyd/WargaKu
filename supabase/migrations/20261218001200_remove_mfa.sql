-- =====================================================================
-- WargaKu · Migration 0012 · Hapus verifikasi 2 langkah (TOTP)
-- Membatalkan Migration 0011: masuk cukup dengan email + kata sandi.
--   1. hapus policy RESTRICTIVE "mfa gate" di setiap tabel public;
--   2. kembalikan helper has_rt_role / is_rt_member / my_household_ids
--      ke versi tanpa syarat aal2;
--   3. hapus fungsi mfa_required / mfa_satisfied / member_mfa_status.
-- Authenticator yang sudah terpasang di auth.mfa_factors tidak dipakai lagi
-- oleh aplikasi dan tidak memengaruhi akses data.
-- =====================================================================

-- ---------- 1. Cabut gerbang di setiap tabel ber-RLS --------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists "mfa gate" on public.%I', t);
  end loop;
end $$;

-- ---------- 2. Helper akses tanpa syarat verifikasi 2 langkah -----------
create or replace function public.has_rt_role(p_neighborhood_id uuid, p_roles public.app_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_memberships m
    join public.profiles p on p.id = m.user_id
    where m.neighborhood_id = p_neighborhood_id
      and m.user_id = (select auth.uid())
      and m.is_active and p.is_active
      and m.role = any(p_roles)
  );
$$;

create or replace function public.is_rt_member(p_neighborhood_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_memberships m
    join public.profiles p on p.id = m.user_id
    where m.neighborhood_id = p_neighborhood_id
      and m.user_id = (select auth.uid()) and m.is_active and p.is_active
  );
$$;

create or replace function public.my_household_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select r.household_id from public.residents r where r.user_id = (select auth.uid())
  union
  select r.household_id from public.user_memberships m
    join public.residents r on r.id = m.resident_id
    where m.user_id = (select auth.uid()) and m.is_active;
$$;

-- ---------- 3. Fungsi khusus verifikasi 2 langkah -----------------------
drop function if exists public.member_mfa_status(uuid);
drop function if exists public.mfa_satisfied();
drop function if exists public.mfa_required();
