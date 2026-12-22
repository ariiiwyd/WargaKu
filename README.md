# WargaKu

**Satu Aplikasi, Semua Urusan Warga.** — Smart Neighborhood Management System untuk satu RT.

Pusat pelayanan digital warga: data warga & keluarga, surat & layanan, kas & iuran, pengumuman, pengaduan, kegiatan, keamanan, dan laporan. Web responsif + PWA, tema Terang/Gelap/Sistem. Spesifikasi lengkap: [`WargaKu_PRD_Technical_Specification.md`](WargaKu_PRD_Technical_Specification.md).

Stack: React + Vite + TypeScript + Tailwind CSS, Supabase (PostgreSQL, Auth, Storage, Edge Functions, Realtime), Vercel.

## 1. Siapkan Supabase

1. Buat project di [supabase.com](https://supabase.com) (region terdekat, mis. Singapore).
2. **SQL Editor** → jalankan file berikut **berurutan**:
   | File | Isi |
   |---|---|
   | `supabase/migrations/20261126000100_core.sql` | Enum, seluruh tabel, composite FK lintas RT, unique & indeks |
   | `supabase/migrations/20261126000200_rls.sql` | Helper `has_rt_role`, RLS per tabel per operasi, view tanpa NIK/KK |
   | `supabase/migrations/20261126000300_rpc.sql` | Verifikasi pembayaran atomik, nomor surat, kas, pengumuman, role, audit trigger |
   | `supabase/migrations/20261126000400_storage.sql` | Bucket privat & policy Storage |
   | `supabase/migrations/20261126000500_production.sql` | Profil otomatis, nomor otomatis, notifikasi via trigger, validasi pembayaran, RPC tambahan |
   | `supabase/migrations/20261126000600_grants.sql` | Hak tabel eksplisit untuk Data API (project baru tidak memberi hak otomatis) |
   | `supabase/migrations/20261127000700_online_meeting.sql` | Rapat online (tautan Google Meet/Zoom), absensi online, notulen & rekaman |
   | `supabase/migrations/20261127000800_hardening.sql` | Cabut hak eksekusi fungsi trigger internal dari API (temuan Advisors) |
   | `supabase/migrations/20261127000900_patrol_management.sql` | Kelola regu ronda & pembuatan jadwal otomatis |
   | `supabase/migrations/20261127001000_houses.sql` | Rumah terpisah dari KK (satu rumah beberapa KK), iuran per rumah / per KK |
   | `supabase/seed.sql` | Identitas RT + data master (jenis surat, iuran, kategori kas & pengaduan) |

   Atau dengan Supabase CLI: `supabase link --project-ref <ref>` lalu `supabase db push`.
3. Ubah identitas RT di `seed.sql` (nama perumahan, nomor RT/RW, kelurahan, rekening) sebelum dijalankan, atau ubah nanti dari menu **Pengaturan → Identitas RT**.
4. **Authentication → URL Configuration**: isi *Site URL* dengan alamat aplikasi (mis. `https://wargaku.vercel.app`) dan tambahkan `https://<alamat>/atur-sandi` ke *Redirect URLs*.
5. **Authentication → Providers → Email**: matikan *Allow new users to sign up* (akun hanya dibuat lewat undangan pengurus).

## 2. Buat Ketua RT pertama

1. **Authentication → Users → Add user** → isi email & kata sandi Ketua RT (centang *Auto Confirm*).
2. SQL Editor (ganti `<user_id>` dengan UUID user tersebut):
   ```sql
   -- data warga Ketua RT
   insert into public.households (neighborhood_id, house_number, address)
   values ('00000000-0000-4000-8000-000000000001', 'A-01', 'Jl. Melati No. 1') returning id;
   insert into public.residents (neighborhood_id, household_id, full_name, family_relationship, user_id)
   values ('00000000-0000-4000-8000-000000000001', '<household_id>', 'Nama Ketua RT', 'Kepala Keluarga', '<user_id>') returning id;
   -- keanggotaan & role
   insert into public.user_memberships (neighborhood_id, user_id, role, resident_id)
   values ('00000000-0000-4000-8000-000000000001', '<user_id>', 'ketua_rt', '<resident_id>');
   ```
3. Masuk ke aplikasi sebagai Ketua RT. Data warga, akun pengurus/warga, iuran, dan lainnya dikelola dari aplikasi.

## 3. Edge Function undangan akun

Akun warga/pengurus dibuat dari menu **Pengguna → Buat akun warga**, yang memanggil Edge Function `invite-user` (memakai service role di server — tidak pernah di browser).

```bash
supabase functions deploy invite-user
supabase secrets set SITE_URL=https://wargaku.vercel.app
```

Fungsi membuat akun lalu mengirim email **"Atur kata sandi"** (tautan recovery). Warga membuka tautan → membuat kata sandi di halaman `/atur-sandi`. Tautan bertipe *invite* tidak dipakai karena ditolak server (`otp_expired`) pada project ini.

**Akun username (warga tanpa email).** Di form yang sama Ketua RT memilih *Cara masuk → Username*. Fungsi membuat akun dengan alamat internal `<username>@akun.wargaku.invalid` dan kata sandi awal acak (12 karakter, mis. `k7mq-3xpa-9rtd`) yang tampil **sekali** untuk diberikan langsung ke warga. Saat pertama masuk (cukup ketik username di kolom *Email atau username*) warga wajib membuat kata sandi sendiri. Warga username tidak bisa memakai *Lupa kata sandi*; Ketua RT menekan **Atur ulang sandi** di daftar akun untuk membuat kata sandi awal baru (aksi `reset_password` pada fungsi yang sama, tercatat di audit log). Setelah mengubah fungsi ini, deploy ulang: `supabase functions deploy invite-user`.

> **Hak tabel fungsi server.** Project Supabase baru tidak otomatis memberi hak tabel ke `service_role`. Tabel yang disentuh `invite-user` dan `send-push` diberi hak di migration `20261221002000_service_role_grants.sql`. Edge Function baru yang membaca/menulis tabel lain perlu `grant` di migration baru, atau akan gagal dengan "permission denied".

> **Email:** project ini memakai SMTP Brevo (diatur di dashboard Supabase → Authentication → SMTP Settings, bukan di `config.toml`, agar password tidak tersimpan di repo) dan template Indonesia `supabase/templates/recovery.html`. Pengirim bawaan Supabase hanya mengizinkan beberapa email per jam dan tidak mengizinkan template kustom.

### Notifikasi push ke HP

Setiap notifikasi di aplikasi (tagihan, surat, pengaduan, pengumuman, pengingat iuran) juga dikirim ke HP yang sudah menekan **Aktifkan notifikasi** (Pengaturan → Aplikasi, atau halaman Notifikasi). Alurnya: trigger `trg_notifications_push` (migration 0018) → `pg_net` → Edge Function `send-push` (memegang kunci VAPID) → layanan push browser.

Penyiapan sekali, setelah `npx supabase db push --remote`:

```bash
bash scripts/setup-push.sh
```

Skrip membuat kunci VAPID, menyimpan secret (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_WEBHOOK_SECRET`), men-deploy `send-push --no-verify-jwt`, lalu mencetak dua baris SQL Vault (`push_function_url`, `push_webhook_secret`) untuk ditempel di SQL Editor. Selama Vault belum diisi, notifikasi di aplikasi tetap berjalan tanpa push. Menjalankan ulang skrip mengganti kunci, jadi setiap HP perlu mengaktifkan notifikasi lagi.

- Android/desktop: Chrome, Edge, Firefox. iPhone/iPad: iOS 16.4+ dan hanya dari WargaKu yang dipasang di layar utama.
- Keluar manual melepas notifikasi di HP itu; keluar otomatis karena tidak aktif tidak.
- Isi push sama dengan notifikasi di aplikasi (tanpa NIK/No. KK) dan terenkripsi sampai ke HP.

### Anti-bot (Cloudflare Turnstile)

Halaman masuk dan *Lupa kata sandi* adalah satu-satunya pintu yang terbuka tanpa login. Keduanya dijaga CAPTCHA bawaan Supabase Auth dengan Turnstile (gratis). Token diperiksa di server, jadi bot yang memanggil API langsung juga ditolak. Selama kunci belum diisi, aplikasi berjalan tanpa pemeriksaan.

Aktifkan **sesuai urutan ini**. Bila langkah 4 dilakukan lebih dulu, tidak ada yang bisa masuk:

1. Cloudflare → **Turnstile → Add widget**: mode *Managed*, hostname `<alamat aplikasi>` dan `localhost`. Catat *Site Key* dan *Secret Key*.
2. Terapkan sisi server: `npx supabase functions deploy invite-user` (email undangan memakai klien admin agar tidak ikut terblokir) dan `npx supabase db push --remote`.
3. Vercel → Environment Variables: `VITE_TURNSTILE_SITE_KEY` = *Site Key*, lalu deploy ulang. Pastikan kotak pemeriksaan tampil di halaman masuk.
4. Supabase → **Authentication → Bot and Abuse Protection → Enable CAPTCHA protection**: pilih *Turnstile*, isi *Secret Key*, simpan. Secret Key hanya di sini, tidak di repo atau Vercel.
5. Uji masuk dari HP. Warga yang sudah masuk tidak terpengaruh; HP yang masih memuat versi lama perlu menutup dan membuka aplikasi lagi.

**Darurat** (Turnstile bermasalah, warga tidak bisa masuk): matikan *Enable CAPTCHA protection* di langkah 4; berlaku langsung tanpa deploy.

Lapisan kedua ada di database (migration 0022): batas kiriman per akun untuk akun yang dibajak, yaitu 5 per jam/15 per hari untuk surat, pengaduan, dan laporan kejadian; 30/60 untuk pembayaran (pengurus 5x lipat); serta 100 berkas per jam.

## 4. Jalankan & deploy aplikasi

```bash
cp .env.example .env      # isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (Project Settings → API)
npm install
npm run dev               # http://localhost:5173
npm run build             # type-check + build produksi + service worker
```

**Vercel:** import repo, framework *Vite*, tambahkan environment variable `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`. Jangan pernah memasukkan `service_role` key ke frontend. File `vercel.json` sudah mengatur rewrite SPA.

Tanpa `.env`, aplikasi menampilkan halaman masuk dengan pemberitahuan bahwa server belum dikonfigurasi.

## Struktur

```
src/
  app/          router, permissions (matriks akses PRD §2.1), navigasi per role
  components/   ui (Button, Badge, Tabs, Sheet…), layouts, charts
  modules/      auth, dashboard, residents, households, letters, dues, announcements,
                complaints, activities, security, reports, users, settings, notifications
  motion/       lapisan animasi GSAP
  services/     loader (memuat data RT dari Supabase), export Excel, PDF surat
  stores/       auth (sesi Supabase), db (data + aksi ke Supabase), ui (tema)
supabase/       migrations, seed.sql, functions/invite-user & send-push, config.toml
```

## Uji RLS & aturan database

Setiap perubahan migration diuji terhadap aturan akses per peran (114 uji pgTAP di `supabase/tests/database/`):

- `010` isolasi antar-RT, akun tanpa RT, pengguna anonim
- `020` warga hanya melihat & mengubah data keluarganya (NIK, KK, surat, tagihan, notifikasi)
- `030` batas wewenang Sekretaris, Bendahara, Pengurus, Ketua RT
- `040` pembayaran iuran atomik, buku kas tidak bisa diubah/dihapus
- `050` berkas privat: lampiran surat, foto profil, kop surat
- `060` notifikasi HP, foto profil, isi surat berversi, pengingat tunggakan, impor warga

Jalankan tanpa Docker (PGlite, Postgres 17 di Node, dengan tiruan schema Supabase di `scripts/db-test/supabase-shim.sql`):

```bash
npm run test:db
```

GitHub Actions (`.github/workflows/db-tests.yml`) menjalankannya otomatis saat migration atau uji berubah. File uji yang sama berformat pgTAP standar, jadi bisa juga dijalankan di Supabase lokal ber-Docker dengan `npx supabase start` lalu `npx supabase test db`.

Saat menambah tabel, kebijakan, atau RPC baru, tambahkan ujinya di file yang sesuai (data contoh ada di `tests.seed()` pada `000_setup.test.sql`).

## Cadangan & pemulihan

Paket gratis Supabase tidak menyediakan cadangan yang bisa diunduh, jadi WargaKu mencadangkan dirinya sendiri lewat GitHub Actions (`.github/workflows/backup.yml`):

| Jadwal | Isi | Nama artifact |
|---|---|---|
| Setiap hari 02.00 WIB | Database: akun, warga, KK, surat, iuran, kas, pengaduan, log audit | `wargaku-<tanggal>-database` |
| Setiap Minggu 02.30 WIB | Database + semua berkas Storage (foto, bukti bayar, lampiran, kop surat) | `wargaku-<tanggal>-lengkap` |

Artifact disimpan 35 hari. **Repo ini publik**, jadi setiap cadangan dienkripsi (AES-256-GCM, kunci diturunkan dari kata sandi cadangan dengan scrypt) sebelum diunggah. Log workflow hanya berisi jumlah dan ukuran, tanpa isi data.

**Menyiapkan (sekali):**

1. Pasang GitHub CLI dan login (`gh auth login`), lalu pastikan project sudah di-link (`npx supabase link`).
2. Jalankan sendiri di terminal:

   ```bash
   bash scripts/backup/setup-backup.sh
   ```

   Skrip menanyakan connection string *Session pooler* (Dashboard → Connect, lengkap dengan kata sandi database) dan `service_role` key, lalu menyimpannya sebagai secret GitHub. Pada pemakaian pertama skrip membuat **kata sandi cadangan** dan menampilkannya sekali. Simpan di pengelola kata sandi milik Ketua RT: tanpa kata sandi itu cadangan tidak bisa dibuka, dan jangan dikirim lewat chat.
3. Uji sekali: `gh workflow run backup.yml`, lalu periksa tab Actions.

GitHub menonaktifkan jadwal workflow di repo publik yang 60 hari tidak ada aktivitas (ada email pemberitahuan). Aktifkan lagi dari tab Actions bila itu terjadi.

**Membuka cadangan di komputer sendiri** (mis. untuk memeriksa isinya):

```bash
node scripts/backup/crypt.mjs decrypt wargaku-….tar.gz.enc cadangan.tar.gz
```

Isinya: `data.sql` (data), `schema.sql` (struktur saat itu, untuk rujukan), `roles.sql`, `INFO.txt`, dan untuk cadangan lengkap folder `storage/` beserta `manifest.json` (sha256 tiap berkas). Hapus hasil dekripsi setelah selesai karena berisi NIK dan No. KK.

**Memulihkan ke project baru** (bila project lama terhapus atau rusak):

1. Buat project Supabase baru, lalu jalankan `bash scripts/backup/setup-backup.sh --restore` untuk menyimpan secret project tujuan.
2. Di tab Actions jalankan **Pulihkan cadangan**: isi ID run cadangan harian terbaru, ID run cadangan `-lengkap` terbaru untuk berkas, dan reference ID project tujuan sebagai konfirmasi. Workflow menolak jalan bila tujuannya project production atau project yang sudah berisi data RT.
3. Urutan pemulihan: struktur dari migration (`db push`), lalu data dengan pemicu dimatikan (notifikasi dan log audit tidak berulang), lalu berkas, lalu pemilik berkas.
4. Setelah pulih: atur Auth (Site URL, redirect, SMTP) seperti langkah 1, deploy Edge Function (langkah 3 dan `bash scripts/setup-push.sh`; HP perlu mengaktifkan notifikasi lagi), ganti env Vercel ke project baru, lalu `npx supabase link` ke project baru dan jalankan `setup-backup.sh` lagi.

Berkas yang diunggah setelah cadangan `-lengkap` terakhir belum ikut pulih (datanya ada, gambarnya belum). Jalankan cadangan manual dengan berkas sebelum perubahan besar.

## Aturan penting yang ditegakkan di database

- Upload bukti transfer hanya membuat pembayaran `pending`; trigger menolak nominal yang melebihi sisa tagihan (termasuk pembayaran lain yang masih menunggu). Verifikasi Bendahara/Ketua berjalan atomik: tagihan, satu transaksi kas, audit, dan notifikasi dalam satu transaksi; verifikasi ulang ditolak.
- Koreksi kas lewat transaksi pembalik, bukan hapus. Saldo selalu dihitung dari buku kas; warga hanya melihat ringkasan publik.
- Surat: Sekretaris memeriksa, Ketua RT menyetujui; nomor `001/RT.001/XI/2026` diterbitkan dari counter terkunci dan tidak dipakai ulang.
- NIK & No. KK hanya dapat dibaca Ketua RT/Sekretaris; Bendahara/Pengurus memakai view tanpa kolom tersebut. Bukti transfer di bucket privat dengan signed URL 60 detik.
- Role hanya diubah Ketua RT lewat RPC; akun nonaktif kehilangan akses tanpa menghapus histori.
- Kiriman warga (surat, pengaduan, laporan kejadian, pembayaran, berkas) dibatasi per akun per jam dan per hari; pengirim dan waktunya ditetapkan server.
- PWA hanya meng-cache aset statis; respons Supabase memakai `NetworkOnly`.

Semua aturan di atas sudah diuji terhadap migration (79 skenario RLS/RPC) di Postgres lokal. Tetap uji sekali lagi di project Supabase Anda dengan akun dari tiap role sebelum dipakai warga (PRD §13).

## Ikon PWA

`npm run icons` membuat ulang PNG di `public/icons/` dari `public/favicon.svg`.

## Lisensi

[MIT](LICENSE) © 2026 ariiiwyd
