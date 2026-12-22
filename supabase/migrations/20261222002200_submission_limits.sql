-- =====================================================================
-- WargaKu · Migration 0022 · Batas kiriman per akun (anti-spam)
-- Halaman masuk dijaga CAPTCHA, tetapi akun yang dibajak masih bisa
-- dipakai skrip untuk membanjiri pengurus: tiap kiriman warga membuat
-- notifikasi dan push ke HP. Batas di bawah longgar untuk pemakaian wajar.
--
--   tabel               per jam   per hari
--   letter_requests        5         15
--   complaints             5         15
--   security_incidents     5         15
--   dues_payments         30         60
--   berkas (semua bucket) 100 per jam
-- Pengurus aktif (selain role warga): 5x lipat untuk tabel di atas.
-- =====================================================================

-- Argumen trigger: kolom pemilik, batas per jam, batas per hari.
create or replace function public.limit_submissions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_times int := 1;
  v_hour int;
  v_day int;
begin
  -- Tanpa pengguna (seed, pemulihan cadangan, fungsi server): tidak dibatasi.
  if v_uid is null then return new; end if;

  -- Pengirim & waktu ditetapkan server, agar batas tidak bisa diakali dengan
  -- mengisi tanggal lama atau nama orang lain.
  new.created_at := now();
  new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], v_uid));

  -- Kiriman bersamaan dari akun yang sama diproses bergantian.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || v_uid::text, 0));

  if public.has_rt_role(new.neighborhood_id, array['ketua_rt','sekretaris','bendahara','pengurus']::public.app_role[]) then
    v_times := 5;
  end if;

  execute format(
    'select count(*) filter (where created_at > now() - interval ''1 hour''), count(*)
       from public.%I where %I = $1 and created_at > now() - interval ''1 day''',
    tg_table_name, tg_argv[0]) into v_hour, v_day using v_uid;

  if v_hour >= tg_argv[1]::int * v_times then
    raise exception 'Terlalu banyak kiriman dalam satu jam. Tunggu sebentar lalu coba lagi.';
  end if;
  if v_day >= tg_argv[2]::int * v_times then
    raise exception 'Batas kiriman hari ini sudah tercapai. Coba lagi besok atau hubungi pengurus RT.';
  end if;
  return new;
end $$;
revoke all on function public.limit_submissions() from public, anon, authenticated;

-- Nama berawalan "a_" agar berjalan sebelum trigger lain (urut abjad).
create trigger a_limit_letters before insert on public.letter_requests
  for each row execute function public.limit_submissions('created_by', '5', '15');
create trigger a_limit_complaints before insert on public.complaints
  for each row execute function public.limit_submissions('created_by', '5', '15');
create trigger a_limit_incidents before insert on public.security_incidents
  for each row execute function public.limit_submissions('reported_by', '5', '15');
create trigger a_limit_payments before insert on public.dues_payments
  for each row execute function public.limit_submissions('payer_user_id', '30', '60');

create index if not exists idx_letters_sender_time on public.letter_requests(created_by, created_at);
create index if not exists idx_complaints_sender_time on public.complaints(created_by, created_at);
create index if not exists idx_incidents_sender_time on public.security_incidents(reported_by, created_at);
create index if not exists idx_payments_sender_time on public.dues_payments(payer_user_id, created_at);

-- ---------- Berkas ----------------------------------------------------
-- Kebijakan RESTRICTIVE: ditambahkan di atas semua kebijakan unggah yang ada.
create or replace function public.upload_allowed()
returns boolean language sql volatile security definer set search_path = '' as $$
  select count(*) < 100 from storage.objects
   where owner = (select auth.uid()) and created_at > now() - interval '1 hour';
$$;
revoke all on function public.upload_allowed() from public, anon;
grant execute on function public.upload_allowed() to authenticated;

create policy "upload rate limit" on storage.objects as restrictive for insert to authenticated
  with check (public.upload_allowed());
