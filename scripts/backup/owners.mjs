#!/usr/bin/env node
// Dari data.sql (pg_dump --use-copy), buat SQL yang mengembalikan pemilik berkas Storage.
// Mengunggah ulang berkas lewat API dengan service role mengosongkan kolom owner,
// padahal aturan akses (mis. menghapus foto sendiri) memeriksanya.
//
//   node scripts/backup/owners.mjs data.sql > owners.sql
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const file = process.argv[2];
if (!file) {
  console.error('Pakai: node scripts/backup/owners.mjs data.sql');
  process.exit(1);
}

// Format teks COPY: kolom dipisah tab, \N = NULL, garis miring terbalik meng-escape.
const unescape = (v) => (v === '\\N' ? null : v.replace(/\\(.)/g, (_, c) => ({ t: '\t', n: '\n', r: '\r', b: '\b', f: '\f', v: '\v', '\\': '\\' })[c] ?? c));
const lit = (v) => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);

let cols = null;
const rows = [];
for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
  if (!cols) {
    const m = line.match(/^COPY "storage"\."objects" \((.+)\) FROM stdin;$/);
    if (m) cols = m[1].split(', ').map((c) => c.replace(/^"|"$/g, ''));
    continue;
  }
  if (line === '\\.') break;
  const v = line.split('\t').map(unescape);
  const get = (c) => (cols.includes(c) ? v[cols.indexOf(c)] : null);
  if (get('owner') !== null || get('owner_id') !== null) rows.push([get('bucket_id'), get('name'), get('owner'), get('owner_id')]);
}
if (!cols) {
  console.error('✗ Tabel storage.objects tidak ada di data.sql');
  process.exit(1);
}
// Hanya kolom yang memang ada di cadangan yang dipulihkan.
const set = [cols.includes('owner') && 'owner = v.owner', cols.includes('owner_id') && 'owner_id = v.owner_id'].filter(Boolean).join(', ');

console.log('-- Pemilik berkas Storage dari cadangan');
console.log('begin;');
for (let i = 0; set && i < rows.length; i += 500) {
  const values = rows.slice(i, i + 500).map(([b, n, o, oi]) => `(${lit(b)}, ${lit(n)}, ${o === null ? 'null' : `${lit(o)}::uuid`}, ${lit(oi)})`).join(',\n  ');
  console.log(`update storage.objects o set ${set}
  from (values
  ${values}) as v(bucket_id, name, owner, owner_id)
  where o.bucket_id = v.bucket_id and o.name = v.name;`);
}
console.log('commit;');
console.error(`✓ ${rows.length} pemilik berkas`);
