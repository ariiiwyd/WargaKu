import { useMemo, useState } from 'react';
import { BellRing, CircleCheckBig, MessageCircle, TriangleAlert } from 'lucide-react';
import { useToast } from '@/motion';
import { Badge, Button, Card, EmptyState } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/DialogShell';
import { Pagination, SearchInput, Toolbar, useList } from '@/components/ui/list';
import { useDatabase, useLookups, useMe } from '@/hooks/useData';
import { actions } from '@/stores/db.store';
import { can, ROLE_LABEL } from '@/app/permissions';
import { dateShort, relative, rupiah } from '@/lib/format';
import { REMINDER_COOLDOWN_DAYS, arrearsList, invoiceLabel, remaining, reminderMessage, waNumber, type Arrears } from '@/lib/arrears';

/** Tab "Tunggakan": tagihan lewat jatuh tempo per keluarga, dengan pengingat aplikasi & WhatsApp. */
export function ArrearsTab() {
  const db = useDatabase();
  const me = useMe()!;
  const L = useLookups();
  const toast = useToast();
  const manage = can(me.role, 'dues.manage');
  const rows = useMemo(() => arrearsList(db), [db]);
  const list = useList(rows, { search: (a) => `${a.household.house_number} ${L.headOf(a.household)?.full_name ?? ''}`, pageSize: 12 });
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const ready = rows.filter((a) => !a.cooling);
  const total = rows.reduce((s, a) => s + a.total, 0);
  const count = rows.reduce((s, a) => s + a.invoices.length, 0);

  const contact = (a: Arrears) => {
    const head = L.headOf(a.household);
    const phone = waNumber(head?.phone) ?? db.residents.filter((r) => r.household_id === a.household.id && r.is_active).map((r) => waNumber(r.phone)).find(Boolean) ?? null;
    return { name: head?.full_name ?? `Keluarga rumah ${a.household.house_number}`, phone };
  };

  const remind = async (a: Arrears) => {
    setBusy(a.household.id);
    const r = await actions.sendReminders([a.household.id]);
    setBusy(null);
    if (!r.ok) return toast(r.error, 'error');
    toast(r.data.sent ? 'Pengingat terkirim ke akun keluarga' : r.data.skipped[0]?.reason ?? 'Pengingat tidak dikirim', r.data.sent ? 'success' : 'error');
  };

  const whatsapp = (a: Arrears) => {
    const c = contact(a);
    if (!c.phone) return;
    const text = reminderMessage({
      name: c.name, houseNumber: a.household.house_number, rt: db.neighborhood, total: a.total,
      lines: a.invoices.map((i) => ({ label: invoiceLabel(L.duesType(i.dues_type_id)?.name, i), amount: remaining(i) })),
      sender: `${ROLE_LABEL[me.role]} RT ${db.neighborhood.rt_number}/RW ${db.neighborhood.rw_number}`,
    });
    // Dibuka langsung saat diklik agar tidak diblokir browser, lalu dicatat.
    window.open(`https://wa.me/${c.phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    void actions.sendReminders([a.household.id], 'whatsapp');
  };

  if (!rows.length) {
    return (
      <Card data-card>
        <EmptyState icon={CircleCheckBig} title="Tidak ada tunggakan" text="Semua tagihan yang sudah lewat jatuh tempo telah lunas atau dibatalkan." />
      </Card>
    );
  }

  return (
    <>
      <Card data-card className="mb-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-warn-soft text-warn-ink"><TriangleAlert className="size-5" /></span>
            <div>
              <p className="text-[13px] font-semibold text-muted">Total tunggakan</p>
              <p className="text-[22px] font-extrabold text-ink">{rupiah(total)}</p>
              <p className="text-[12.5px] text-muted">{rows.length} keluarga · {count} tagihan lewat jatuh tempo</p>
            </div>
          </div>
          {manage ? (
            <Button icon={BellRing} disabled={!ready.length} onClick={() => setAll(true)}
              title={ready.length ? undefined : `Semua keluarga sudah diingatkan dalam ${REMINDER_COOLDOWN_DAYS} hari terakhir`}>
              Ingatkan semua ({ready.length})
            </Button>
          ) : null}
        </div>
      </Card>

      <Toolbar>
        <SearchInput value={list.q} onChange={list.setQ} placeholder="Cari nomor rumah atau nama…" className="flex-1 sm:max-w-sm" />
      </Toolbar>

      <Card data-card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {list.rows.map((a) => {
            const c = contact(a);
            return (
              <li key={a.household.id} data-row className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-[14.5px] font-bold">
                    <span className="truncate">{c.name}</span>
                    <span className="text-[12.5px] font-semibold text-muted">Rumah {a.household.house_number}</span>
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2">
                    {a.invoices.map((i) => invoiceLabel(L.duesType(i.dues_type_id)?.name, i)).join(' · ')}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                    <Badge tone="orange">{a.invoices.length} tagihan</Badge>
                    <span>Jatuh tempo sejak {dateShort(a.oldestDue)}</span>
                    <span>· {a.lastAny ? `Diingatkan ${relative(a.lastAny.created_at)} lewat ${a.lastAny.channel === 'app' ? 'aplikasi' : 'WhatsApp'}` : 'Belum pernah diingatkan'}</span>
                  </p>
                </div>
                <p className="w-full text-[17px] font-extrabold text-ink sm:w-auto sm:text-right">{rupiah(a.total)}</p>
                {manage ? (
                  <div className="flex w-full gap-2 sm:w-auto">
                    <Button size="sm" variant="secondary" icon={MessageCircle} disabled={!c.phone} onClick={() => whatsapp(a)}
                      title={c.phone ? 'Buka WhatsApp dengan pesan pengingat' : 'Nomor HP keluarga ini belum diisi'} className="flex-1 sm:flex-none">
                      WhatsApp
                    </Button>
                    <Button size="sm" variant="soft" icon={BellRing} loading={busy === a.household.id} disabled={a.cooling || !!busy} onClick={() => remind(a)}
                      title={a.cooling ? `Sudah diingatkan lewat aplikasi dalam ${REMINDER_COOLDOWN_DAYS} hari terakhir` : 'Kirim notifikasi ke akun keluarga'} className="flex-1 sm:flex-none">
                      Ingatkan
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        <Pagination {...list} unit="keluarga" />
      </Card>
      {manage ? (
        <p className="mt-3 text-[12.5px] text-muted">
          Pengingat lewat aplikasi muncul di notifikasi akun keluarga, paling sering sekali per {REMINDER_COOLDOWN_DAYS} hari. Tombol WhatsApp membuka pesan berisi rincian tagihan
          di HP Anda; periksa dulu sebelum mengirim.
        </p>
      ) : null}

      <ConfirmDialog open={all} onClose={() => setAll(false)} icon={BellRing} title="Kirim pengingat ke semua?" confirmLabel={`Kirim ke ${ready.length} keluarga`}
        message={<>Notifikasi pengingat dikirim ke akun <b>{ready.length} keluarga</b> yang menunggak. Keluarga yang sudah diingatkan dalam {REMINDER_COOLDOWN_DAYS} hari terakhir dilewati.</>}
        onConfirm={async () => {
          const r = await actions.sendReminders(ready.map((a) => a.household.id));
          if (!r.ok) return (toast(r.error, 'error'), false);
          toast(`Pengingat terkirim ke ${r.data.sent} keluarga${r.data.skipped.length ? `, ${r.data.skipped.length} dilewati` : ''}`);
          setAll(false);
        }} />
    </>
  );
}
