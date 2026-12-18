export interface PreparedFile {
  blob: Blob;
  ext: string;
  /** object URL untuk pratinjau lokal (gambar saja) */
  preview: string | null;
  name: string;
}

/** Siapkan bukti transfer: gambar diperkecil (maks 1600px, JPEG), PDF diteruskan apa adanya (maks 5 MB). */
export async function prepareProof(file: File, max = 1600, quality = 0.8): Promise<PreparedFile> {
  if (file.type === 'application/pdf') {
    if (file.size > 5_000_000) throw new Error('Ukuran PDF maksimal 5 MB');
    return { blob: file, ext: 'pdf', preview: null, name: file.name };
  }
  if (!file.type.startsWith('image/')) throw new Error('Format file harus JPG, PNG, WEBP, atau PDF');
  if (file.size > 15_000_000) throw new Error('Ukuran gambar maksimal 15 MB');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal memproses gambar'))), 'image/jpeg', quality));
  if (blob.size > 5_000_000) throw new Error('Gambar terlalu besar setelah diperkecil (maks 5 MB)');
  return { blob, ext: 'jpg', preview: URL.createObjectURL(blob), name: file.name };
}

/** Nama file untuk ditampilkan: deret angka panjang (mis. NIK/KK) disamarkan, maks 120 karakter. */
export function safeFileName(name: string) {
  const clean = name.replace(/\d{6,}/g, '•••').replace(/[\u0000-\u001f]/g, '').trim();
  return (clean || 'lampiran').slice(0, 120);
}

/** Siapkan gambar kop surat: lebar maks 2400px; PNG tetap PNG (garis & teks tajam), selain itu JPEG. */
export async function prepareLetterhead(file: File): Promise<PreparedFile> {
  if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('Format kop surat harus PNG atau JPG');
  if (file.size > 15_000_000) throw new Error('Ukuran gambar maksimal 15 MB');
  const bmp = await createImageBitmap(file);
  if (bmp.width < bmp.height) throw new Error('Kop surat harus berbentuk melebar (lebih lebar daripada tingginya)');
  const scale = Math.min(1, 2400 / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const png = file.type === 'image/png';
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal memproses gambar'))), png ? 'image/png' : 'image/jpeg', 0.92));
  if (blob.size > 2_000_000) throw new Error('Gambar kop terlalu besar (maks 2 MB). Gunakan JPG atau perkecil gambarnya.');
  return { blob, ext: png ? 'png' : 'jpg', preview: URL.createObjectURL(blob), name: file.name };
}
