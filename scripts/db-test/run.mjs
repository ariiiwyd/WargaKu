#!/usr/bin/env node
// Uji RLS WargaKu tanpa Docker: menjalankan semua migration asli di PGlite
// (Postgres 17 di Node) dengan tiruan lingkungan Supabase, lalu semua file
// pgTAP di supabase/tests/database. File uji yang sama juga berjalan di
// Supabase asli lewat `npx supabase test db` (lihat README).
//
//   npm run test:db              semua file
//   npm run test:db -- 030       hanya file yang namanya memuat "030"
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pgtap } from '@electric-sql/pglite/pgtap';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const only = process.argv[2];

const db = await PGlite.create({ extensions: { pgcrypto, pgtap } });
await db.exec(read('scripts/db-test/supabase-shim.sql'));
await db.exec('set search_path to public, extensions');

for (const f of readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  // pg_net tidak tersedia di PGlite; tiruannya (schema net) sudah dibuat shim.
  const sql = read(`supabase/migrations/${f}`).replace(/create extension if not exists pg_net[^;]*;/gi, '');
  try {
    await db.exec(sql);
  } catch (e) {
    console.error(`✗ migration ${f} gagal: ${e.message}`);
    process.exit(1);
  }
}

const files = readdirSync(join(root, 'supabase/tests/database')).filter((f) => f.endsWith('.sql')).sort();
let failed = 0, passed = 0;
for (const f of files) {
  if (only && !f.includes(only) && !f.startsWith('000')) continue;
  let lines = [];
  try {
    const results = await db.exec(read(`supabase/tests/database/${f}`));
    for (const r of results) for (const row of r.rows) {
      const v = Object.values(row)[0];
      if (typeof v === 'string') lines.push(...v.split('\n'));
    }
  } catch (e) {
    await db.exec('rollback').catch(() => {});
    await db.exec('discard temp').catch(() => {});
    console.log(`✗ ${f}: galat SQL — ${e.message}`);
    failed++;
    continue;
  }
  // pg_prove memakai koneksi baru per file; di PGlite cukup buang tabel sementara pgTAP.
  await db.exec('discard temp');
  const notOk = lines.filter((l) => /^not ok/.test(l));
  const ok = lines.filter((l) => /^ok /.test(l)).length;
  const planIssue = lines.find((l) => /Looks like you planned/.test(l));
  passed += ok;
  if (notOk.length || planIssue) {
    failed += notOk.length || 1;
    console.log(`✗ ${f}: ${ok} lulus, ${notOk.length} gagal`);
    // Tampilkan baris gagal beserta diagnosanya.
    lines.forEach((l, i) => {
      if (/^not ok/.test(l)) {
        console.log(`    ${l}`);
        for (let j = i + 1; j < lines.length && lines[j].startsWith('#'); j++) console.log(`      ${lines[j]}`);
      }
    });
    if (planIssue) console.log(`    ${planIssue}`);
  } else {
    console.log(`✓ ${f}: ${ok} lulus`);
  }
}
console.log(failed ? `\n${failed} uji gagal, ${passed} lulus` : `\nSemua ${passed} uji lulus`);
process.exit(failed ? 1 : 0);
