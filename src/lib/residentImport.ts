import type { Database } from '@/types/models';

/** Pilihan hubungan dalam keluarga (sama dengan form warga). */
export const RELATIONS = ['Kepala Keluarga', 'Istri', 'Suami', 'Anak', 'Orang Tua', 'Menantu', 'Cucu', 'Famili Lain'];

export const MAX_IMPORT_ROWS = 2000;

type Key =
  | 'house_number' | 'address' | 'family_card_number' | 'nik' | 'full_name' | 'gender' | 'birth_place' | 'birth_date'
  | 'family_relationship' | 'occupation' | 'phone' | 'resident_status' | 'joined_at';

/** Kolom template, urut seperti di Excel. */
export const COLUMNS: { key: Key; title: string; text?: boolean; example: [string, string] }[] = [
  { key: 'house_number', title: 'No. rumah', example: ['A-12', 'A-12'] },
  { key: 'address', title: 'Alamat', example: ['Jl. Melati No. 12', 'Jl. Melati No. 12'] },
  { key: 'family_card_number', title: 'No. KK', text: true, example: ['3671010101010001', '3671010101010001'] },
  { key: 'nik', title: 'NIK', text: true, example: ['3671011201800001', '3671015505850002'] },
  { key: 'full_name', title: 'Nama lengkap', example: ['Budi Santoso', 'Siti Aminah'] },
  { key: 'gender', title: 'Jenis kelamin (L/P)', example: ['L', 'P'] },
  { key: 'birth_place', title: 'Tempat lahir', example: ['Tangerang', 'Bogor'] },
  { key: 'birth_date', title: 'Tanggal lahir (DD/MM/YYYY)', text: true, example: ['12/01/1980', '15/05/1985'] },
  { key: 'family_relationship', title: 'Hubungan keluarga', example: ['Kepala Keluarga', 'Istri'] },
  { key: 'occupation', title: 'Pekerjaan', example: ['Karyawan swasta', 'Ibu rumah tangga'] },
  { key: 'phone', title: 'No. HP', text: true, example: ['081234567890', ''] },
  { key: 'resident_status', title: 'Status (tetap/kontrak/pendatang)', example: ['tetap', 'tetap'] },
  { key: 'joined_at', title: 'Mulai tinggal (DD/MM/YYYY)', text: true, example: ['01/03/2015', '01/03/2015'] },
];

/** Judul kolom yang dikenali (huruf kecil, tanpa spasi/tanda baca) → kunci. Termasuk judul dari Ekspor Excel. */
const ALIASES: Record<string, Key> = {
  norumah: 'house_number', nomorrumah: 'house_number', rumah: 'house_number', blok: 'house_number',
  alamat: 'address', alamatrumah: 'address',
  nokk: 'family_card_number', nomorkk: 'family_card_number', kk: 'family_card_number', nomorkartukeluarga: 'family_card_number',
  nik: 'nik', noktp: 'nik', nomorinduk: 'nik',
  nama: 'full_name', namalengkap: 'full_name',
  jeniskelamin: 'gender', jk: 'gender', lp: 'gender', jeniskelaminlp: 'gender', kelamin: 'gender',
  tempatlahir: 'birth_place',
  tanggallahir: 'birth_date', tgllahir: 'birth_date', tanggallahirddmmyyyy: 'birth_date',
  hubungan: 'family_relationship', hubungankeluarga: 'family_relationship', statusdalamkeluarga: 'family_relationship', shdk: 'family_relationship',
  pekerjaan: 'occupation',
  nohp: 'phone', nomorhp: 'phone', hp: 'phone', telepon: 'phone', notelp: 'phone', wa: 'phone',
  status: 'resident_status', statusdomisili: 'resident_status', statuswarga: 'resident_status', statustetapkontrakpendatang: 'resident_status',
  mulaitinggal: 'joined_at', tanggalmulaitinggal: 'joined_at', tglmasuk: 'joined_at', mulaitinggalddmmyyyy: 'joined_at',
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export interface ImportRow {
  row: number;
  house_number: string;
  address: string;
  family_card_number: string;
  nik: string;
  full_name: string;
  gender: string;
  birth_place: string;
  birth_date: string;
  family_relationship: string;
  occupation: string;
  phone: string;
  resident_status: string;
  joined_at: string;
}

export interface CheckedRow {
  data: ImportRow;
  errors: string[];
  /** Akan dilewati karena sudah terdaftar */
  skip: string | null;
  newHouse: boolean;
  newKk: boolean;
}

export interface ParsedFile {
  rows: CheckedRow[];
  unknownColumns: string[];
  missingColumns: string[];
}

/* ------------------------------------------------------------------ nilai sel */
const pad = (n: number) => String(n).padStart(2, '0');
const isoFromParts = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** Tanggal dari sel Excel: objek Date, nomor seri, DD/MM/YYYY, DD-MM-YYYY, atau YYYY-MM-DD. */
export function parseDate(v: unknown): string | null | 'invalid' {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return 'invalid';
    // Tanggal dari Excel bisa meleset beberapa menit sebelum tengah malam; bulatkan ke hari terdekat.
    const d = new Date(v.getTime() + 12 * 3_600_000);
    return isoFromParts(d.getFullYear(), d.getMonth() + 1, d.getDate()) ?? 'invalid';
  }
  if (typeof v === 'number') {
    if (v < 1 || v > 80000) return 'invalid';
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
    return isoFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) ?? 'invalid';
  }
  const s = String(v).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return isoFromParts(+m[3]!, +m[2]!, +m[1]!) ?? 'invalid';
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return isoFromParts(+m[1]!, +m[2]!, +m[3]!) ?? 'invalid';
  return 'invalid';
}

/** NIK/KK: angka di sel Excel sudah kehilangan digit ke-16, jadi harus berupa teks. */
function parseId(v: unknown, label: string, errors: string[]) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') {
    errors.push(`${label} terbaca sebagai angka sehingga digit terakhirnya bisa berubah. Ubah format kolom menjadi Teks, lalu ketik ulang ${label}.`);
    return '';
  }
  const d = String(v).replace(/[\s'.-]/g, '');
  if (!/^\d{16}$/.test(d)) errors.push(`${label} harus 16 digit angka`);
  return d;
}

const text = (v: unknown) => (v === null || v === undefined ? '' : v instanceof Date ? '' : String(v).trim());

function gender(v: string) {
  const s = norm(v);
  if (['l', 'lakilaki', 'laki', 'pria', 'male', 'm'].includes(s)) return 'L';
  if (['p', 'perempuan', 'wanita', 'female', 'f', 'w'].includes(s)) return 'P';
  return '';
}

function relation(v: string) {
  if (!v) return '';
  const hit = RELATIONS.find((r) => norm(r) === norm(v));
  if (hit) return hit;
  if (['kk', 'kepala', 'suamikepalakeluarga'].includes(norm(v))) return 'Kepala Keluarga';
  return v.replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function status(v: string) {
  const s = norm(v);
  if (!s) return 'tetap';
  if (['tetap', 'kontrak', 'pendatang'].includes(s)) return s;
  if (['sewa', 'ngontrak', 'kos', 'kost'].includes(s)) return 'kontrak';
  return '';
}

/* ------------------------------------------------------------------ baca file */
/** Baca lembar pertama file Excel/CSV menjadi baris mentah berlabel kunci. */
export async function readSheet(file: File) {
  if (file.size > 10_000_000) throw new Error('Ukuran file maksimal 10 MB');
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const name = wb.SheetNames.find((n) => !/petunjuk/i.test(n)) ?? wb.SheetNames[0];
  if (!name) throw new Error('File tidak berisi lembar data');
  const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name]!, { header: 1, raw: true, defval: '', blankrows: false });
  // Baris judul = baris pertama yang memuat "nama".
  const headerIdx = grid.findIndex((r) => r.some((c) => ['nama', 'namalengkap'].includes(norm(String(c)))));
  if (headerIdx < 0) throw new Error('Baris judul kolom tidak ditemukan. Gunakan template dari tombol "Unduh template".');
  const header = grid[headerIdx]!.map((c) => String(c ?? '').trim());
  const keys = header.map((h) => ALIASES[norm(h)] ?? null);
  const unknownColumns = header.filter((h, i) => h && !keys[i]);
  const missingColumns = (['house_number', 'full_name', 'gender'] as Key[])
    .filter((k) => !keys.includes(k))
    .map((k) => COLUMNS.find((c) => c.key === k)!.title);
  const raw: { row: number; values: Partial<Record<Key, unknown>> }[] = [];
  grid.slice(headerIdx + 1).forEach((cells, i) => {
    const values: Partial<Record<Key, unknown>> = {};
    keys.forEach((k, j) => { if (k && values[k] === undefined) values[k] = cells[j]; });
    if (Object.values(values).some((v) => v !== '' && v !== null && v !== undefined)) raw.push({ row: headerIdx + i + 2, values });
  });
  if (raw.length > MAX_IMPORT_ROWS) throw new Error(`Maksimal ${MAX_IMPORT_ROWS.toLocaleString('id-ID')} baris sekali impor. Bagi file menjadi beberapa bagian.`);
  return { raw, unknownColumns, missingColumns };
}

/** Rapikan & periksa setiap baris terhadap data yang sudah ada. */
export function checkRows(raw: { row: number; values: Partial<Record<Key, unknown>> }[], db: Database): CheckedRow[] {
  const existingNik = new Set(db.residents.map((r) => r.nik).filter(Boolean));
  const houseByNo = new Map(db.houses.map((h) => [h.house_number.toLowerCase(), h]));
  const kkHouse = new Map(db.households.filter((h) => h.family_card_number).map((h) => [h.family_card_number, h.house_id]));
  const seenNik = new Map<string, number>();
  const fileKkHouse = new Map<string, string>();
  const fileHouses = new Set<string>();
  const fileKks = new Set<string>();
  const heads = new Map<string, number>();

  return raw.map(({ row, values: v }) => {
    const errors: string[] = [];
    const birth = parseDate(v.birth_date);
    const joined = parseDate(v.joined_at);
    if (birth === 'invalid') errors.push('Tanggal lahir tidak dikenali (pakai DD/MM/YYYY)');
    if (joined === 'invalid') errors.push('Tanggal mulai tinggal tidak dikenali (pakai DD/MM/YYYY)');
    const data: ImportRow = {
      row,
      house_number: text(v.house_number),
      address: text(v.address),
      family_card_number: parseId(v.family_card_number, 'No. KK', errors),
      nik: parseId(v.nik, 'NIK', errors),
      full_name: text(v.full_name).replace(/\s+/g, ' '),
      gender: gender(text(v.gender)),
      birth_place: text(v.birth_place),
      birth_date: birth && birth !== 'invalid' ? birth : '',
      family_relationship: relation(text(v.family_relationship)),
      occupation: text(v.occupation),
      phone: text(v.phone).replace(/[^\d+]/g, '').slice(0, 30),
      resident_status: status(text(v.resident_status)),
      joined_at: joined && joined !== 'invalid' ? joined : '',
    };
    if (!data.full_name) errors.push('Nama wajib diisi');
    if (!data.house_number) errors.push('Nomor rumah wajib diisi');
    if (!data.gender) errors.push('Jenis kelamin harus L atau P');
    if (!data.resident_status) errors.push('Status harus tetap, kontrak, atau pendatang');
    if (data.birth_date && data.birth_date > new Date().toISOString().slice(0, 10)) errors.push('Tanggal lahir di masa depan');

    const houseKey = data.house_number.toLowerCase();
    const known = houseByNo.get(houseKey);
    const newHouse = !!data.house_number && !known && !fileHouses.has(houseKey);
    if (!known && !fileHouses.has(houseKey) && data.house_number && !data.address) errors.push('Alamat wajib diisi untuk rumah yang belum terdaftar');

    if (data.family_card_number) {
      const at = kkHouse.get(data.family_card_number);
      if (at && known && at !== known.id) errors.push('No. KK ini sudah terdaftar di rumah lain');
      const inFile = fileKkHouse.get(data.family_card_number);
      if (inFile && inFile !== houseKey) errors.push('No. KK yang sama tertulis di nomor rumah berbeda');
    }
    const kkKey = data.family_card_number || `rumah:${houseKey}`;
    const kkExists = data.family_card_number
      ? kkHouse.has(data.family_card_number)
      : !!known && db.households.some((h) => h.house_id === known.id && !h.family_card_number && h.status === 'active');
    const newKk = !kkExists && !fileKks.has(kkKey);

    let skip: string | null = null;
    if (data.nik) {
      if (existingNik.has(data.nik)) skip = 'NIK sudah terdaftar';
      else if (seenNik.has(data.nik)) errors.push(`NIK sama dengan baris ${seenNik.get(data.nik)}`);
    }
    if (data.family_relationship === 'Kepala Keluarga') {
      if (heads.has(kkKey)) errors.push(`Kepala keluarga ganda dalam KK yang sama (baris ${heads.get(kkKey)})`);
    }

    // Catat hanya baris yang akan benar-benar diimpor.
    if (!errors.length && !skip) {
      if (data.nik) seenNik.set(data.nik, row);
      if (data.family_card_number) fileKkHouse.set(data.family_card_number, houseKey);
      fileHouses.add(houseKey);
      fileKks.add(kkKey);
      if (data.family_relationship === 'Kepala Keluarga') heads.set(kkKey, row);
    }
    return { data, errors, skip, newHouse: newHouse && !errors.length && !skip, newKk: newKk && !errors.length && !skip };
  });
}

/* ------------------------------------------------------------------ template */
/** Template Excel: kolom NIK/KK/tanggal/HP berformat Teks, dua baris contoh, dan lembar petunjuk. */
export async function downloadTemplate() {
  const XLSX = await import('xlsx');
  const aoa: string[][] = [COLUMNS.map((c) => c.title), COLUMNS.map((c) => c.example[0]), COLUMNS.map((c) => c.example[1])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = COLUMNS.map((c) => ({ wch: Math.max(c.title.length, 14) + 2 }));
  // Format Teks (@) untuk kolom yang tidak boleh diubah Excel menjadi angka/tanggal, sampai baris 2000.
  COLUMNS.forEach((c, ci) => {
    if (!c.text) return;
    for (let r = 1; r <= MAX_IMPORT_ROWS; r++) {
      const ref = XLSX.utils.encode_cell({ r, c: ci });
      ws[ref] = ws[ref] ? { ...ws[ref], t: 's', z: '@' } : { t: 's', v: '', z: '@' };
    }
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: MAX_IMPORT_ROWS, c: COLUMNS.length - 1 } });
  const help = XLSX.utils.aoa_to_sheet([
    ['Petunjuk pengisian'],
    [''],
    ['1. Satu baris = satu warga. Hapus dua baris contoh sebelum mengimpor.'],
    ['2. Wajib diisi: No. rumah, Nama lengkap, Jenis kelamin (L/P). Alamat wajib untuk rumah yang belum terdaftar di aplikasi.'],
    ['3. Anggota satu KK ditulis dengan No. KK yang sama. Bila No. KK dikosongkan, semua warga di nomor rumah itu dianggap satu KK.'],
    ['4. NIK dan No. KK harus 16 digit dan diketik sebagai TEKS (kolomnya sudah berformat Teks). Jangan menyalin dari sel berformat angka.'],
    ['5. Tanggal ditulis DD/MM/YYYY, misalnya 12/01/1980.'],
    [`6. Hubungan keluarga: ${RELATIONS.join(', ')}.`],
    ['7. Status: tetap, kontrak, atau pendatang (kosong = tetap).'],
    ['8. Warga yang NIK-nya sudah terdaftar di aplikasi akan dilewati, tidak ditimpa.'],
  ]);
  help['!cols'] = [{ wch: 110 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data warga');
  XLSX.utils.book_append_sheet(wb, help, 'Petunjuk');
  XLSX.writeFile(wb, 'template-impor-warga.xlsx');
}
