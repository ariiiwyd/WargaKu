import { useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { useToast } from '@/motion';
import { Button, Skeleton, Spinner, cx } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/DialogShell';
import { useMe } from '@/hooks/useData';
import { actions } from '@/stores/db.store';
import { prepareProof, safeFileName, type PreparedFile } from '@/lib/image';
import { signedUrl } from '@/lib/supabase';
import { dateTime } from '@/lib/format';
import type { LetterAttachment, LetterRequest } from '@/types/models';

export const MAX_ATTACHMENTS = 5;
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const isPdf = (name: string) => name.toLowerCase().endsWith('.pdf');

/** Siapkan beberapa file sekaligus; gambar diperkecil, PDF maks 5 MB. */
async function prepareAll(list: FileList | null, room: number) {
  const files = Array.from(list ?? []).slice(0, Math.max(room, 0));
  const out: PreparedFile[] = [];
  for (const f of files) out.push(await prepareProof(f));
  return out;
}

/** Pilih lampiran sebelum permohonan dikirim (belum diunggah). */
export function AttachmentPicker({ files, onChange, note, required }: { files: PreparedFile[]; onChange: (f: PreparedFile[]) => void; note: string; required: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const room = MAX_ATTACHMENTS - files.length;
  const latest = useRef(files);
  latest.current = files;
  useEffect(() => () => latest.current.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []);

  const add = async (list: FileList | null) => {
    setBusy(true);
    setErr('');
    try {
      if ((list?.length ?? 0) > room) setErr(`Maksimal ${MAX_ATTACHMENTS} lampiran; sebagian file tidak ditambahkan.`);
      onChange([...files, ...(await prepareAll(list, room))]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const remove = (i: number) => {
    const f = files[i];
    if (f?.preview) URL.revokeObjectURL(f.preview);
    onChange(files.filter((_, j) => j !== i));
  };

  return (
    <div data-field>
      <p className="text-[13px] font-semibold text-ink-2">Lampiran{required ? <span className="text-danger"> *</span> : null}</p>
      <p className="mb-2 text-[12.5px] text-muted">
        {note ? `${note}. ` : ''}Foto (JPG/PNG) atau PDF, maks {MAX_ATTACHMENTS} file. Hanya pengurus surat dan keluarga Anda yang bisa melihatnya.
      </p>
      {files.length ? (
        <ul className="mb-2 divide-y divide-line rounded-xl border border-line">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-3 px-3 py-2">
              {f.preview ? <img src={f.preview} alt="" className="size-10 rounded-lg object-cover" /> : <span className="grid size-10 place-items-center rounded-lg bg-primary-soft text-primary"><FileText className="size-5" /></span>}
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{safeFileName(f.name)}</span>
              <Button type="button" size="sm" variant="ghost" icon={X} aria-label={`Batalkan ${safeFileName(f.name)}`} onClick={() => remove(i)} />
            </li>
          ))}
        </ul>
      ) : null}
      {room > 0 ? (
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-line p-3.5 text-left transition-colors hover:border-primary disabled:cursor-wait">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">{busy ? <Spinner /> : <Paperclip className="size-5" />}</span>
          <span className="text-[13.5px] font-semibold">{files.length ? 'Tambah lampiran lain' : 'Pilih atau foto dokumen'}</span>
        </button>
      ) : null}
      <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => add(e.target.files)} />
      {err ? <p className="mt-2 text-[12.5px] font-medium text-danger-ink">{err}</p> : null}
    </div>
  );
}

/** Lampiran yang sudah tersimpan di permohonan; bisa ditambah/dihapus selama belum diteruskan. */
export function AttachmentList({ letter, editable }: { letter: LetterRequest; editable: boolean }) {
  const me = useMe()!;
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<LetterAttachment | null>(null);
  const room = MAX_ATTACHMENTS - letter.attachments.length;
  if (!letter.attachments.length && !editable) return null;

  const add = async (list: FileList | null) => {
    setBusy(true);
    try {
      const files = await prepareAll(list, room);
      if (!files.length) return;
      const r = await actions.addLetterAttachments(letter.id, files);
      files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
      toast(r.ok ? 'Lampiran ditambahkan' : r.error, r.ok ? 'success' : 'error');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section data-sheet-item>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink-2">Lampiran ({letter.attachments.length})</p>
        {editable && room > 0 ? <Button size="sm" variant="secondary" icon={Plus} loading={busy} onClick={() => input.current?.click()}>Tambah</Button> : null}
      </div>
      {letter.attachments.length ? (
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {letter.attachments.map((a) => (
            <AttachmentTile key={a.id} a={a} onRemove={editable && a.uploaded_by === me.userId ? () => setRemoving(a) : undefined} />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-panel px-3.5 py-2.5 text-[12.5px] text-muted">Belum ada lampiran. Tambahkan foto atau PDF dokumen pendukung bila diminta.</p>
      )}
      <input ref={input} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => add(e.target.files)} />
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} tone="red" icon={Trash2} title="Hapus lampiran?" confirmLabel="Hapus"
        message={removing ? <>Lampiran <b>{removing.name}</b> dihapus dari permohonan ini.</> : null}
        onConfirm={async () => {
          const r = await actions.removeLetterAttachment(letter.id, removing!.id);
          toast(r.ok ? 'Lampiran dihapus' : r.error, r.ok ? 'success' : 'error');
          if (!r.ok) return false;
          setRemoving(null);
        }} />
    </section>
  );
}

function AttachmentTile({ a, onRemove }: { a: LetterAttachment; onRemove?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const pdf = isPdf(a.path);
  useEffect(() => {
    let alive = true;
    signedUrl('letter-attachments', a.path, 300).then((u) => alive && setUrl(u)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [a.path]);

  return (
    <li className="group relative overflow-hidden rounded-xl border border-line bg-card">
      <a href={url ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!url} title={`Buka ${a.name}`}
        className={cx('block', !url && 'pointer-events-none')}>
        <span className="grid aspect-[4/3] place-items-center bg-panel">
          {failed ? <span className="px-2 text-center text-[12px] text-danger-ink">Tidak dapat dimuat</span>
            : !url ? <Skeleton className="size-full rounded-none" />
            : pdf ? <FileText className="size-8 text-primary" />
            : <img src={url} alt={a.name} className="size-full object-cover" />}
        </span>
        <span className="block px-2.5 py-2">
          <span className="block truncate text-[12.5px] font-semibold">{a.name}</span>
          <span className="block text-[11.5px] text-muted">{dateTime(a.created_at)}</span>
        </span>
      </a>
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label={`Hapus ${a.name}`}
          className="absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-lg bg-card/90 text-ink-2 shadow-sm hover:text-danger">
          <Trash2 className="size-4" />
        </button>
      ) : null}
    </li>
  );
}
