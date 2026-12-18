#!/usr/bin/env node
// Salin semua berkas Supabase Storage (foto, bukti bayar, lampiran, kop surat…).
//
//   node scripts/backup/storage.mjs download <folder>   cadangkan semua bucket ke folder
//   node scripts/backup/storage.mjs upload <folder> [--overwrite]
//        pulihkan ke project tujuan; tanpa --overwrite berkas yang sudah ada dilewati.
//        Pakai --overwrite setelah data.sql diimpor: baris berkasnya sudah ada, isinya belum.
//
// Butuh env SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY (project sumber/tujuan).
// Folder berisi <bucket>/<path> + manifest.json (pengaturan bucket, ukuran & sha256 tiap berkas).
// Log hanya berisi jumlah, bukan nama berkas.
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const [cmd, dirArg, flag] = process.argv.slice(2);
const overwrite = flag === '--overwrite';
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!['download', 'upload'].includes(cmd ?? '') || !dirArg) {
  console.error('Pakai: node scripts/backup/storage.mjs download|upload <folder>');
  process.exit(1);
}
if (!url || !key) {
  console.error('✗ Isi env SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const root = resolve(dirArg);
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const PAGE = 1000, WORKERS = 4;

/** Lokasi berkas lokal yang aman (tidak bisa keluar dari folder cadangan). */
function localPath(bucket, path) {
  const p = resolve(root, bucket, path);
  if (!p.startsWith(root + sep) || path.split('/').includes('..')) throw new Error('Path berkas tidak valid');
  return p;
}

async function* walk(bucket, prefix = '') {
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`Gagal membaca isi bucket ${bucket}: ${error.message}`);
    for (const item of data ?? []) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) yield* walk(bucket, path); // folder
      else if (item.name !== '.emptyFolderPlaceholder') yield { path, size: item.metadata?.size ?? null, type: item.metadata?.mimetype ?? null };
    }
    if (!data || data.length < PAGE) return;
  }
}

async function pool(items, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function download() {
  const { data: buckets, error } = await sb.storage.listBuckets();
  if (error) throw new Error(`Gagal membaca daftar bucket: ${error.message}`);
  const manifest = { created_at: new Date().toISOString(), buckets: [], files: [] };
  for (const b of buckets) {
    manifest.buckets.push({ id: b.id, public: b.public, file_size_limit: b.file_size_limit ?? null, allowed_mime_types: b.allowed_mime_types ?? null });
    const files = [];
    for await (const f of walk(b.id)) files.push(f);
    await pool(files, async (f) => {
      const { data, error: e } = await sb.storage.from(b.id).download(f.path);
      if (e) throw new Error(`Gagal mengunduh berkas di bucket ${b.id}: ${e.message}`);
      const buf = Buffer.from(await data.arrayBuffer());
      const out = localPath(b.id, f.path);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, buf, { mode: 0o600 });
      manifest.files.push({ bucket: b.id, path: f.path, size: buf.length, type: f.type ?? data.type ?? null, sha256: sha256(buf) });
    });
    console.log(`  ${b.id}: ${files.length} berkas`);
  }
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const total = manifest.files.reduce((s, f) => s + f.size, 0);
  console.log(`✓ ${manifest.files.length} berkas dari ${manifest.buckets.length} bucket (${(total / 1e6).toFixed(1)} MB)`);
}

async function upload() {
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const { data: existing, error } = await sb.storage.listBuckets();
  if (error) throw new Error(`Gagal membaca daftar bucket: ${error.message}`);
  for (const b of manifest.buckets) {
    if (existing.some((x) => x.id === b.id)) continue;
    const { error: e } = await sb.storage.createBucket(b.id, { public: b.public, fileSizeLimit: b.file_size_limit ?? undefined, allowedMimeTypes: b.allowed_mime_types ?? undefined });
    if (e) throw new Error(`Gagal membuat bucket ${b.id}: ${e.message}`);
  }
  let done = 0, skipped = 0;
  await pool(manifest.files, async (f) => {
    const buf = readFileSync(localPath(f.bucket, f.path));
    if (sha256(buf) !== f.sha256) throw new Error(`Berkas cadangan rusak (bucket ${f.bucket}); hentikan pemulihan.`);
    const { error: e } = await sb.storage.from(f.bucket).upload(f.path, buf, { contentType: f.type ?? undefined, upsert: overwrite });
    if (!e) done++;
    else if (/exists|duplicate/i.test(e.message) || String(e.statusCode) === '409') skipped++;
    else throw new Error(`Gagal mengunggah berkas ke bucket ${f.bucket}: ${e.message}`);
  });
  console.log(`✓ ${done} berkas dipulihkan, ${skipped} sudah ada dan dilewati`);
}

try {
  await (cmd === 'download' ? download() : upload());
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
