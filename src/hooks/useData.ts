import { useMemo } from 'react';
import { useDb, actorOf, type Actor } from '@/stores/db.store';
import { useAuth } from '@/stores/auth.store';
import type { Database, Household, Resident } from '@/types/models';

/** Data RT yang sudah dimuat. Hanya dipakai di dalam AppLayout, yang menunggu data siap sebelum merender halaman. */
export const useDatabase = (): Database => useDb((s) => s.db)!;

/** Akun yang sedang masuk (null bila belum login / dinonaktifkan). */
export function useMe(): Actor | null {
  const db = useDatabase();
  const uid = useAuth((s) => s.userId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => actorOf(db), [db, uid]);
}

export function useLookups() {
  const db = useDatabase();
  return useMemo(() => {
    const residents = new Map(db.residents.map((r) => [r.id, r]));
    const households = new Map(db.households.map((h) => [h.id, h]));
    const houses = new Map(db.houses.map((o) => [o.id, o]));
    const profiles = new Map(db.profiles.map((p) => [p.id, p]));
    return {
      resident: (id: string | null | undefined) => (id ? residents.get(id) : undefined),
      household: (id: string | null | undefined) => (id ? households.get(id) : undefined),
      house: (id: string | null | undefined) => (id ? houses.get(id) : undefined),
      /** Label KK untuk daftar pilihan: "23 · KK Arie Wahyudi" */
      householdLabel: (h: Household | undefined) => {
        if (!h) return '—';
        const head = h.head_resident_id ? residents.get(h.head_resident_id)?.full_name : undefined;
        return `${h.house_number} · KK ${head ?? (h.family_card_number ? '…' + h.family_card_number.slice(-4) : 'tanpa kepala keluarga')}`;
      },
      profile: (id: string | null | undefined) => (id ? profiles.get(id) : undefined),
      userName: (id: string | null | undefined) => (id ? profiles.get(id)?.full_name ?? 'Sistem' : '—'),
      /** Path foto profil sebuah akun (null bila tidak ada / tidak boleh dilihat). */
      userPhoto: (id: string | null | undefined) => (id ? profiles.get(id)?.avatar_url ?? null : null),
      /** Path foto profil warga yang punya akun. */
      residentPhoto: (r: Resident | null | undefined) => (r?.user_id ? profiles.get(r.user_id)?.avatar_url ?? null : null),
      headOf: (h: Household | undefined) => (h?.head_resident_id ? residents.get(h.head_resident_id) : undefined),
      letterType: (id: string) => db.letterTypes.find((t) => t.id === id),
      duesType: (id: string) => db.duesTypes.find((t) => t.id === id),
      cashCategory: (id: string | null) => db.cashCategories.find((c) => c.id === id),
      complaintCategory: (id: string) => db.complaintCategories.find((c) => c.id === id),
      householdOfResident: (r: Resident | undefined) => (r ? households.get(r.household_id) : undefined),
    };
  }, [db]);
}

export function cashSummary(db: Database) {
  // Peran tanpa akses buku kas (warga, pengurus) memakai ringkasan publik dari RPC.
  if (!db.cash.length && db.publicCash) return db.publicCash;
  let income = 0, expense = 0;
  for (const t of db.cash) t.transaction_type === 'income' ? (income += t.amount) : (expense += t.amount);
  return { income, expense, balance: income - expense };
}

/** Rekap kas per bulan (n bulan terakhir) */
export function cashByMonth(db: Database, n = 6) {
  const now = new Date();
  const out: { key: string; label: string; income: number; expense: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({ key, label: d.toLocaleDateString('id-ID', { month: 'short' }), income: 0, expense: 0 });
  }
  for (const t of db.cash) {
    const row = out.find((o) => t.transaction_date.startsWith(o.key));
    if (row) t.transaction_type === 'income' ? (row.income += t.amount) : (row.expense += t.amount);
  }
  return out;
}

export const unreadCount = (db: Database, userId: string) => db.notifications.filter((n) => n.user_id === userId && !n.read_at).length;
