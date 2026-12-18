import { useId, useRef, useState, type FormEvent } from 'react';
import { FileDown, FileText, Plus, Trash2 } from 'lucide-react';
import { Modal, useToast } from '@/motion';
import { Badge, Button, Card, Field, Input, Textarea, cx } from '@/components/ui/primitives';
import { ConfirmDialog, DialogShell } from '@/components/ui/DialogShell';
import { useDatabase } from '@/hooks/useData';
import { actions } from '@/stores/db.store';
import { BUILTIN_TOKENS, FALLBACK_BODY, currentTemplate, fieldKey } from '@/lib/letterTemplate';
import { previewLetterType } from '@/services/letters.service';
import type { LetterField, LetterType } from '@/types/models';

interface Draft {
  id?: string;
  code: string;
  name: string;
  description: string;
  fields: LetterField[];
  body: string;
  attachment_note: string;
  attachment_required: boolean;
}

/** Tab "Jenis surat": Ketua RT & Sekretaris mengatur jenis surat, isian tambahan, dan kalimat isi surat. */
export function LetterTypesTab() {
  const db = useDatabase();
  const toast = useToast();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [toggle, setToggle] = useState<LetterType | null>(null);
  const used = (id: string) => db.letters.filter((l) => l.letter_type_id === id).length;
  const open = (t?: LetterType) =>
    setEdit(t
      ? { id: t.id, code: t.code, name: t.name, description: t.description, fields: t.fields, body: currentTemplate(db.letterTemplates, t.id)?.body ?? FALLBACK_BODY, attachment_note: t.attachment_note, attachment_required: t.attachment_required }
      : { code: '', name: '', description: '', fields: [], body: '', attachment_note: '', attachment_required: false });

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {db.letterTypes.map((t) => {
          const tpl = currentTemplate(db.letterTemplates, t.id);
          return (
            <Card key={t.id} data-card className={cx('flex flex-col p-5', !t.is_active && 'opacity-70')}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[15px] font-bold">{t.name}</p>
                  <p className="mt-0.5 text-[13px] text-muted">{t.description || 'Tanpa keterangan'}</p>
                </div>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <Badge tone={t.is_active ? 'green' : 'gray'}>{t.is_active ? 'Aktif' : 'Nonaktif'}</Badge>
                  <Badge tone="blue" className="font-mono">{t.code}</Badge>
                </span>
              </div>
              <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-ink-2">{tpl?.body ?? 'Belum ada isi surat; memakai kalimat umum.'}</p>
              <p className="mt-3 text-[12px] text-muted">
                {t.fields.length ? `${t.fields.length} isian tambahan` : 'Tanpa isian tambahan'}{t.attachment_note ? ` · lampiran ${t.attachment_required ? 'wajib' : 'opsional'}` : ''} · {used(t.id)} permohonan{tpl ? ` · isi versi ${tpl.version}` : ''}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <Button size="sm" variant="secondary" onClick={() => open(t)}>Ubah</Button>
                <Button size="sm" variant="ghost" onClick={() => setToggle(t)}>{t.is_active ? 'Nonaktifkan' : 'Aktifkan'}</Button>
              </div>
            </Card>
          );
        })}
        <button data-card onClick={() => open()} className="grid min-h-[200px] place-items-center rounded-[18px] border-2 border-dashed border-line text-[14px] font-semibold text-muted hover:border-primary hover:text-primary">
          <span className="flex flex-col items-center gap-2"><Plus className="size-6" />Tambah jenis surat</span>
        </button>
      </div>

      <LetterTypeForm draft={edit} onClose={() => setEdit(null)} />

      <ConfirmDialog open={!!toggle} onClose={() => setToggle(null)} tone={toggle?.is_active ? 'red' : 'green'} icon={FileText}
        title={toggle?.is_active ? 'Nonaktifkan jenis surat?' : 'Aktifkan jenis surat?'} confirmLabel={toggle?.is_active ? 'Nonaktifkan' : 'Aktifkan'}
        message={toggle?.is_active
          ? <>Warga tidak bisa lagi mengajukan <b>{toggle.name}</b>. Permohonan dan surat yang sudah ada tetap tersimpan dan bisa diunduh.</>
          : <>Warga bisa kembali mengajukan <b>{toggle?.name}</b>.</>}
        onConfirm={async () => {
          const r = await actions.setLetterTypeActive(toggle!.id, !toggle!.is_active);
          toast(r.ok ? 'Status jenis surat diperbarui' : r.error, r.ok ? 'success' : 'error');
          if (!r.ok) return false;
          setToggle(null);
        }} />
    </>
  );
}

function LetterTypeForm({ draft, onClose }: { draft: Draft | null; onClose: () => void }) {
  const db = useDatabase();
  const toast = useToast();
  const id = useId();
  const [f, setF] = useState<Draft | null>(draft);
  const [shown, setShown] = useState<Draft | null>(draft);
  const [newField, setNewField] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'preview'>('');
  const body = useRef<HTMLTextAreaElement>(null);
  if (draft !== shown) (setShown(draft), setF(draft), setNewField(''), setErr(''));

  const set = (patch: Partial<Draft>) => (setF((x) => (x ? { ...x, ...patch } : x)), setErr(''));
  const addField = () => {
    if (!f || !newField.trim()) return;
    set({ fields: [...f.fields, { key: fieldKey(newField, f.fields.map((x) => x.key)), label: newField.trim(), required: false }] });
    setNewField('');
  };
  const insertToken = (key: string) => {
    const el = body.current;
    if (!f || !el) return;
    const token = `{${key}}`;
    const start = el.selectionStart ?? f.body.length, end = el.selectionEnd ?? start;
    set({ body: f.body.slice(0, start) + token + f.body.slice(end) });
    requestAnimationFrame(() => (el.focus(), el.setSelectionRange(start + token.length, start + token.length)));
  };
  const asType = (x: Draft): LetterType => ({ id: x.id ?? 'baru', code: x.code.trim().toUpperCase(), name: x.name.trim() || 'Surat Keterangan', description: x.description, fields: x.fields, attachment_note: x.attachment_note, attachment_required: x.attachment_required, is_active: true });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!f) return;
    setBusy('save');
    const r = await actions.saveLetterType(f);
    setBusy('');
    if (!r.ok) return setErr(r.error);
    toast(f.id ? 'Jenis surat diperbarui' : 'Jenis surat ditambahkan');
    onClose();
  };
  const preview = async () => {
    if (!f) return;
    if (f.body.trim().length < 20) return setErr('Tulis isi surat dulu (minimal 20 karakter) untuk melihat contoh.');
    setBusy('preview');
    try {
      await previewLetterType(db.neighborhood, asType(f), f.body);
    } catch (e) {
      setErr((e as Error).message || 'Contoh surat gagal dibuat');
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal open={!!draft} onClose={onClose} labelledBy={id} wide>
      {f ? (
        <form onSubmit={save} noValidate>
          <DialogShell id={id} title={f.id ? 'Ubah jenis surat' : 'Jenis surat baru'} sub="Atur nama, isian yang diminta dari pemohon, dan kalimat isi surat." icon={FileText} onClose={onClose}
            footer={<>
              <Button type="button" variant="secondary" icon={FileDown} loading={busy === 'preview'} disabled={!!busy} onClick={preview} className="mr-auto">Unduh contoh</Button>
              <Button type="button" variant="ghost" onClick={onClose}>Batal</Button>
              <Button type="submit" loading={busy === 'save'} disabled={!!busy}>Simpan</Button>
            </>}>
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                <Field label="Nama surat" required><Input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Surat Keterangan Kelahiran" /></Field>
                <Field label="Kode" required hint={f.id ? 'Tidak bisa diubah' : '2–10 huruf/angka'}>
                  <Input value={f.code} disabled={!!f.id} maxLength={10} className="font-mono uppercase" placeholder="SKK"
                    onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
                </Field>
              </div>
              <Field label="Keterangan singkat" hint="Tampil di pilihan jenis surat saat warga mengajukan">
                <Input value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="Untuk pengurusan akta kelahiran" />
              </Field>

              <div data-field>
                <p className="text-[13px] font-semibold text-ink-2">Isian tambahan dari pemohon</p>
                <p className="mb-2.5 text-[12.5px] text-muted">Data selain nama, NIK, alamat, dan keperluan, misalnya nama bayi atau alamat usaha. Tampil di surat di bawah data diri.</p>
                {f.fields.length ? (
                  <ul className="mb-2.5 divide-y divide-line rounded-xl border border-line">
                    {f.fields.map((x, i) => (
                      <li key={x.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                        <Input aria-label="Nama isian" value={x.label} className="h-10 min-w-0 flex-1 text-[13.5px]"
                          onChange={(e) => set({ fields: f.fields.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) })} />
                        <code className="hidden rounded-md bg-panel px-1.5 py-0.5 text-[12px] text-muted sm:inline">{`{${x.key}}`}</code>
                        <label className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
                          <input type="checkbox" checked={x.required} className="size-4 accent-[var(--primary)]"
                            onChange={(e) => set({ fields: f.fields.map((y, j) => (j === i ? { ...y, required: e.target.checked } : y)) })} /> Wajib
                        </label>
                        <Button type="button" size="sm" variant="ghost" icon={Trash2} aria-label={`Hapus isian ${x.label}`} onClick={() => set({ fields: f.fields.filter((_, j) => j !== i) })} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex gap-2">
                  <Input value={newField} onChange={(e) => setNewField(e.target.value)} placeholder="Nama isian, mis. Nama bayi" className="h-10 flex-1 text-[13.5px]"
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addField())} />
                  <Button type="button" size="sm" variant="secondary" icon={Plus} onClick={addField} disabled={!newField.trim()} className="h-10">Tambah</Button>
                </div>
              </div>

              <div className="grid gap-2" data-field>
                <Field label="Lampiran yang diminta" hint="Kosongkan bila tidak perlu lampiran. Tampil di form pengajuan.">
                  <Input value={f.attachment_note} onChange={(e) => set({ attachment_note: e.target.value })} placeholder="Foto KTP dan Kartu Keluarga" />
                </Field>
                <label className="flex items-center gap-2 text-[13.5px] font-semibold text-ink-2">
                  <input type="checkbox" checked={f.attachment_required} className="size-4 accent-[var(--primary)]" onChange={(e) => set({ attachment_required: e.target.checked })} />
                  Wajib dilampirkan sebelum permohonan bisa dikirim
                </label>
              </div>

              <Field label="Isi surat" required htmlFor={`${id}-body`} hint="Muncul setelah data diri pemohon. Pisahkan paragraf dengan baris kosong.">
                <Textarea id={`${id}-body`} ref={body} value={f.body} onChange={(e) => set({ body: e.target.value })} className="min-h-[140px]"
                  placeholder="Orang tersebut di atas adalah benar warga kami yang …" />
              </Field>
              <div data-field>
                <p className="mb-2 text-[12.5px] text-muted">Ketuk untuk menyisipkan data yang terisi otomatis:</p>
                <div className="flex flex-wrap gap-1.5">
                  {[...BUILTIN_TOKENS, ...f.fields.filter((x) => x.label.trim()).map((x) => ({ key: x.key, label: x.label }))].map((t) => (
                    <button key={t.key} type="button" onClick={() => insertToken(t.key)}
                      className="rounded-full border border-line px-2.5 py-1 text-[12.5px] font-semibold text-ink-2 transition-colors hover:border-primary hover:text-primary">
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              {f.id ? <p className="rounded-xl bg-panel px-3.5 py-2.5 text-[12.5px] text-muted">Mengubah isi surat membuat versi baru. Surat yang sudah disetujui tetap memakai kalimat lamanya.</p> : null}
              {err ? <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[13.5px] font-medium text-danger-ink">{err}</p> : null}
            </div>
          </DialogShell>
        </form>
      ) : null}
    </Modal>
  );
}
