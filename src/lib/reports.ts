import type { Database } from '@/types/models';

/** Periode laporan: satu bulan (month 1–12) atau satu tahun penuh (month null). */
export interface Period {
  year: number;
  month: number | null;
}

export const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const pad = (n: number) => String(n).padStart(2, '0');

export function periodRange(p: Period) {
  if (p.month) {
    const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
    return { from: `${p.year}-${pad(p.month)}-01`, to: `${p.year}-${pad(p.month)}-${pad(last)}` };
  }
  return { from: `${p.year}-01-01`, to: `${p.year}-12-31` };
}

export const periodLabel = (p: Period) => (p.month ? `${MONTHS[p.month - 1]} ${p.year}` : `Tahun ${p.year}`);
export const periodSlug = (p: Period) => (p.month ? `${p.year}-${pad(p.month)}` : `${p.year}`);

/** Tanggal (YYYY-MM-DD) di zona WIB untuk tanggal murni maupun timestamp. */
export function wibDay(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

const inRange = (v: string | null | undefined, r: { from: string; to: string }) => {
  const d = wibDay(v);
  return !!d && d >= r.from && d <= r.to;
};

/** Periode yang bisa dipilih: tahun yang punya data, paling baru di atas. */
export function reportYears(db: Database, today = new Date()) {
  const ys = new Set<number>([today.getFullYear()]);
  for (const t of db.cash) ys.add(Number(t.transaction_date.slice(0, 4)));
  for (const l of db.letters) ys.add(Number(wibDay(l.created_at).slice(0, 4)));
  for (const a of db.activities) ys.add(Number(wibDay(a.start_at).slice(0, 4)));
  return [...ys].filter((y) => y > 2000 && y <= today.getFullYear() + 1).sort((a, b) => b - a);
}

/** Pengurus aktif pertama dengan peran tertentu (untuk kolom tanda tangan). */
export function officer(db: Database, role: 'ketua_rt' | 'sekretaris' | 'bendahara') {
  const m = db.memberships.find((x) => x.role === role && x.is_active);
  return m ? db.profiles.find((p) => p.id === m.user_id)?.full_name ?? '' : '';
}

/* ------------------------------------------------------------------ keuangan */
export interface FinanceReport {
  opening: number;
  income: number;
  expense: number;
  closing: number;
  incomeByCat: { name: string; total: number }[];
  expenseByCat: { name: string; total: number }[];
  ledger: { date: string; number: string; category: string; description: string; income: number; expense: number; balance: number }[];
  dues: { billed: number; collected: number; count: number; paid: number; open: number };
}

export function financeReport(db: Database, p: Period): FinanceReport {
  const r = periodRange(p);
  const sign = (t: { transaction_type: string; amount: number }) => (t.transaction_type === 'income' ? t.amount : -t.amount);
  const opening = db.cash.filter((t) => t.transaction_date < r.from).reduce((s, t) => s + sign(t), 0);
  const rows = db.cash
    .filter((t) => t.transaction_date >= r.from && t.transaction_date <= r.to)
    .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date) || a.created_at.localeCompare(b.created_at));
  const catName = (id: string | null) => (id ? db.cashCategories.find((c) => c.id === id)?.name ?? 'Lainnya' : 'Koreksi');
  const group = (type: 'income' | 'expense') => {
    const m = new Map<string, number>();
    for (const t of rows) if (t.transaction_type === type) m.set(catName(t.category_id), (m.get(catName(t.category_id)) ?? 0) + t.amount);
    return [...m].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
  };
  let bal = opening;
  const ledger = rows.map((t) => {
    bal += sign(t);
    return {
      date: t.transaction_date, number: t.transaction_number, category: catName(t.category_id), description: t.description,
      income: t.transaction_type === 'income' ? t.amount : 0, expense: t.transaction_type === 'expense' ? t.amount : 0, balance: bal,
    };
  });
  const income = rows.filter((t) => t.transaction_type === 'income').reduce((s, t) => s + t.amount, 0);
  const expense = rows.filter((t) => t.transaction_type === 'expense').reduce((s, t) => s + t.amount, 0);
  // Tagihan yang periodenya jatuh di dalam laporan (iuran tahunan ikut bila tahunnya sama).
  const inv = db.invoices.filter((i) => i.status !== 'cancelled' && i.period_year === p.year && (!p.month || !i.period_month || i.period_month === p.month));
  return {
    opening, income, expense, closing: opening + income - expense,
    incomeByCat: group('income'), expenseByCat: group('expense'), ledger,
    dues: {
      billed: inv.reduce((s, i) => s + i.amount, 0), collected: inv.reduce((s, i) => s + i.paid_amount, 0), count: inv.length,
      paid: inv.filter((i) => i.status === 'paid').length, open: inv.filter((i) => i.status !== 'paid').length,
    },
  };
}

/* ------------------------------------------------------------------ bulanan RT */
export interface ActivityReport {
  population: { active: number; male: number; female: number; households: number; houses: number };
  moves: { name: string; house: string; kind: 'Datang' | 'Pindah' | 'Meninggal'; date: string }[];
  movesCount: { in: number; out: number; died: number };
  letters: { name: string; submitted: number; issued: number }[];
  complaints: { ticket: string; title: string; status: string; date: string }[];
  complaintCount: { total: number; done: number };
  activities: { title: string; date: string; location: string; present: number; total: number; done: boolean }[];
  security: { aman: number; kejadian: number; tidak: number; incidents: { date: string; title: string; severity: string; status: string }[]; guests: number } | null;
  cash: { income: number; expense: number; closing: number } | null;
}

const COMPLAINT_LABEL: Record<string, string> = {
  submitted: 'Baru', assigned: 'Ditugaskan', in_progress: 'Diproses', resolved: 'Selesai', closed: 'Ditutup',
};
const INCIDENT_LABEL: Record<string, string> = { open: 'Terbuka', handled: 'Ditangani', closed: 'Selesai' };

export function activityReport(db: Database, p: Period, opt: { names: boolean; security: boolean; cash: boolean }): ActivityReport {
  const r = periodRange(p);
  const active = db.residents.filter((x) => x.is_active);
  const house = (hid: string) => {
    const h = db.households.find((x) => x.id === hid);
    return h ? db.houses.find((o) => o.id === h.house_id)?.house_number ?? h.house_number ?? '' : '';
  };
  const moves: ActivityReport['moves'] = [];
  for (const x of db.residents) {
    if (inRange(x.joined_at, r)) moves.push({ name: x.full_name, house: house(x.household_id), kind: 'Datang', date: wibDay(x.joined_at) });
    if (x.left_at && inRange(x.left_at, r) && ['pindah', 'meninggal'].includes(x.resident_status)) {
      moves.push({ name: x.full_name, house: house(x.household_id), kind: x.resident_status === 'meninggal' ? 'Meninggal' : 'Pindah', date: wibDay(x.left_at) });
    }
  }
  moves.sort((a, b) => a.date.localeCompare(b.date));
  const cs = db.complaints.filter((c) => inRange(c.created_at, r)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const acts = db.activities
    .filter((a) => inRange(a.start_at, r) && a.status !== 'cancelled')
    .sort((a, b) => a.start_at.localeCompare(b.start_at))
    .map((a) => {
      const ps = db.participants.filter((x) => x.activity_id === a.id);
      return {
        title: a.title, date: wibDay(a.start_at), location: a.location || (a.meeting_mode === 'online' ? 'Online' : '-'),
        present: ps.filter((x) => x.attendance_status === 'present' || x.attendance_status === 'present_online').length,
        total: ps.length, done: a.status === 'done',
      };
    });
  let security: ActivityReport['security'] = null;
  if (opt.security) {
    const reps = db.patrolReports.filter((x) => inRange(db.patrolSchedules.find((s) => s.id === x.schedule_id)?.patrol_date ?? x.created_at, r));
    security = {
      aman: reps.filter((x) => x.status === 'aman').length,
      kejadian: reps.filter((x) => x.status === 'ada_kejadian').length,
      tidak: reps.filter((x) => x.status === 'tidak_terlaksana').length,
      incidents: db.incidents.filter((i) => inRange(i.incident_date, r)).sort((a, b) => a.incident_date.localeCompare(b.incident_date))
        .map((i) => ({ date: wibDay(i.incident_date), title: i.title, severity: i.severity, status: INCIDENT_LABEL[i.status] ?? i.status })),
      guests: db.guests.filter((g) => inRange(g.arrival_at, r)).length,
    };
  }
  let cash: ActivityReport['cash'] = null;
  if (opt.cash) {
    const f = financeReport(db, p);
    cash = { income: f.income, expense: f.expense, closing: f.closing };
  }
  return {
    population: {
      active: active.length, male: active.filter((x) => x.gender === 'L').length, female: active.filter((x) => x.gender === 'P').length,
      households: db.households.filter((h) => h.status === 'active').length, houses: db.houses.filter((o) => o.status === 'occupied').length,
    },
    moves: opt.names ? moves : [],
    movesCount: { in: moves.filter((m) => m.kind === 'Datang').length, out: moves.filter((m) => m.kind === 'Pindah').length, died: moves.filter((m) => m.kind === 'Meninggal').length },
    letters: db.letterTypes
      .map((t) => ({
        name: t.name,
        submitted: db.letters.filter((l) => l.letter_type_id === t.id && inRange(l.created_at, r)).length,
        issued: db.letters.filter((l) => l.letter_type_id === t.id && l.letter_number && inRange(l.approved_at ?? l.completed_at, r)).length,
      }))
      .filter((x) => x.submitted || x.issued),
    complaints: cs.map((c) => ({ ticket: c.ticket_number, title: c.title, status: COMPLAINT_LABEL[c.status] ?? c.status, date: wibDay(c.created_at) })),
    complaintCount: { total: cs.length, done: cs.filter((c) => ['resolved', 'closed'].includes(c.status)).length },
    activities: acts,
    security,
    cash,
  };
}
