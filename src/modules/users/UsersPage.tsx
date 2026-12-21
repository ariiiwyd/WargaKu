import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { AtSign, CheckCircle2, Copy, Home, KeyRound, Mail, RotateCcw, ShieldCheck, UserCog, UserPlus } from 'lucide-react';
import { Modal, usePageEnter, useToast } from '@/motion';
import { PageHeader, Magnetic } from '@/components/ui/PageHeader';
import { Avatar, Badge, Button, Card, Choice, Field, Input, Select, cx } from '@/components/ui/primitives';
import { ConfirmDialog, DialogShell } from '@/components/ui/DialogShell';
import { Tabs } from '@/components/ui/Tabs';
import { SearchInput } from '@/components/ui/list';
import { useDatabase, useLookups, useMe } from '@/hooks/useData';
import { actions } from '@/stores/db.store';
import { ROLE_DESC, ROLE_LABEL } from '@/app/permissions';
import { dateTime } from '@/lib/format';
import type { Household, Resident, Role } from '@/types/models';
import { accountName, isUsernameAccount } from '@/lib/accounts';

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
  const [reset, setReset] = useState<{ user: string; name: string; username: string } | null>(null);
  const [resetDone, setResetDone] = useState<{ name: string; username: string; password: string } | null>(null);
  const resetId = useId();
  const rows = db.memberships.map((m) => ({ m, p: L.profile(m.user_id)!, r: L.resident(m.resident_id) })).sort((a, b) => ROLES.indexOf(a.m.role) - ROLES.indexOf(b.m.role));
  // Perubahan role/aktif dicatat trigger sebagai insert/update pada user_memberships; undangan oleh Edge Function sebagai invite_user.
  const roleAudit = db.audit.filter((a) => a.table_name === 'user_memberships' || a.action === 'invite_user' || a.action === 'reset_password').slice(0, 8);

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
                  <p className="truncate text-[12.5px] text-muted">{isUsernameAccount(p.email) ? <><AtSign className="mr-0.5 inline size-3.5 align-[-2px]" />{accountName(p.email)}</> : p.email} · Rumah {L.household(r?.household_id)?.house_number ?? '—'}</p>
                </div>
                <Select aria-label={`Role ${p.full_name}`} value={m.role} disabled={!m.is_active} onChange={(e) => setPending({ user: m.user_id, role: e.target.value as Role })} className="h-10 w-[150px] text-[13.5px]">
                  {ROLES.map((x) => <option key={x} value={x}>{ROLE_LABEL[x]}</option>)}
                </Select>
                {m.user_id !== me.userId && m.is_active && isUsernameAccount(p.email) ? (
                  <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setReset({ user: m.user_id, name: p.full_name, username: accountName(p.email) })}>Atur ulang sandi</Button>
                ) : null}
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
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} icon={RotateCcw} title="Buat kata sandi awal baru?" confirmLabel="Buat kata sandi baru"
        message={reset ? <>Kata sandi lama <b>{reset.name}</b> (username <b>{reset.username}</b>) tidak berlaku lagi. Warga masuk dengan kata sandi awal yang baru lalu wajib menggantinya. Dicatat di audit log.</> : null}
        onConfirm={async () => {
          const target = reset!;
          const r = await actions.resetAccountPassword(target.user);
          setReset(null);
          if (!r.ok) return toast(r.error, 'error');
          setResetDone({ name: target.name, username: target.username, password: r.data.tempPassword });
        }} />
      <Modal open={!!resetDone} onClose={() => setResetDone(null)} labelledBy={resetId} wide>
        {resetDone ? (
          <DialogShell id={resetId} title="Kata sandi awal baru" sub={`Untuk ${resetDone.name}.`} icon={KeyRound} tone="green" onClose={() => setResetDone(null)}
            footer={<Button type="button" onClick={() => setResetDone(null)}>Selesai</Button>}>
            <CredentialPanel username={resetDone.username} password={resetDone.password} />
          </DialogShell>
        ) : null}
      </Modal>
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

/** Saran username dari nama: huruf kecil, kata dipisah titik, maks 30 karakter. */
function suggestUsername(name: string) {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
  return base.slice(0, 30).replace(/[._-]+$/, '');
}

/** Username + kata sandi awal yang tampil sekali, dengan tombol salin. */
export function CredentialPanel({ username, password }: { username: string; password: string }) {
  const toast = useToast();
  const copy = () => {
    void navigator.clipboard?.writeText(`Username: ${username}\nKata sandi awal: ${password}`);
    toast('Username dan kata sandi awal disalin');
  };
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-success/40 bg-success-soft p-4 text-success-ink">
        <p className="flex items-center gap-2 text-[14px] font-bold"><CheckCircle2 className="size-[18px]" />Berikan data masuk ini langsung ke warga</p>
        <dl className="mt-3 grid gap-2 text-[14px] sm:grid-cols-2">
          <div className="rounded-xl bg-card px-3.5 py-2.5 text-ink"><dt className="text-[12px] font-medium text-muted">Username</dt><dd className="font-mono text-[15px] font-semibold break-all">{username}</dd></div>
          <div className="rounded-xl bg-card px-3.5 py-2.5 text-ink"><dt className="text-[12px] font-medium text-muted">Kata sandi awal</dt><dd className="font-mono text-[15px] font-semibold break-all">{password}</dd></div>
        </dl>
      </div>
      <Button type="button" variant="secondary" icon={Copy} onClick={copy} className="w-full sm:w-auto">Salin username & kata sandi</Button>
      <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-muted">
        <li>Kata sandi awal hanya tampil sekali ini. Bila lupa dicatat, buat yang baru lewat <b className="text-ink">Atur ulang sandi</b>.</li>
        <li>Warga masuk dengan username di halaman masuk, lalu wajib membuat kata sandi sendiri.</li>
        <li>Jangan kirim lewat grup. Berikan langsung atau lewat pesan pribadi.</li>
      </ul>
    </div>
  );
}

function InviteForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const L = useLookups();
  const id = useId();
  const empty = { resident: '', role: 'warga' as Role, method: 'email' as 'email' | 'username', email: '', username: '' };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ username: string; password: string; name: string } | null>(null);
  useEffect(() => { if (open) (setF(empty), setErr(''), setDone(null)); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = f.resident ? L.resident(f.resident) : undefined;
  const forWho = picked ? `Untuk ${picked.full_name} · Rumah ${L.household(picked.household_id)?.house_number ?? '—'}` : 'Pilih warga dulu di daftar atas.';
  const pick = (resident: string) => {
    const r = L.resident(resident);
    // Username diisi otomatis dari nama selama belum diketik sendiri.
    setF((x) => ({ ...x, resident, username: x.username && x.username !== suggestUsername(L.resident(x.resident)?.full_name ?? '') ? x.username : suggestUsername(r?.full_name ?? '') }));
    setErr('');
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await actions.createAccount(f.resident, f.role, f.method === 'email' ? { email: f.email } : { username: f.username });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    if (r.data.tempPassword) return setDone({ username: r.data.username ?? f.username, password: r.data.tempPassword, name: picked?.full_name ?? '' });
    toast(r.data.emailSent ? 'Akun dibuat. Email "Atur kata sandi" dikirim ke warga.' : `Akun dibuat, tetapi email belum terkirim: ${r.data.emailError}`, r.data.emailSent ? 'success' : 'error');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} labelledBy={id} wide>
      {done ? (
        <DialogShell id={id} title="Akun dibuat" sub={`Akun ${done.name} memakai username dan kata sandi awal.`} icon={UserPlus} tone="green" onClose={onClose}
          footer={<Button type="button" onClick={onClose}>Selesai</Button>}>
          <CredentialPanel username={done.username} password={done.password} />
        </DialogShell>
      ) : (
      <form onSubmit={submit} noValidate>
        <DialogShell id={id} title="Buat akun warga" sub="Akun ditautkan ke data warga agar dapat melihat tagihan & surat keluarganya." icon={UserPlus} onClose={onClose}
          footer={<><Button type="button" variant="secondary" onClick={onClose}>Batal</Button><Button type="submit" loading={busy}>Buat akun</Button></>}>
          <div className="space-y-4">
            <FamilyPicker value={f.resident} onChange={pick} />
            <Field label="Cara masuk">
              <Choice name="Cara masuk" value={f.method} onChange={(method) => (setF({ ...f, method }), setErr(''))} options={[
                { value: 'email', label: 'Email', icon: Mail },
                { value: 'username', label: 'Username', icon: AtSign },
              ]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              {f.method === 'email' ? (
                <Field label="Email" required hint={`${forWho}. Warga menerima email "Atur kata sandi".`}>
                  <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nama@email.com" />
                </Field>
              ) : (
                <Field label="Username" required hint={`${forWho}. Huruf kecil, angka, titik, garis bawah, atau tanda hubung (3–30).`}>
                  <Input value={f.username} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={30}
                    onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s+/g, '.') })} placeholder="budi.santoso" />
                </Field>
              )}
              <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{ROLES.filter((r) => r !== 'ketua_rt').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
            </div>
            {f.method === 'username' ? (
              <p className="rounded-xl bg-panel px-3.5 py-2.5 text-[12.5px] text-muted">Untuk warga tanpa email. Kata sandi awal dibuat otomatis dan tampil sekali setelah akun dibuat; warga wajib menggantinya saat pertama masuk. Bila lupa kata sandi, Ketua RT membuatkan yang baru.</p>
            ) : null}
            {err ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[13.5px] font-medium text-danger-ink">{err}</p> : null}
          </div>
        </DialogShell>
      </form>
      )}
    </Modal>
  );
}
