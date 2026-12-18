import type { LetterField, LetterTemplate } from '@/types/models';

/** Kalimat cadangan bila jenis surat belum punya isi surat. */
export const FALLBACK_BODY =
  'Orang tersebut di atas adalah benar warga kami yang berdomisili di alamat tersebut dan berkelakuan baik. Surat ini diberikan untuk melengkapi persyaratan administrasi pada instansi terkait.';

/** Kata isian bawaan yang bisa dipakai di isi surat, diisi otomatis dari data pemohon & RT. */
export const BUILTIN_TOKENS: { key: string; label: string }[] = [
  { key: 'nama', label: 'Nama pemohon' },
  { key: 'alamat', label: 'Alamat rumah' },
  { key: 'domisili_sejak', label: 'Tanggal mulai tinggal' },
  { key: 'pekerjaan', label: 'Pekerjaan' },
  { key: 'keperluan', label: 'Keperluan' },
  { key: 'rt', label: 'Nomor RT' },
  { key: 'rw', label: 'Nomor RW' },
  { key: 'kelurahan', label: 'Kelurahan' },
  { key: 'kecamatan', label: 'Kecamatan' },
  { key: 'kota', label: 'Kota/Kabupaten' },
];

/** Versi isi surat terbaru untuk satu jenis surat. */
export function currentTemplate(templates: LetterTemplate[], typeId: string) {
  return templates.filter((t) => t.letter_type_id === typeId).sort((a, b) => b.version - a.version)[0];
}

/** Versi yang berlaku pada waktu tertentu (saat surat disetujui), agar surat lama tidak berubah. */
export function templateAt(templates: LetterTemplate[], typeId: string, at: string | null) {
  const list = templates.filter((t) => t.letter_type_id === typeId).sort((a, b) => b.version - a.version);
  if (!at) return list[0];
  return list.find((t) => t.created_at <= at) ?? list[list.length - 1];
}

/** Ganti {kata_isian} dengan nilainya; yang kosong atau tidak dikenal menjadi "-". */
export function fillTemplate(body: string, values: Record<string, string>) {
  return body.replace(/\{([a-z0-9_]+)\}/g, (_, k: string) => (values[k]?.trim() ? values[k]!.trim() : '-'));
}

/** Kunci isian dari labelnya, mis. "Nama usaha" → "nama_usaha". */
export function fieldKey(label: string, taken: string[]) {
  const base = label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'isian';
  const start = /^[a-z]/.test(base) ? base : `isian_${base}`;
  const reserved = new Set([...taken, ...BUILTIN_TOKENS.map((t) => t.key)]);
  let key = start, i = 2;
  while (reserved.has(key)) key = `${start}_${i++}`;
  return key;
}

/** Label isian untuk ditampilkan; data lama tanpa definisi memakai kuncinya. */
export function fieldLabel(fields: LetterField[], key: string) {
  return fields.find((f) => f.key === key)?.label ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
