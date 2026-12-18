-- =====================================================================
-- WargaKu · Migration 0018 · Notifikasi push ke HP (Web Push)
-- Setiap baris baru di public.notifications juga dikirim sebagai push ke
-- perangkat yang sudah mengaktifkan notifikasi. Pengiriman dilakukan Edge
-- Function `send-push` (memegang kunci VAPID); database hanya memanggilnya
-- lewat pg_net secara asinkron, jadi transaksi tidak pernah menunggu atau
-- gagal karena push.
--
-- Push baru aktif setelah dua rahasia Vault diisi (lihat README):
--   push_function_url   = https://<ref>.supabase.co/functions/v1/send-push
--   push_webhook_secret = string acak yang sama dengan secret PUSH_WEBHOOK_SECRET
-- Selama belum diisi, notifikasi di aplikasi tetap berjalan seperti biasa.
-- =====================================================================

create extension if not exists pg_net;

-- ---------- Langganan push per perangkat -------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists idx_push_subscriptions_user on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;
-- Pengguna hanya melihat perangkatnya sendiri; tulis lewat RPC di bawah.
create policy "read own push subscriptions" on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete on public.push_subscriptions from authenticated, anon;

-- Simpan/alihkan langganan perangkat ini ke akun yang sedang masuk.
-- Endpoint yang sama di HP bersama otomatis berpindah ke akun terakhir.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Sesi tidak valid' using errcode = '42501'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' then raise exception 'Alamat langganan tidak valid'; end if;
  if (select count(*) from public.push_subscriptions where user_id = v_uid and endpoint <> p_endpoint) >= 10 then
    -- Batasi 10 perangkat per akun: buang yang paling lama tidak dipakai.
    delete from public.push_subscriptions where id = (
      select id from public.push_subscriptions where user_id = v_uid
       order by coalesce(last_used_at, created_at) limit 1);
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now(), last_used_at = null;
end $$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- ---------- Pemicu: kirim push untuk notifikasi baru -------------------
-- Satu panggilan per pernyataan INSERT (notify_roles bisa menyisipkan banyak baris).
create or replace function public.dispatch_push()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_ids uuid[];
begin
  select array_agg(n.id) into v_ids
    from new_rows n
   where exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id);
  if v_ids is null then return null; end if;

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_function_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_webhook_secret';
  if v_url is null or v_secret is null then return null; end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('ids', to_jsonb(v_ids)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 10000
  );
  return null;
exception when others then
  -- Push hanya pelengkap: jangan pernah menggagalkan notifikasi di aplikasi.
  raise warning 'dispatch_push: %', sqlerrm;
  return null;
end $$;
revoke all on function public.dispatch_push() from public, anon, authenticated;

drop trigger if exists trg_notifications_push on public.notifications;
create trigger trg_notifications_push after insert on public.notifications
  referencing new table as new_rows
  for each statement execute function public.dispatch_push();
