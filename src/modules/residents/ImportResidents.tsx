import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CircleCheckBig, FileSpreadsheet, FileDown, TriangleAlert, Upload } from 'lucide-react';
import { Modal, useToast } from '@/motion';
import { Badge, Button, Spinner } from '@/components/ui/primitives';
import { DialogShell } from '@/components/ui/DialogShell';
import { useDatabase } from '@/hooks/useData';
import { actions } from '@/stores/db.store';
import { checkRows, downloadTemplate, readSheet, type CheckedRow } from '@/lib/residentImport';
import { maskId } from '@/lib/format';

type Result = { created: number; skipped: number; errors: { row: number; message: string }[] };

/** Impor data warga dari Excel: unduh template → pilih file → periksa → impor. */
export function ImportResidents({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDatabase();
  const toast = useToast();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<string>('');
  const [raw, setRaw] = useState<Awaited<ReturnType<typeof readSheet>> | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'' | 'read' | 'import' | 'template'>('');
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (open) (setFile(''), setRaw(null), setErr(''), setResult(null), setBusy(''));
  }, [open]);

  // Diperiksa ulang terhadap data terbaru (mis. setelah impor sebagian).
  const rows: CheckedRow[] = useMemo(() => (raw ? checkRows(raw.raw, db) : []), [raw, db]);
  const ready = rows.filter((r) => !r.errors.length && !r.skip);
  const skipped = rows.filter((r) => !r.errors.length && r.skip);
  const bad = rows.filter((r) => r.errors.length);
  const newHouses = ready.filter((r) => r.newHouse).length;
  const newKks = ready.filter((r) => r.newKk).length;

  const pick = async (f?: File) => {
    if (!f) return;
    setBusy('read');
    setErr('');
    setResult(null);
    try {
      const parsed = await readSheet(f);
      if (!parsed.raw.length) throw new Error('Tidak ada baris data di bawah judul kolom.');
      setRaw(parsed);
      setFile(f.name);
    } catch (e) {
      setRaw(null);
      setErr((e as Error).message || 'File tidak bisa dibaca. Pastikan formatnya .xlsx, .xls, atau .csv.');
    } finally {
      setBusy('');
      if (input.current) input.current.value = '';
    }
  };

  const run = async () => {
    setBusy('import');
    const r = await actions.importResidents(ready.map((x) => x.data));
    setBusy('');
    if (!r.ok) return setErr(r.error);
    const res: Result = {
      created: r.data.filter((x) => x.result === 'created').length,
      skipped: r.data.filter((x) => x.result === 'skipped').length,
      errors: r.data.filter((x) => x.result === 'error').map((x) => ({ row: x.row_no, message: x.message ?? 'Data tidak valid' })),
    };
    setResult(res);
    setRaw(null);
    toast(`${res.created} warga berhasil diimpor`, res.created ? 'success' : 'error');
  };

  const template = async () => {
    setBusy('template');
    try {
      await downloadTemplate();
    } catch {
      setErr('Template gagal dibuat. Coba lagi.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal open={open} onClose={onClose} labelledBy={id} wide>
      <DialogShell id={id} title="Impor data warga dari Excel" sub="Rumah dan KK yang belum ada dibuat otomatis. Warga yang NIK-nya sudah terdaftar dilewati, tidak ditimpa." icon={FileSpreadsheet} onClose={onClose}
        footer={result ? <Button onClick={onClose}>Selesai</Button> : <>
          <Button type="button" variant="secondary" onClick={onClose}>Batal</Button>
          <Button type="button" icon={Upload} disabled={!ready.length || !!busy} loading={busy === 'import'} onClick={run}>
            {ready.length ? `Impor ${ready.length} warga` : 'Impor'}
          </Button>
        </>}>
        <div className="space-y-5">
          {result ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-2xl bg-success-soft px-4 py-3.5 text-success-ink">
                <CircleCheckBig className="size-6 shrink-0" />
                <p className="text-[14px]"><b>{result.created} warga</b> berhasil diimpor{result.skipped ? `, ${result.skipped} dilewati karena sudah terdaftar` : ''}.</p>
              </div>
              {result.errors.length ? <Problems title="Ditolak oleh database" items={result.errors.map((e) => ({ row: e.row, name: '', messages: [e.message] }))} /> : null}
              <p className="text-[12.5px] text-muted">Periksa hasilnya di Data Warga dan Rumah & KK. Kepala keluarga terisi dari baris berhubungan "Kepala Keluarga".</p>
            </div>
          ) : (
            <>
              <ol className="space-y-2 text-[13.5px] text-ink-2">
                <li><b className="text-ink">1.</b> Unduh template, isi satu baris per warga. Kolom NIK dan No. KK sudah berformat Teks agar 16 digitnya tidak berubah.</li>
                <li><b className="text-ink">2.</b> Pilih file yang sudah diisi. Aplikasi memeriksa setiap baris sebelum disimpan.</li>
                <li><b className="text-ink">3.</b> Periksa ringkasan, lalu tekan <b className="text-ink">Impor</b>. Baris bermasalah tidak ikut diimpor.</li>
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" icon={FileDown} loading={busy === 'template'} onClick={template}>Unduh template</Button>
              </div>

              <button type="button" onClick={() => input.current?.click()} disabled={!!busy}
                className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-line p-4 text-left transition-colors hover:border-primary disabled:cursor-wait">
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">{busy === 'read' ? <Spinner /> : <FileSpreadsheet className="size-6" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{file || 'Pilih file Excel'}</span>
                  <span className="block text-[12.5px] text-muted">{file ? 'Ketuk untuk memilih file lain' : '.xlsx, .xls, atau .csv · maks 2.000 baris'}</span>
                </span>
              </button>
              <input ref={input} type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />

              {raw ? (
                <div className="space-y-3">
                  {raw.missingColumns.length ? (
                    <p className="rounded-xl bg-danger-soft px-4 py-3 text-[13px] text-danger-ink">Kolom wajib tidak ditemukan: <b>{raw.missingColumns.join(', ')}</b>. Gunakan template agar judul kolom dikenali.</p>
                  ) : null}
                  {raw.unknownColumns.length ? (
                    <p className="rounded-xl bg-panel px-4 py-3 text-[12.5px] text-muted">Kolom ini diabaikan karena tidak dikenali: {raw.unknownColumns.join(', ')}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="green">{ready.length} siap diimpor</Badge>
                    {skipped.length ? <Badge tone="gray">{skipped.length} sudah terdaftar</Badge> : null}
                    {bad.length ? <Badge tone="red">{bad.length} bermasalah</Badge> : null}
                    {newHouses ? <Badge tone="blue">{newHouses} rumah baru</Badge> : null}
                    {newKks ? <Badge tone="blue">{newKks} KK baru</Badge> : null}
                  </div>
                  {bad.length ? <Problems title="Baris bermasalah (tidak diimpor)" items={bad.map((r) => ({ row: r.data.row, name: r.data.full_name, messages: r.errors }))} /> : null}
                  {skipped.length ? (
                    <details className="rounded-xl border border-line px-4 py-3 text-[13px]">
                      <summary className="cursor-pointer font-semibold text-ink-2">Lihat {skipped.length} baris yang dilewati</summary>
                      <ul className="mt-2 space-y-1 text-muted">
                        {skipped.slice(0, 100).map((r) => <li key={r.data.row}>Baris {r.data.row} · {r.data.full_name || '—'} · NIK {maskId(r.data.nik)} — {r.skip}</li>)}
                      </ul>
                    </details>
                  ) : null}
                </div>
              ) : null}
              {err ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[13.5px] font-medium text-danger-ink">{err}</p> : null}
            </>
          )}
        </div>
      </DialogShell>
    </Modal>
  );
}

function Problems({ title, items }: { title: string; items: { row: number; name: string; messages: string[] }[] }) {
  return (
    <div className="rounded-xl border border-line">
      <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] font-semibold text-warn-ink"><TriangleAlert className="size-4" />{title}</p>
      <ul className="max-h-[240px] divide-y divide-line overflow-y-auto">
        {items.slice(0, 200).map((p) => (
          <li key={p.row} className="px-4 py-2.5 text-[13px]">
            <span className="font-semibold text-ink">Baris {p.row}{p.name ? ` · ${p.name}` : ''}</span>
            <ul className="mt-0.5 list-disc pl-5 text-ink-2">{p.messages.map((m) => <li key={m}>{m}</li>)}</ul>
          </li>
        ))}
      </ul>
      {items.length > 200 ? <p className="border-t border-line px-4 py-2 text-[12px] text-muted">…dan {items.length - 200} baris lain. Perbaiki yang di atas dulu.</p> : null}
    </div>
  );
}
