import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Home, KeyRound, ShieldCheck, UserCog, UserPlus } from 'lucide-react';
import { Modal, usePageEnter, useToast } from '@/motion';
import { PageHeader, Magnetic } from '@/components/ui/PageHeader';
import { Avatar, Badge, Button, Card, Field, Input, Select, cx } from '@/components/ui/primitives';
import { ConfirmDialog, DialogShell } from '@/components/ui/DialogShell';
import { Tabs } from '@/components/ui/Tabs';
import { SearchInput } from '@/components/ui/list';
import { useDatabase, useLookups, useMe } from '@/hooks/useData';
import { actions } from '@/stores/db.store';
import { ROLE_DESC, ROLE_LABEL } from '@/app/permissions';
import { dateTime } from '@/lib/format';
import type { Household, Resident, Role } from '@/types/models';

const ROLES: Role[] = ['ketua_rt', 'sekretaris', 'bendahara', 'pengurus', 'warga'];

export function UsersPage() {
  const db = useDatabase();
  const me = useMe()!;
  const L = useLookups();
  const toast = useToast();
  const ref = useRef<HTMLDivElement>(null);
  usePageEnter(ref);
  const [pending, setPending] = useState<{ user: string; role: Role } | null>(null);
  const [toggle, setToggle] = useState<{ user: string; active: boolean } | null>(null);
  const [invite, setInvite] = useState(false);
  const rows = db.memberships.map((m) => ({ m, p: L.profile(m.user_id)!, r: L.resident(m.resident_id) })).sort((a, b) => ROLES.indexOf(a.m.role) - ROLES.indexOf(b.m.role));
  // Perubahan role/aktif dicatat trigger sebagai insert/update pada user_memberships; undangan oleh Edge Function sebagai invite_user.
  const roleAudit = db.audit.filter((a) => a.table_name === 'user_memberships' || a.action === 'invite_user').slice(0, 8);

  return (
    <div ref={ref}>
      <PageHeader title="Pengguna & Role" description="Hanya Ketua RT yang dapat mengubah role. Akun yang dinonaktifkan kehilangan akses, tetapi histori transaksinya tetap tersimpan."
        actions={<Magnetic><Button icon={UserPlus} onClick={() => setInvite(true)}>Buat akun warga</Button></Magnetic>} />
      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card data-card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {rows.map(({ m, p, r }) => (
              <li key={m.id} data-row className={cx('flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5', !m.is_active && 'opacity-60')}>
                <Avatar name={p.full_name} photo={p.avatar_url} size={42} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-[14.5px] font-bold">{p.full_name}{m.user_id === me.userId ? <Badge tone="blue">Anda</Badge> : null}{!m.is_active ? <Badge tone="gray">Nonaktif</Badge> : null}</p>
                  <p className="truncate text-[12.5px] text-muted">{p.email} · Rumah {L.household(r?.household_id)?.house_number ?? '—'}</p>
                </div>
                <Select aria-label={`Role ${p.full_name}`} value={m.role} disabled={!m.is_active} onChange={(e) => setPending({ user: m.user_id, role: e.target.value as Role })} className="h-10 w-[150px] text-[13.5px]">
                  {ROLES.map((x) => <option key={x} value={x}>{ROLE_LABEL[x]}</option>)}
                </Select>
                {m.user_id !== me.userId ? <Button size="sm" variant={m.is_active ? 'ghost' : 'soft'} onClick={() => setToggle({ user: m.user_id, active: !m.is_active })}>{m.is_active ? 'Nonaktifkan' : 'Aktifkan'}</Button> : null}
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-5">
          <Card data-card className="p-5">
            <p className="mb-3 flex items-center gap-2 text-[15px] font-bold"><ShieldCheck className="size-5 text-primary" />Hak akses per role</p>
            <ul className="space-y-2.5">
              {ROLES.map((x) => <li key={x} className="text-[13px]"><b className="text-ink">{ROLE_LABEL[x]}</b> <span className="text-muted">— {ROLE_DESC[x]}</span></li>)}
            </ul>
            <p className="mt-4 rounded-xl bg-panel px-3.5 py-2.5 text-[12.5px] text-muted">Di Supabase, hak akses ditegakkan oleh Row Level Security & RPC, bukan hanya menu yang disembunyikan.</p>
          </Card>
          <Card data-card className="p-5">
            <p className="mb-3 flex items-center gap-2 text-[15px] font-bold"><KeyRound className="size-5 text-primary" />Riwayat perubahan akses</p>
            <ol className="space-y-2.5">
              {roleAudit.map((a) => <li key={a.id} className="text-[13px]"><span className="font-semibold text-ink">{a.summary}</span><span className="block text-[12px] text-muted">{L.userName(a.user_id)} · {dateTime(a.created_at)}</span></li>)}
            </ol>
          </Card>
        </div>
      </div>
      <ConfirmDialog open={!!pending} onClose={() => setPending(null)} icon={UserCog} title="Ubah role pengguna?" confirmLabel="Ubah role"
        message={pending ? <><b>{L.userName(pending.user)}</b> akan menjadi <b>{ROLE_LABEL[pending.role]}</b>. {ROLE_DESC[pending.role]}. Perubahan dicatat di audit log.</> : null}
        onConfirm={async () => { const r = await actions.assignRole(pending!.user, pending!.role); toast(r.ok ? 'Role diperbarui' : r.error, r.ok ? 'success' : 'error'); setPending(null); }} />
      <ConfirmDialog open={!!toggle} onClose={() => setToggle(null)} tone={toggle?.active ? 'green' : 'red'} title={toggle?.active ? 'Aktifkan kembali akun?' : 'Nonaktifkan akun?'} confirmLabel={toggle?.active ? 'Aktifkan' : 'Nonaktifkan'}
        message={toggle?.active ? 'Pengguna dapat masuk kembali dengan role sebelumnya.' : 'Pengguna tidak dapat masuk lagi. Data dan histori transaksinya tidak dihapus.'}
        onConfirm={async () => { const r = await actions.setUserActive(toggle!.user, toggle!.active); toast(r.ok ? 'Status akun diperbarui' : r.error, r.ok ? 'success' : 'error'); setToggle(null); }} />
      <InviteForm open={invite} onClose={() => setInvite(false)} />
    </div>
  );
}

/** Anggota keluarga yang boleh dibuatkan akun (aturan yang sama dengan sebelumnya). */
const ACCOUNT_RELATIONS = ['Kepala Keluarga', 'Istri', 'Suami'];

type Family = { h: Household; head?: Resident; members: Resident[]; holders: Resident[]; eligible: Resident[] };
type FamilyFilter = 'belum' | 'sudah' | 'semua';

/** Keluarga aktif beserta siapa yang sudah punya akun dan siapa yang masih bisa dibuatkan. */
function useFamilies(): Family[] {
  const db = useDatabase();
  return useMemo(
    () =>
      db.households
        .filter((h) => h.status === 'active')
        .map((h) => {
          const members = db.residents.filter((r) => r.household_id === h.id && r.is_active);
          return {
            h,
            members,
            head: members.find((r) => r.id === h.head_resident_id) ?? members.find((r) => r.family_relationship === 'Kepala Keluarga'),
            holders: members.filter((r) => r.user_id),
            eligible: members.filter((r) => !r.user_id && ACCOUNT_RELATIONS.includes(r.family_relationship)),
          };
        })
        .filter((f) => f.members.length > 0)
        .sort((a, b) => a.h.house_number.localeCompare(b.h.house_number, 'id', { numeric: true })),
    [db.households, db.residents],
  );
}

function FamilyPicker({ value, onChange }: { value: string; onChange: (residentId: string) => void }) {
  const families = useFamilies();
  const db = useDatabase();
  const account = (userId: string) => {
    const m = db.memberships.find((x) => x.user_id === userId);
    return m ? `${ROLE_LABEL[m.role]}${m.is_active ? '' : ', nonaktif'}` : 'Warga';
  };
  const [filter, setFilter] = useState<FamilyFilter>('belum');
  const [q, setQ] = useState('');
  const withAccount = families.filter((f) => f.holders.length > 0);
  const term = q.trim().toLowerCase();
  const shown = families.filter((f) => {
    if (filter === 'belum' && f.holders.length) return false;
    if (filter === 'sudah' && !f.holders.length) return false;
    return !term || `${f.h.house_number} ${f.members.map((m) => m.full_name).join(' ')}`.toLowerCase().includes(term);
  });

  return (
    <div className="flex flex-col gap-2.5" data-field>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[13px] font-semibold text-ink-2">Pilih warga<span className="text-danger"> *</span></p>
        <p className="text-[12.5px] text-muted"><b className="text-ink">{withAccount.length}</b> dari {families.length} keluarga sudah punya akun</p>
      </div>
      <Tabs label="Saring keluarga" value={filter} onChange={setFilter} tabs={[
        { value: 'belum', label: 'Belum ada akun', count: families.length - withAccount.length },
        { value: 'sudah', label: 'Sudah ada akun', count: withAccount.length },
        { value: 'semua', label: 'Semua', count: families.length },
      ]} />
      <SearchInput value={q} onChange={setQ} placeholder="Cari nomor rumah atau nama warga" />
      <ul role="radiogroup" aria-label="Warga yang dibuatkan akun" className="max-h-[min(320px,42dvh)] divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {shown.length === 0 ? (
          <li className="px-4 py-6 text-center text-[13.5px] text-muted">
            {term ? 'Tidak ada keluarga yang cocok dengan pencarian.' : filter === 'belum' ? 'Semua keluarga sudah punya akun.' : 'Belum ada keluarga yang punya akun.'}
          </li>
        ) : null}
        {shown.map((f) => (
          <li key={f.h.id} className="px-3.5 py-3">
            <div className="flex items-start gap-3">
              <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl', f.holders.length ? 'bg-success-soft text-success-ink' : 'bg-panel-2 text-ink-2')}>
                {f.holders.length ? <CheckCircle2 className="size-[18px]" /> : <Home className="size-[18px]" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-bold text-ink">
                  Rumah {f.h.house_number}
                  {f.holders.length ? <Badge tone="green" dot>Sudah punya akun</Badge> : <Badge tone="orange" dot>Belum punya akun</Badge>}
                </p>
                <p className="truncate text-[12.5px] text-muted">
                  {f.head ? `Kepala keluarga: ${f.head.full_name}` : 'Kepala keluarga belum diisi'} · {f.members.length} anggota
                </p>
                {f.holders.length ? (
                  <p className="mt-1 text-[12.5px] text-ink-2">
                    Akun: {f.holders.map((r) => `${r.full_name} (${account(r.user_id!)})`).join(', ')}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {f.eligible.map((r) => {
                    const on = r.id === value;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => onChange(r.id)}
                        className={cx(
                          'flex max-w-full min-h-11 items-center gap-2.5 rounded-xl border py-1.5 pr-3.5 pl-2 text-left transition-colors',
                          on ? 'border-primary bg-primary-soft text-primary-soft-ink' : 'border-line bg-card text-ink-2 hover:border-line-strong',
                        )}
                      >
                        <Avatar name={r.full_name} size={28} />
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold">{r.full_name}</span>
                          <span className={cx('block text-[11.5px]', on ? 'text-primary-soft-ink' : 'text-muted')}>{r.family_relationship}</span>
                        </span>
                      </button>
                    );
                  })}
                  {f.eligible.length === 0 ? <p className="text-[12.5px] text-muted">Tidak ada kepala keluarga atau suami/istri yang belum punya akun.</p> : null}
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function InviteForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const L = useLookups();
  const id = useId();
  const [f, setF] = useState({ resident: '', role: 'warga' as Role, email: '' });
  const [err, setErr] = useState('');
  useEffect(() => { if (open) (setF({ resident: '', role: 'warga', email: '' }), setErr('')); }, [open]);
  const picked = f.resident ? L.resident(f.resident) : undefined;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await actions.createAccount(f.resident, f.role, f.email);
    if (!r.ok) return setErr(r.error);
    toast(r.data.emailSent ? 'Akun dibuat. Email "Atur kata sandi" dikirim ke warga.' : `Akun dibuat, tetapi email belum terkirim: ${r.data.emailError}`, r.data.emailSent ? 'success' : 'error');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} labelledBy={id} wide>
      <form onSubmit={submit} noValidate>
        <DialogShell id={id} title="Buat akun warga" sub="Akun ditautkan ke data warga agar dapat melihat tagihan & surat keluarganya." icon={UserPlus} onClose={onClose}
          footer={<><Button type="button" variant="secondary" onClick={onClose}>Batal</Button><Button type="submit">Buat akun</Button></>}>
          <div className="space-y-4">
            <FamilyPicker value={f.resident} onChange={(resident) => setF({ ...f, resident })} />
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              <Field label="Email" required hint={picked ? `Untuk ${picked.full_name} · Rumah ${L.household(picked.household_id)?.house_number ?? '—'}` : 'Pilih warga dulu di daftar atas.'}>
                <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nama@email.com" />
              </Field>
              <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{ROLES.filter((r) => r !== 'ketua_rt').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
            </div>
            {err ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[13.5px] font-medium text-danger-ink">{err}</p> : null}
          </div>
        </DialogShell>
      </form>
    </Modal>
  );
}
