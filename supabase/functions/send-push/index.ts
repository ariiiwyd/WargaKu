// Supabase Edge Function: send-push
// Mengirim notifikasi push (Web Push/VAPID) ke HP warga.
//   GET                               → kunci publik VAPID (dipakai browser saat berlangganan)
//   POST {ids} + header x-push-secret → dipanggil database (trigger notifications) untuk notifikasi baru
//   POST {test:true} + JWT pengguna   → kirim notifikasi percobaan ke perangkat pemanggil sendiri
//
// Deploy:  supabase functions deploy send-push --no-verify-jwt
// Secret:  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:… atau https://…), PUSH_WEBHOOK_SECRET
// Kunci privat VAPID & service_role hanya ada di sini (server), tidak pernah dikirim ke browser.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Halaman yang dibuka saat notifikasi diketuk. */
const PAGE: Record<string, string> = {
  letter: '/surat',
  complaint: '/pengaduan',
  invoice: '/iuran',
  payment: '/iuran',
  announcement: '/pengumuman',
  activity: '/kegiatan',
  security: '/keamanan',
};

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };
type Message = { title: string; body: string; url: string; tag: string };

/** Samakan panjang dua string sebelum dibandingkan agar waktu tidak membocorkan isi. */
function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const subject = Deno.env.get('VAPID_SUBJECT') ?? '';
  if (!publicKey || !privateKey || !subject) return json({ error: 'Notifikasi push belum disiapkan' }, 503);

  if (req.method === 'GET') return json({ publicKey });
  if (req.method !== 'POST') return json({ error: 'Metode tidak diizinkan' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  webpush.setVapidDetails(subject, publicKey, privateKey);

  let body: { ids?: unknown; test?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Format permintaan tidak valid' }, 400);
  }

  // ---- Daftar pesan per pengguna
  const byUser = new Map<string, Message[]>();
  const hook = req.headers.get('x-push-secret') ?? '';
  if (hook) {
    if (!safeEqual(hook, Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '')) return json({ error: 'Tidak berwenang' }, 401);
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 1000) : [];
    if (!ids.length) return json({ sent: 0 });
    const { data: rows, error } = await admin.from('notifications').select('id, user_id, title, message, type, read_at').in('id', ids);
    if (error) return json({ error: 'Gagal membaca notifikasi' }, 500);
    for (const n of rows ?? []) {
      if (n.read_at) continue;
      const list = byUser.get(n.user_id) ?? [];
      list.push({ title: n.title, body: n.message, url: PAGE[n.type ?? ''] ?? '/notifikasi', tag: n.id });
      byUser.set(n.user_id, list);
    }
  } else if (body.test) {
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: who } = await caller.auth.getUser();
    if (!who.user) return json({ error: 'Sesi tidak valid' }, 401);
    byUser.set(who.user.id, [{ title: 'Notifikasi WargaKu aktif', body: 'Pemberitahuan tagihan, surat, dan pengumuman akan muncul seperti ini.', url: '/notifikasi', tag: 'test' }]);
  } else {
    return json({ error: 'Tidak berwenang' }, 401);
  }
  if (!byUser.size) return json({ sent: 0 });

  // ---- Perangkat tujuan
  const { data: subs, error: sErr } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', [...byUser.keys()]);
  if (sErr) return json({ error: 'Gagal membaca perangkat' }, 500);
  if (!subs?.length) return json({ sent: 0, devices: 0 });

  const gone: string[] = [];
  const used: string[] = [];
  let sent = 0;
  await Promise.all((subs as Sub[]).map(async (s) => {
    for (const m of byUser.get(s.user_id) ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(m), { TTL: 60 * 60 * 24, urgency: 'normal' });
        sent++;
        used.push(s.id);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        // 404/410: langganan sudah dicabut browser → hapus. 401/403: kunci VAPID berganti → langganan lama tak berlaku.
        if (code === 404 || code === 410 || code === 401 || code === 403) {
          gone.push(s.id);
          break;
        }
        console.error('push gagal', code ?? (e as Error).message);
      }
    }
  }));
  if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone);
  if (used.length) await admin.from('push_subscriptions').update({ last_used_at: new Date().toISOString() }).in('id', [...new Set(used)]);
  return json({ sent, devices: subs.length, removed: gone.length });
});
