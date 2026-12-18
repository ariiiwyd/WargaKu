import { useEffect } from 'react';
import { BellOff, BellRing, Send } from 'lucide-react';
import { useToast } from '@/motion';
import { Badge, Button, Card, CardHeader, cx } from '@/components/ui/primitives';
import { InstallButton } from '@/components/install/InstallApp';
import { usePush } from '@/lib/push';

const ON_HINT = 'Tagihan, status surat, pengaduan, dan pengumuman muncul di HP walau WargaKu sedang ditutup.';

/** Kartu pengaturan notifikasi HP (Pengaturan → Aplikasi). */
export function PushCard({ className }: { className?: string }) {
  const { state, busy, refresh, enable, disable, test } = usePush();
  const toast = useToast();
  useEffect(() => void refresh(), [refresh]);

  const turnOn = async () => {
    const err = await enable();
    toast(err ?? 'Notifikasi HP aktif', err ? 'error' : 'success');
  };

  return (
    <Card data-card className={className}>
      <CardHeader title="Notifikasi di HP" sub="Untuk perangkat yang sedang Anda pakai" icon={BellRing}
        action={state === 'on' ? <Badge tone="green" dot>Aktif</Badge> : state === 'off' ? <Badge tone="gray">Mati</Badge> : null} />
      <div className="space-y-3 px-5 pb-5 text-[13.5px] leading-relaxed text-ink-2">
        {state === 'loading' ? <p className="text-muted">Memeriksa perangkat…</p> : null}
        {state === 'unsupported' ? <p>Browser ini belum mendukung notifikasi. Gunakan Chrome di Android, atau Chrome/Edge/Safari terbaru di komputer.</p> : null}
        {state === 'needs-install' ? (
          <>
            <p>Di iPhone/iPad, notifikasi hanya bisa diterima dari WargaKu yang dipasang di layar utama (iOS 16.4 atau lebih baru). Pasang dulu, buka WargaKu dari ikonnya, lalu aktifkan di halaman ini.</p>
            <InstallButton />
          </>
        ) : null}
        {state === 'blocked' ? (
          <p>Notifikasi diblokir untuk WargaKu. Buka pengaturan situs di browser (ikon gembok di samping alamat) atau Pengaturan HP → Notifikasi, izinkan, lalu muat ulang halaman.</p>
        ) : null}
        {state === 'off' ? (
          <>
            <p>{ON_HINT}</p>
            <Button icon={BellRing} loading={busy} onClick={turnOn}>Aktifkan notifikasi</Button>
          </>
        ) : null}
        {state === 'on' ? (
          <>
            <p>{ON_HINT} Notifikasi berhenti di HP ini saat Anda menekan <b className="text-ink">Keluar</b>.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={Send} disabled={busy} onClick={async () => {
                const err = await test();
                toast(err ?? 'Notifikasi percobaan dikirim', err ? 'error' : 'success');
              }}>Kirim percobaan</Button>
              <Button variant="ghost" icon={BellOff} disabled={busy} onClick={async () => {
                const err = await disable();
                toast(err ?? 'Notifikasi HP dimatikan', err ? 'error' : 'success');
              }}>Matikan</Button>
            </div>
          </>
        ) : null}
      </div>
    </Card>
  );
}

/** Ajakan ringkas di halaman Notifikasi, hanya saat notifikasi HP bisa diaktifkan tapi belum. */
export function PushPrompt({ className }: { className?: string }) {
  const { state, busy, refresh, enable } = usePush();
  const toast = useToast();
  useEffect(() => void refresh(), [refresh]);
  if (state !== 'off') return null;
  return (
    <div data-fade className={cx('flex items-center gap-3 rounded-2xl border border-line bg-card p-3.5 shadow-sm', className)}>
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-ink"><BellRing className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-bold text-ink">Terima notifikasi di HP</p>
        <p className="text-[12.5px] text-muted">Tagihan dan status surat langsung muncul tanpa membuka aplikasi.</p>
      </div>
      <Button size="sm" loading={busy} onClick={async () => {
        const err = await enable();
        toast(err ?? 'Notifikasi HP aktif', err ? 'error' : 'success');
      }}>Aktifkan</Button>
    </div>
  );
}
