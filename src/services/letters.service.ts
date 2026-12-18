import type { Household, LetterRequest, LetterType, Neighborhood, Resident } from '@/types/models';
import { FALLBACK_BODY, fieldLabel, fillTemplate } from '@/lib/letterTemplate';
import { dateLong } from '@/lib/format';
import { signedUrl } from '@/lib/supabase';

type Pdf = InstanceType<typeof import('jspdf').jsPDF>;
export type Letterhead = { data: string; format: 'PNG' | 'JPEG' } | null;

const W = 210, M = 22;

/** Unduh gambar kop RT (bila ada) sebagai data URL untuk jsPDF. */
export async function loadLetterhead(rt: Neighborhood): Promise<Letterhead> {
  if (!rt.letterhead_path) return null;
  try {
    const res = await fetch(await signedUrl('letterheads', rt.letterhead_path));
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    const data = await new Promise<string>((ok, bad) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => bad(fr.error);
      fr.readAsDataURL(blob);
    });
    return { data, format: blob.type === 'image/png' ? 'PNG' : 'JPEG' };
  } catch {
    throw new Error('Kop surat gagal dimuat. Periksa koneksi internet lalu coba lagi.');
  }
}

/** Gambar kop di bagian atas halaman; kembalikan posisi y di bawah kop. */
export function drawKop(doc: Pdf, rt: Neighborhood, lh: Letterhead): number {
  if (lh) {
    // Gambar kop resmi: selebar halaman dikurangi margin 15mm, tinggi maks 45mm.
    const { width, height } = doc.getImageProperties(lh.data);
    let w = W - 30, h = (w * height) / width;
    if (h > 45) (h = 45), (w = (h * width) / height);
    doc.addImage(lh.data, lh.format, (W - w) / 2, 10, w, h);
    return 10 + h;
  }
  let y = 20;
  doc.setFillColor(37, 99, 235);
  doc.roundedRect(M, y - 4, 16, 16, 3, 3, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(1.1);
  doc.lines([[6, -5], [6, 5]], M + 2, y + 6);
  doc.setFillColor(16, 185, 129);
  doc.ellipse(M + 8, y + 9.5, 5, 1.2, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`RUKUN TETANGGA ${rt.rt_number} / RUKUN WARGA ${rt.rw_number}`, W / 2 + 8, y, { align: 'center' });
  doc.setFontSize(11);
  doc.text(`KELURAHAN ${rt.village.toUpperCase()} · KECAMATAN ${rt.district.toUpperCase()}`, W / 2 + 8, y + 6, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${rt.city}, ${rt.province} ${rt.postal_code} · ${rt.address}`, W / 2 + 8, y + 11.5, { align: 'center' });
  y += 17;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.line(M, y, W - M, y);
  doc.setLineWidth(0.2);
  doc.line(M, y + 1.2, W - M, y + 1.2);
  return y;
}

/** Unduh contoh halaman surat untuk memeriksa letak kop. */
export async function previewLetterhead(rt: Neighborhood) {
  const { jsPDF } = await import('jspdf');
  const lh = await loadLetterhead(rt);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = drawKop(doc, rt, lh) + 13;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('CONTOH SURAT KETERANGAN', W / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('Nomor: 001/RT/XII/2026', W / 2, y + 7, { align: 'center' });
  y += 20;
  doc.setFillColor(241, 245, 249);
  for (let i = 0; i < 9; i++) doc.roundedRect(M, y + i * 9, i % 3 === 2 ? 110 : W - M * 2, 3.5, 1.5, 1.5, 'F');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Halaman contoh · isi surat sebenarnya diisi otomatis dari data permohonan', W / 2, 287, { align: 'center' });
  doc.save('contoh-kop-surat.pdf');
}

/** Membuat PDF surat (nomor diterbitkan atomik saat persetujuan Ketua RT). */
export async function generateLetterPdf(o: { letter: LetterRequest; type: LetterType; body: string | undefined; resident: Resident; household: Household | undefined; rt: Neighborhood; ketua: string; fileName?: string }) {
  const { jsPDF } = await import('jspdf');
  const lh = await loadLetterhead(o.rt);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = drawKop(doc, o.rt, lh);
  doc.setTextColor(15, 23, 42);

  // Judul
  y += 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const title = o.type.name.toUpperCase();
  doc.text(title, W / 2, y, { align: 'center' });
  const tw = doc.getTextWidth(title);
  doc.setLineWidth(0.4);
  doc.line(W / 2 - tw / 2, y + 1.2, W / 2 + tw / 2, y + 1.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Nomor: ${o.letter.letter_number}`, W / 2, y + 7, { align: 'center' });

  // Isi
  y += 20;
  const para = (t: string) => {
    const lines = doc.splitTextToSize(t, W - M * 2);
    doc.text(lines, M, y, { lineHeightFactor: 1.5 });
    y += lines.length * 6.2 + 3;
  };
  para(`Yang bertanda tangan di bawah ini, Ketua RT ${o.rt.rt_number} RW ${o.rt.rw_number} Kelurahan ${o.rt.village}, Kecamatan ${o.rt.district}, ${o.rt.city}, dengan ini menerangkan bahwa:`);

  const r = o.resident;
  const rows: [string, string][] = [
    ['Nama lengkap', r.full_name],
    ['NIK', r.nik || '-'],
    ['Tempat, tanggal lahir', `${r.birth_place || '-'}, ${r.birth_date ? dateLong(r.birth_date) : '-'}`],
    ['Jenis kelamin', r.gender === 'L' ? 'Laki-laki' : 'Perempuan'],
    ['Pekerjaan', r.occupation || '-'],
    ['Alamat', `${o.household?.address ?? '-'}, RT ${o.rt.rt_number}/RW ${o.rt.rw_number}`],
  ];
  Object.entries(o.letter.form_data).forEach(([k, v]) => v && rows.push([fieldLabel(o.type.fields, k), v]));
  rows.forEach(([k, v]) => {
    doc.text(k, M + 6, y);
    doc.text(':', M + 52, y);
    const lines = doc.splitTextToSize(v, W - M * 2 - 58);
    doc.text(lines, M + 56, y);
    y += Math.max(1, lines.length) * 6.4;
  });
  y += 4;
  const address = `${o.household?.address ?? '-'}, RT ${o.rt.rt_number}/RW ${o.rt.rw_number}`;
  const values: Record<string, string> = {
    ...o.letter.form_data,
    nama: r.full_name, alamat: address, domisili_sejak: r.joined_at ? dateLong(r.joined_at) : '', pekerjaan: r.occupation,
    keperluan: o.letter.purpose, rt: o.rt.rt_number, rw: o.rt.rw_number, kelurahan: o.rt.village, kecamatan: o.rt.district, kota: o.rt.city,
  };
  for (const p of fillTemplate(o.body ?? FALLBACK_BODY, values).split(/\n\s*\n/)) if (p.trim()) para(p.replace(/\s*\n\s*/g, ' ').trim());
  para(`Surat keterangan ini dibuat untuk keperluan: ${o.letter.purpose}.`);
  para('Demikian surat ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.');

  // Tanda tangan
  y += 6;
  const sx = W - M - 62;
  doc.text(`${o.rt.city.replace('Kota ', '')}, ${dateLong(o.letter.completed_at ?? new Date())}`, sx, y);
  doc.text(`Ketua RT ${o.rt.rt_number} / RW ${o.rt.rw_number}`, sx, y + 6);
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.5);
  doc.roundedRect(sx, y + 10, 40, 14, 2, 2);
  doc.setFontSize(7.5);
  doc.setTextColor(37, 99, 235);
  doc.text('DISETUJUI SECARA DIGITAL', sx + 20, y + 16, { align: 'center' });
  doc.text('via WargaKu', sx + 20, y + 20, { align: 'center' });
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(o.ketua, sx, y + 32);
  const kw = doc.getTextWidth(o.ketua);
  doc.setLineWidth(0.3);
  doc.setDrawColor(15, 23, 42);
  doc.line(sx, y + 33, sx + kw, y + 33);

  // Kaki
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Diterbitkan melalui WargaKu · No. permohonan ${o.letter.request_number} · Verifikasi keaslian ke pengurus RT`, W / 2, 287, { align: 'center' });

  doc.save(o.fileName ?? `${o.letter.letter_number!.replace(/\//g, '-')}_${o.type.code}.pdf`);
}

/** Contoh surat untuk jenis surat yang sedang diatur, memakai data contoh (bukan data warga). */
export async function previewLetterType(rt: Neighborhood, type: LetterType, body: string) {
  const now = new Date().toISOString();
  const sample: Record<string, string> = Object.fromEntries(type.fields.map((f) => [f.key, `(${f.label.toLowerCase()})`]));
  await generateLetterPdf({
    rt, type, body, ketua: 'Nama Ketua RT',
    letter: {
      id: 'contoh', resident_id: 'contoh', letter_type_id: type.id, request_number: 'REQ-CONTOH', purpose: 'Contoh keperluan pemohon',
      form_data: sample, status: 'approved', reviewed_by: null, review_note: null, approved_by: null, letter_number: `001/RT.${rt.rt_number}/XII/2026`,
      rejection_reason: null, created_by: '', created_at: now, completed_at: now, approved_at: now, attachments: [], history: [],
    },
    resident: {
      full_name: 'Nama Pemohon', nik: '3201xxxxxxxxxxxx', birth_place: 'Kota', birth_date: '1990-01-01', gender: 'L', occupation: 'Karyawan swasta', joined_at: '2020-01-01',
    } as Resident,
    household: { address: 'Jl. Contoh No. 1' } as Household,
    fileName: `contoh-${type.code || 'surat'}.pdf`,
  });
}
