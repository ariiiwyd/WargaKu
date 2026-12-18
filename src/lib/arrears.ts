import type { Database, DuesReminder, Household, Invoice } from '@/types/models';
import { period, rupiah, todayISO } from '@/lib/format';

/** Jeda minimal antar-pengingat lewat aplikasi; sama dengan aturan di database. */
export const REMINDER_COOLDOWN_DAYS = 3;

/** Tagihan belum lunas yang jatuh temponya sudah lewat (tanggal Jakarta). */
export const isOverdue = (i: Invoice, today = todayISO()) =>
  (i.status === 'unpaid' || i.status === 'partial') && !!i.due_date && i.due_date.slice(0, 10) < today;

export const remaining = (i: Invoice) => Math.max(i.amount - i.paid_amount, 0);

export interface Arrears {
  household: Household;
  invoices: Invoice[];
  total: number;
  /** Jatuh tempo paling lama */
  oldestDue: string;
  lastApp: DuesReminder | undefined;
  lastAny: DuesReminder | undefined;
  /** Pengingat aplikasi sedang dalam masa jeda */
  cooling: boolean;
}

/** Tunggakan per keluarga (KK yang ditagih), terbesar dulu. */
export function arrearsList(db: Database, now = new Date()): Arrears[] {
  const today = todayISO();
  const byHh = new Map<string, Invoice[]>();
  for (const i of db.invoices) if (isOverdue(i, today)) byHh.set(i.household_id, [...(byHh.get(i.household_id) ?? []), i]);
  const cutoff = now.getTime() - REMINDER_COOLDOWN_DAYS * 86_400_000;
  const out: Arrears[] = [];
  for (const [hid, invoices] of byHh) {
    const household = db.households.find((h) => h.id === hid);
    if (!household) continue;
    invoices.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const mine = db.reminders.filter((r) => r.household_id === hid);
    const lastApp = mine.find((r) => r.channel === 'app');
    out.push({
      household, invoices,
      total: invoices.reduce((s, i) => s + remaining(i), 0),
      oldestDue: invoices[0]!.due_date,
      lastApp, lastAny: mine[0],
      cooling: !!lastApp && new Date(lastApp.created_at).getTime() > cutoff,
    });
  }
  return out.sort((a, b) => b.total - a.total || a.oldestDue.localeCompare(b.oldestDue));
}

/** Nomor HP Indonesia ke format wa.me (62…); null bila tidak valid. */
export function waNumber(phone: string | null | undefined) {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  else if (d.startsWith('8')) d = `62${d}`;
  return /^62\d{8,13}$/.test(d) ? d : null;
}

/** Isi pesan WhatsApp pengingat tunggakan. Tidak memuat NIK/KK. */
export function reminderMessage(o: {
  name: string; houseNumber: string; rt: Database['neighborhood']; lines: { label: string; amount: number }[]; total: number; sender: string;
}) {
  const bank = o.rt.bank_account_number
    ? `Pembayaran dapat ditransfer ke ${o.rt.bank_name} ${o.rt.bank_account_number} a.n. ${o.rt.bank_account_name}, lalu unggah bukti transfer di aplikasi WargaKu (menu Iuran). Bisa juga dibayar tunai ke Bendahara.`
    : 'Pembayaran dapat diserahkan ke Bendahara, atau ditransfer lalu unggah bukti transfer di aplikasi WargaKu (menu Iuran).';
  return [
    `Yth. Bapak/Ibu ${o.name} (rumah ${o.houseNumber}),`,
    '',
    `Kami dari pengurus RT ${o.rt.rt_number}/RW ${o.rt.rw_number} menginformasikan tagihan iuran yang sudah lewat jatuh tempo:`,
    ...o.lines.map((l) => `• ${l.label}: ${rupiah(l.amount)}`),
    `Total: ${rupiah(o.total)}`,
    '',
    bank,
    'Bila sudah membayar, mohon abaikan pesan ini. Terima kasih.',
    '',
    `— ${o.sender}`,
  ].join('\n');
}

export const invoiceLabel = (typeName: string | undefined, i: Invoice) => `${typeName ?? 'Iuran'} ${period(i.period_month, i.period_year)}`;
