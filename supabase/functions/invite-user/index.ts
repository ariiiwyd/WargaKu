// Supabase Edge Function: invite-user
// Membuat/mengundang akun warga dan menautkannya ke data warga + role.
// Hanya Ketua RT aktif yang boleh memanggil. service_role HANYA dipakai di sini
// (server), tidak pernah dikirim ke browser.
//
// Dua cara masuk:
// - email    → warga menerima email "Atur kata sandi" (seperti sebelumnya)
// - username → untuk warga tanpa email. Akun disimpan dengan alamat internal
//   <username>@akun.wargaku.invalid (domain .invalid tidak pernah menerima email),
//   kata sandi awal dibuat di sini dan dikembalikan SEKALI ke Ketua RT, dan warga
//   wajib menggantinya saat pertama masuk (user_metadata.must_change_password).
// Aksi kedua, { action: 'reset_password', userId }, membuat kata sandi awal baru
// untuk akun username (akun email memakai "Lupa kata sandi").
//
// Deploy:  supabase functions deploy invite-user
// Secret:  SITE_URL (mis. https://wargaku.vercel.app) — dipakai untuk tautan undangan.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Sama dengan USERNAME_DOMAIN di src/lib/accounts.ts. */
const USERNAME_DOMAIN = 'akun.wargaku.invalid';
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/;

/** Kata sandi awal 12 karakter (huruf + angka, tanpa karakter yang mirip seperti 0/O, 1/l). */
function tempPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  for (;;) {
    const p = Array.from({ length: 12 }, () => pick(all)).join('');
    if (/[a-z]/.test(p) && /\d/.test(p)) return `${p.slice(0, 4)}-${p.slice(4, 8)}-${p.slice(8)}`;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Metode tidak diizinkan' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const site = Deno.env.get('SITE_URL') ?? new URL(req.headers.get('origin') ?? url).origin;

  // 1. Identitas pemanggil dari JWT-nya sendiri
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: who } = await caller.auth.getUser();
  if (!who.user) return json({ error: 'Sesi tidak valid' }, 401);

  let body: { action?: string; residentId?: string; email?: string; username?: string; role?: string; userId?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Format permintaan tidak valid' }, 400);
  }
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const isKetua = async (neighborhoodId: string) => {
    const { data: me } = await admin.from('user_memberships').select('role, is_active').eq('user_id', who.user!.id).eq('neighborhood_id', neighborhoodId).maybeSingle();
    return !!me && me.is_active && me.role === 'ketua_rt';
  };

  // ---------- Atur ulang kata sandi akun username ----------
  if (body.action === 'reset_password') {
    if (!body.userId) return json({ error: 'Pilih akun' }, 400);
    if (body.userId === who.user.id) return json({ error: 'Ganti kata sandi Anda sendiri lewat Pengaturan' }, 400);
    const { data: target } = await admin.from('user_memberships').select('neighborhood_id').eq('user_id', body.userId).maybeSingle();
    if (!target) return json({ error: 'Akun tidak ditemukan' }, 404);
    if (!(await isKetua(target.neighborhood_id))) return json({ error: 'Hanya Ketua RT yang dapat mengatur ulang kata sandi' }, 403);
    const { data: u, error: gErr } = await admin.auth.admin.getUserById(body.userId);
    if (gErr || !u.user) return json({ error: 'Akun tidak ditemukan' }, 404);
    if (!u.user.email?.endsWith(`@${USERNAME_DOMAIN}`)) return json({ error: 'Akun email mengatur ulang sendiri lewat "Lupa kata sandi" di halaman masuk' }, 400);
    const password = tempPassword();
    const { error: uErr } = await admin.auth.admin.updateUserById(body.userId, {
      password,
      user_metadata: { ...u.user.user_metadata, must_change_password: true },
    });
    if (uErr) return json({ error: uErr.message }, 400);
    await admin.from('audit_logs').insert({
      neighborhood_id: target.neighborhood_id, user_id: who.user.id, action: 'reset_password', table_name: 'user_memberships',
      record_id: body.userId, new_data: { username: u.user.email.split('@')[0] },
    });
    return json({ userId: body.userId, tempPassword: password });
  }

  // ---------- Buat akun ----------
  const username = (body.username ?? '').trim().toLowerCase();
  const byUsername = !!username;
  const email = byUsername ? `${username}@${USERNAME_DOMAIN}` : (body.email ?? '').trim().toLowerCase();
  const role = body.role ?? 'warga';
  if (!body.residentId) return json({ error: 'Pilih warga' }, 400);
  if (byUsername && !USERNAME_RE.test(username)) return json({ error: 'Username 3–30 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung, diawali dan diakhiri huruf/angka' }, 400);
  if (!byUsername && (!/^\S+@\S+\.\S+$/.test(email) || email.endsWith(`@${USERNAME_DOMAIN}`))) return json({ error: 'Format email tidak valid' }, 400);
  if (!['sekretaris', 'bendahara', 'pengurus', 'warga'].includes(role)) return json({ error: 'Role tidak valid' }, 400);

  // 2. Data warga + pastikan pemanggil Ketua RT di RT yang sama
  const { data: resident, error: rErr } = await admin.from('residents').select('id, neighborhood_id, full_name, phone, user_id').eq('id', body.residentId).single();
  if (rErr && rErr.code !== 'PGRST116') {
    // Bukan "tidak ada baris": database menolak permintaan (kunci, izin, kolom). Tampilkan penyebabnya.
    console.error('invite-user: gagal membaca residents', rErr);
    return json({ error: `Gagal membaca data warga: ${rErr.message}` }, 500);
  }
  if (!resident) {
    // Kunci service role selalu melihat semua baris. Bila tabel tampak kosong, kunci yang terpasang bukan service role.
    const { count } = await admin.from('residents').select('id', { count: 'exact', head: true });
    if (!count) {
      console.error('invite-user: tabel residents tampak kosong untuk kunci server');
      return json({ error: 'Fungsi tidak dapat membaca data warga: kunci server (SUPABASE_SERVICE_ROLE_KEY) tidak memberi akses penuh.' }, 500);
    }
    return json({ error: 'Warga tidak ditemukan' }, 404);
  }
  if (resident.user_id) return json({ error: 'Warga ini sudah memiliki akun' }, 409);

  if (!(await isKetua(resident.neighborhood_id))) return json({ error: 'Hanya Ketua RT yang dapat membuat akun' }, 403);

  // 3. Buat akun (profil dibuat otomatis oleh trigger handle_new_user).
  // Catatan: tautan bertipe "invite" ditolak (otp_expired) di project ini, sedangkan tautan
  // recovery berjalan normal, jadi akun dibuat dulu lalu dikirimi email "Atur kata sandi".
  const password = byUsername ? tempPassword() : undefined;
  const { data: created, error: cErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: resident.full_name, phone: resident.phone, ...(byUsername ? { username, must_change_password: true } : {}) },
  });
  if (cErr || !created.user) {
    const taken = /already been registered|already exists/i.test(cErr?.message ?? '');
    const what = byUsername ? 'Username' : 'Email';
    return json({ error: taken ? `${what} ini sudah dipakai akun lain` : cErr?.message ?? 'Gagal membuat akun' }, taken ? 409 : 400);
  }
  const uid = created.user.id;

  await admin.from('profiles').upsert({ id: uid, full_name: resident.full_name, email, phone: resident.phone }, { onConflict: 'id' });
  const { error: mErr } = await admin.from('user_memberships').insert({ neighborhood_id: resident.neighborhood_id, user_id: uid, role, resident_id: resident.id });
  if (mErr) return json({ error: mErr.message }, 400);
  await admin.from('residents').update({ user_id: uid }).eq('id', resident.id);
  await admin.from('audit_logs').insert({
    neighborhood_id: resident.neighborhood_id, user_id: who.user.id, action: 'invite_user', table_name: 'user_memberships',
    record_id: uid, new_data: { role, resident: resident.full_name, login: byUsername ? 'username' : 'email' },
  });

  // Akun username: tidak ada email yang dikirim; kata sandi awal diberikan langsung oleh Ketua RT.
  if (byUsername) return json({ userId: uid, username, tempPassword: password, emailSent: false, emailError: null });

  // 4. Kirim email "Atur kata sandi" (template recovery). Bila gagal (mis. batas kirim email),
  //    akun tetap jadi dan warga bisa memakai "Lupa kata sandi" di halaman masuk.
  //    Memakai klien admin: permintaan dengan anon key ditolak saat CAPTCHA Supabase Auth aktif.
  const { error: eErr } = await admin.auth.resetPasswordForEmail(email, { redirectTo: `${site}/atur-sandi` });

  return json({ userId: uid, emailSent: !eErr, emailError: eErr ? (eErr.status === 429 ? 'Batas kirim email tercapai. Minta warga memakai "Lupa kata sandi" nanti.' : eErr.message) : null });
});
