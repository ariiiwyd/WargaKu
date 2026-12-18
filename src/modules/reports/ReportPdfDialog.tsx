import { useEffect, useId, useMemo, useState } from 'react';
import { CalendarRange, FileDown, Wallet } from 'lucide-react';
import { Modal, useToast } from '@/motion';
import { Button, Choice, Field, Select } from '@/components/ui/primitives';
import { DialogShell } from '@/components/ui/DialogShell';
import { useDatabase, useMe } from '@/hooks/useData';
import { can } from '@/app/permissions';
import { MONTHS, periodLabel, reportYears, type Period } from '@/lib/reports';

type Kind = 'rt' | 'finance';

/** Pilih jenis & periode laporan, lalu unduh PDF berkop RT. */
export function ReportPdfDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDatabase();
  const me = useMe()!;
  const toast = useToast();
  const id = useId();
  const fin = can(me.role, 'reports.finance');
  const years = useMemo(() => reportYears(db), [db]);
  const now = new Date();
  const [kind, setKind] = useState<Kind>('rt');
  const [p, setP] = useState<Period>({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) (setErr(''), setBusy(false));
  }, [open]);

  const run = async () => {
    setBusy(true);
    setErr('');
    try {
      const svc = await import('@/services/report.service');
      if (kind === 'finance') await svc.downloadFinanceReport(db, p);
      else await svc.downloadActivityReport(db, p, { names: can(me.role, 'reports.residents'), security: can(me.role, 'security.view'), cash: can(me.role, 'cash.view') });
      toast(`Laporan ${periodLabel(p)} diunduh`);
      onClose();
    } catch (e) {
      setErr((e as Error).message || 'Laporan gagal dibuat. Coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} labelledBy={id}>
      <DialogShell id={id} title="Unduh laporan PDF" sub="Berkop RT dan siap ditandatangani. Dihitung langsung dari data di aplikasi." icon={FileDown} onClose={onClose}
        footer={<>
          <Button type="button" variant="secondary" onClick={onClose}>Batal</Button>
          <Button type="button" icon={FileDown} loading={busy} onClick={run}>Unduh PDF</Button>
        </>}>
        <div className="space-y-4">
          {fin ? (
            <Field label="Jenis laporan">
              <Choice<Kind> name="Jenis laporan" value={kind} onChange={setKind}
                options={[{ value: 'rt', label: 'Laporan RT', icon: CalendarRange }, { value: 'finance', label: 'Keuangan', icon: Wallet }]} />
            </Field>
          ) : null}
          <p className="text-[13px] leading-relaxed text-ink-2">
            {kind === 'finance'
              ? 'Saldo awal dan akhir, pemasukan dan pengeluaran per kategori, iuran warga, dan rincian buku kas. Ditandatangani Ketua RT dan Bendahara.'
              : 'Kependudukan dan mutasi warga, layanan surat, pengaduan, kegiatan' + (can(me.role, 'security.view') ? ', keamanan' : '') + (can(me.role, 'cash.view') ? ', dan ringkasan kas' : '') + '. Ditandatangani Ketua RT dan Sekretaris. NIK dan No. KK tidak dicantumkan.'}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bulan" htmlFor={`${id}-m`}>
              <Select id={`${id}-m`} value={p.month ?? 0} onChange={(e) => setP({ ...p, month: Number(e.target.value) || null })}>
                <option value={0}>Satu tahun penuh</option>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </Select>
            </Field>
            <Field label="Tahun" htmlFor={`${id}-y`}>
              <Select id={`${id}-y`} value={p.year} onChange={(e) => setP({ ...p, year: Number(e.target.value) })}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </Select>
            </Field>
          </div>
          {err ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[13.5px] font-medium text-danger-ink">{err}</p> : null}
        </div>
      </DialogShell>
    </Modal>
  );
}
