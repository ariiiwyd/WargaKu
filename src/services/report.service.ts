import type { Database, Neighborhood } from '@/types/models';
import { activityReport, financeReport, officer, periodLabel, periodRange, periodSlug, type Period } from '@/lib/reports';
import { dateLong, dateShort, rupiah } from '@/lib/format';
import { drawKop, loadLetterhead, type Letterhead } from '@/services/letters.service';

type Pdf = InstanceType<typeof import('jspdf').jsPDF>;
type Col = { title: string; w: number; align?: 'left' | 'right' | 'center' };

const W = 210, M = 20, BOTTOM = 277;
const INK: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const LINE: [number, number, number] = [226, 232, 240];
const PANEL: [number, number, number] = [241, 245, 249];

/** Penulis halaman sederhana: menjaga posisi y dan pindah halaman otomatis. */
class Writer {
  y: number;
  constructor(public doc: Pdf, y: number) {
    this.y = y;
  }

  ensure(h: number) {
    if (this.y + h > BOTTOM) {
      this.doc.addPage();
      this.y = 20;
      return true;
    }
    return false;
  }

  title(text: string, sub: string) {
    const d = this.doc;
    this.y += 11;
    d.setTextColor(...INK);
    d.setFont('helvetica', 'bold');
    d.setFontSize(13);
    d.text(text, W / 2, this.y, { align: 'center' });
    d.setFont('helvetica', 'normal');
    d.setFontSize(10.5);
    d.text(sub, W / 2, this.y + 6, { align: 'center' });
    this.y += 14;
  }

  heading(text: string) {
    this.ensure(22);
    const d = this.doc;
    this.y += 3;
    d.setTextColor(...INK);
    d.setFont('helvetica', 'bold');
    d.setFontSize(11);
    d.text(text, M, this.y);
    d.setDrawColor(...INK);
    d.setLineWidth(0.3);
    d.line(M, this.y + 1.8, W - M, this.y + 1.8);
    this.y += 8;
  }

  /** Daftar label : nilai; nilai rata kanan. */
  kv(rows: [string, string, boolean?][]) {
    const d = this.doc;
    d.setFontSize(10);
    for (const [k, v, strong] of rows) {
      this.ensure(7);
      d.setTextColor(...(strong ? INK : MUTED));
      d.setFont('helvetica', strong ? 'bold' : 'normal');
      d.text(k, M + 2, this.y);
      d.setTextColor(...INK);
      d.text(v, W - M - 2, this.y, { align: 'right' });
      this.y += 6.2;
    }
    this.y += 2;
  }

  note(text: string) {
    this.ensure(8);
    const d = this.doc;
    d.setFont('helvetica', 'italic');
    d.setFontSize(9.5);
    d.setTextColor(...MUTED);
    const lines = d.splitTextToSize(text, W - M * 2 - 4);
    d.text(lines, M + 2, this.y);
    this.y += lines.length * 4.6 + 3;
  }

  /** Tabel dengan judul kolom yang diulang di halaman baru; baris terakhir bisa ditebalkan (total). */
  table(cols: Col[], rows: string[][], opt: { total?: string[] } = {}) {
    const d = this.doc;
    const fs = 8.8, lh = 4.1, padX = 1.6;
    const header = () => {
      d.setFillColor(...PANEL);
      d.rect(M, this.y - 4, W - M * 2, 6.6, 'F');
      d.setFont('helvetica', 'bold');
      d.setFontSize(fs);
      d.setTextColor(...INK);
      let x = M;
      for (const c of cols) {
        const tx = c.align === 'right' ? x + c.w - padX : c.align === 'center' ? x + c.w / 2 : x + padX;
        d.text(c.title, tx, this.y, { align: c.align ?? 'left' });
        x += c.w;
      }
      this.y += 6.4;
    };
    this.ensure(16);
    header();
    const all = opt.total ? [...rows, opt.total] : rows;
    all.forEach((row, ri) => {
      const isTotal = !!opt.total && ri === all.length - 1;
      d.setFont('helvetica', isTotal ? 'bold' : 'normal');
      d.setFontSize(fs);
      const cells = row.map((v, i) => d.splitTextToSize(v ?? '', cols[i]!.w - padX * 2) as string[]);
      const h = Math.max(...cells.map((c) => c.length)) * lh + 2.2;
      if (this.ensure(h + 1)) header();
      d.setFont('helvetica', isTotal ? 'bold' : 'normal');
      d.setFontSize(fs);
      d.setTextColor(...INK);
      let x = M;
      cells.forEach((lines, i) => {
        const c = cols[i]!;
        const tx = c.align === 'right' ? x + c.w - padX : c.align === 'center' ? x + c.w / 2 : x + padX;
        d.text(lines, tx, this.y, { align: c.align ?? 'left', lineHeightFactor: 1.3 });
        x += c.w;
      });
      this.y += h - 2.2;
      d.setDrawColor(...(isTotal ? INK : LINE));
      d.setLineWidth(isTotal ? 0.3 : 0.2);
      d.line(M, this.y - 2.6, W - M, this.y - 2.6);
      this.y += 2.2;
    });
    this.y += 3;
  }

  /** Dua kolom tanda tangan: kiri "Mengetahui", kanan tempat & tanggal. */
  signatures(rt: Neighborhood, left: [string, string], right: [string, string]) {
    this.ensure(48);
    const d = this.doc;
    this.y += 6;
    const lx = M + 6, rx = W - M - 62;
    d.setFont('helvetica', 'normal');
    d.setFontSize(10);
    d.setTextColor(...INK);
    d.text(`${rt.city.replace(/^Kota\s+/i, '')}, ${dateLong(new Date())}`, rx, this.y);
    d.text('Mengetahui,', lx, this.y + 5.5);
    d.text(left[0], lx, this.y + 11);
    d.text(right[0], rx, this.y + 11);
    const name = (n: string, x: number) => {
      const t = n || '(.................................)';
      d.setFont('helvetica', 'bold');
      d.text(t, x, this.y + 36);
      if (n) {
        d.setLineWidth(0.3);
        d.setDrawColor(...INK);
        d.line(x, this.y + 37, x + d.getTextWidth(t), this.y + 37);
      }
    };
    name(left[1], lx);
    name(right[1], rx);
    this.y += 44;
  }
}

/** Nomor halaman & keterangan cetak di setiap halaman. */
function footer(doc: Pdf, label: string) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`${label} · dibuat dari WargaKu ${dateShort(new Date())}`, M, 288);
    doc.text(`Halaman ${i} dari ${n}`, W - M, 288, { align: 'right' });
  }
}

async function start(rt: Neighborhood): Promise<{ doc: Pdf; w: Writer; lh: Letterhead }> {
  const { jsPDF } = await import('jspdf');
  const lh = await loadLetterhead(rt);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  return { doc, lh, w: new Writer(doc, drawKop(doc, rt, lh)) };
}

const money = (n: number) => (n ? rupiah(n) : '');
/** Tanggal ringkas DD/MM/YYYY untuk kolom sempit. */
const ddmmyyyy = (iso: string) => iso.split('-').reverse().join('/');
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-');

/* ------------------------------------------------------------------ keuangan */
export async function downloadFinanceReport(db: Database, p: Period) {
  const rt = db.neighborhood;
  const f = financeReport(db, p);
  const r = periodRange(p);
  const { doc, w } = await start(rt);
  w.title('LAPORAN KEUANGAN KAS RT', `Periode ${periodLabel(p)}`);

  w.heading('Ringkasan kas');
  w.kv([
    [`Saldo awal (per ${dateLong(r.from)})`, rupiah(f.opening)],
    ['Total pemasukan', rupiah(f.income)],
    ['Total pengeluaran', rupiah(f.expense)],
    [`Saldo akhir (per ${dateLong(r.to)})`, rupiah(f.closing), true],
  ]);

  w.heading('Pemasukan per kategori');
  if (f.incomeByCat.length) w.table([{ title: 'Kategori', w: 120 }, { title: 'Jumlah', w: 50, align: 'right' }], f.incomeByCat.map((c) => [c.name, rupiah(c.total)]), { total: ['Total pemasukan', rupiah(f.income)] });
  else w.note('Tidak ada pemasukan pada periode ini.');

  w.heading('Pengeluaran per kategori');
  if (f.expenseByCat.length) w.table([{ title: 'Kategori', w: 120 }, { title: 'Jumlah', w: 50, align: 'right' }], f.expenseByCat.map((c) => [c.name, rupiah(c.total)]), { total: ['Total pengeluaran', rupiah(f.expense)] });
  else w.note('Tidak ada pengeluaran pada periode ini.');

  w.heading('Iuran warga');
  if (f.dues.count) {
    w.kv([
      ['Jumlah tagihan', `${f.dues.count} tagihan`],
      ['Lunas', `${f.dues.paid} tagihan`],
      ['Belum lunas', `${f.dues.open} tagihan`],
      ['Total ditagihkan', rupiah(f.dues.billed)],
      ['Total terkumpul', rupiah(f.dues.collected)],
      ['Kolektibilitas', pct(f.dues.collected, f.dues.billed), true],
    ]);
  } else w.note('Tidak ada tagihan iuran untuk periode ini.');

  w.heading('Rincian buku kas');
  if (f.ledger.length) {
    w.table(
      [{ title: 'Tanggal', w: 20 }, { title: 'Nomor', w: 28 }, { title: 'Keterangan', w: 56 }, { title: 'Masuk', w: 22, align: 'right' }, { title: 'Keluar', w: 22, align: 'right' }, { title: 'Saldo', w: 22, align: 'right' }],
      f.ledger.map((t) => [ddmmyyyy(t.date), t.number, t.description ? `${t.category}: ${t.description}` : t.category, money(t.income), money(t.expense), rupiah(t.balance)]),
      { total: ['', '', 'Jumlah', rupiah(f.income), rupiah(f.expense), rupiah(f.closing)] },
    );
  } else w.note('Tidak ada transaksi pada periode ini.');

  w.signatures(rt, [`Ketua RT ${rt.rt_number} / RW ${rt.rw_number}`, officer(db, 'ketua_rt')], ['Bendahara', officer(db, 'bendahara')]);
  footer(doc, `Laporan keuangan RT ${rt.rt_number} · ${periodLabel(p)}`);
  doc.save(`laporan-keuangan-rt${rt.rt_number}-${periodSlug(p)}.pdf`);
}

/* ------------------------------------------------------------------ bulanan RT */
export async function downloadActivityReport(db: Database, p: Period, opt: { names: boolean; security: boolean; cash: boolean }) {
  const rt = db.neighborhood;
  const a = activityReport(db, p, opt);
  const { doc, w } = await start(rt);
  w.title(p.month ? 'LAPORAN BULANAN RT' : 'LAPORAN TAHUNAN RT', `Periode ${periodLabel(p)}`);

  w.heading('Kependudukan');
  w.kv([
    ['Warga aktif', `${a.population.active} orang`, true],
    ['Laki-laki', `${a.population.male} orang`],
    ['Perempuan', `${a.population.female} orang`],
    ['Kartu Keluarga aktif', `${a.population.households} KK`],
    ['Rumah berpenghuni', `${a.population.houses} rumah`],
    ['Warga datang (periode ini)', `${a.movesCount.in} orang`],
    ['Warga pindah (periode ini)', `${a.movesCount.out} orang`],
    ['Warga meninggal (periode ini)', `${a.movesCount.died} orang`],
  ]);
  w.note(`Jumlah warga, KK, dan rumah adalah keadaan per ${dateLong(new Date())}.`);
  if (a.moves.length) {
    w.table([{ title: 'Tanggal', w: 26 }, { title: 'Nama', w: 74 }, { title: 'No. rumah', w: 34 }, { title: 'Keterangan', w: 36 }], a.moves.map((m) => [dateShort(m.date), m.name, m.house, m.kind]));
  }

  w.heading('Layanan surat');
  if (a.letters.length) {
    w.table([{ title: 'Jenis surat', w: 110 }, { title: 'Diajukan', w: 30, align: 'right' }, { title: 'Diterbitkan', w: 30, align: 'right' }],
      a.letters.map((l) => [l.name, String(l.submitted), String(l.issued)]),
      { total: ['Jumlah', String(a.letters.reduce((s, l) => s + l.submitted, 0)), String(a.letters.reduce((s, l) => s + l.issued, 0))] });
  } else w.note('Tidak ada permohonan surat pada periode ini.');

  w.heading('Pengaduan warga');
  if (a.complaints.length) {
    w.kv([['Pengaduan masuk', `${a.complaintCount.total} laporan`], ['Selesai ditangani', `${a.complaintCount.done} laporan`, true]]);
    w.table([{ title: 'Tanggal', w: 26 }, { title: 'Tiket', w: 32 }, { title: 'Judul', w: 82 }, { title: 'Status', w: 30 }], a.complaints.map((c) => [dateShort(c.date), c.ticket, c.title, c.status]));
  } else w.note('Tidak ada pengaduan pada periode ini.');

  w.heading('Kegiatan');
  if (a.activities.length) {
    w.table([{ title: 'Tanggal', w: 26 }, { title: 'Kegiatan', w: 72 }, { title: 'Lokasi', w: 44 }, { title: 'Hadir', w: 28, align: 'right' }],
      a.activities.map((x) => [dateShort(x.date), x.title, x.location, x.done ? `${x.present}/${x.total}` : 'Dijadwalkan']));
  } else w.note('Tidak ada kegiatan pada periode ini.');

  if (a.security) {
    w.heading('Keamanan lingkungan');
    w.kv([
      ['Ronda aman', `${a.security.aman} malam`],
      ['Ronda ada kejadian', `${a.security.kejadian} malam`],
      ['Ronda tidak terlaksana', `${a.security.tidak} malam`],
      ['Catatan kejadian', `${a.security.incidents.length} kejadian`],
      ['Tamu tercatat', `${a.security.guests} tamu`],
    ]);
    if (a.security.incidents.length) {
      w.table([{ title: 'Tanggal', w: 26 }, { title: 'Kejadian', w: 88 }, { title: 'Tingkat', w: 26 }, { title: 'Status', w: 30 }],
        a.security.incidents.map((i) => [dateShort(i.date), i.title, i.severity.charAt(0).toUpperCase() + i.severity.slice(1), i.status]));
    }
  }

  if (a.cash) {
    w.heading('Ringkasan kas');
    w.kv([['Pemasukan', rupiah(a.cash.income)], ['Pengeluaran', rupiah(a.cash.expense)], ['Saldo kas akhir periode', rupiah(a.cash.closing), true]]);
  }

  w.signatures(rt, [`Ketua RT ${rt.rt_number} / RW ${rt.rw_number}`, officer(db, 'ketua_rt')], ['Sekretaris', officer(db, 'sekretaris')]);
  footer(doc, `Laporan RT ${rt.rt_number} · ${periodLabel(p)}`);
  doc.save(`laporan-rt${rt.rt_number}-${periodSlug(p)}.pdf`);
}
