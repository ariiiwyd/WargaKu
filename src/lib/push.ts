import { create } from 'zustand';
import { friendlyError, supabase } from '@/lib/supabase';
import { useInstall } from '@/stores/install.store';

/**
 * Notifikasi push di perangkat ini.
 * - unsupported : browser tidak mendukung Web Push
 * - needs-install: iPhone/iPad — push hanya jalan dari aplikasi yang dipasang di layar utama
 * - blocked     : izin notifikasi ditolak di browser
 * - off / on    : belum/sudah aktif untuk akun ini di perangkat ini
 */
export type PushState = 'loading' | 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';

const supported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registration() {
  // Service worker hanya ada di build produksi; jangan menunggu selamanya.
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
  if (!reg) throw new Error('Notifikasi belum siap di perangkat ini. Muat ulang halaman lalu coba lagi.');
  return reg;
}

function keyBytes(base64url: string) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function publicKey() {
  const { data, error } = await supabase!.functions.invoke<{ publicKey?: string }>('send-push', { method: 'GET' });
  if (error || !data?.publicKey) throw new Error('Notifikasi HP belum disiapkan oleh pengelola aplikasi.');
  return data.publicKey;
}

interface PushStore {
  state: PushState;
  busy: boolean;
  refresh: () => Promise<void>;
  enable: () => Promise<string | null>;
  disable: () => Promise<string | null>;
  test: () => Promise<string | null>;
}

export const usePush = create<PushStore>()((set, get) => ({
  state: 'loading',
  busy: false,

  refresh: async () => {
    if (!supported()) {
      const { platform, standalone } = useInstall.getState();
      return set({ state: platform === 'ios' && !standalone ? 'needs-install' : 'unsupported' });
    }
    if (Notification.permission === 'denied') return set({ state: 'blocked' });
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      set({ state: sub && Notification.permission === 'granted' ? 'on' : 'off' });
    } catch {
      set({ state: 'off' });
    }
  },

  enable: async () => {
    if (!supabase || !supported()) return 'Browser ini belum mendukung notifikasi.';
    set({ busy: true });
    try {
      // Minta izin lebih dulu, selagi masih dalam ketukan pengguna (wajib di Safari).
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        set({ state: perm === 'denied' ? 'blocked' : 'off' });
        return perm === 'denied' ? 'Izin notifikasi ditolak. Izinkan dari pengaturan situs di browser.' : 'Izin notifikasi belum diberikan.';
      }
      const [reg, key] = await Promise.all([registration(), publicKey()]);
      let sub = await reg.pushManager.getSubscription();
      // Kunci server berganti → langganan lama harus diganti.
      const current = sub?.options.applicationServerKey;
      if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))) !== btoa(String.fromCharCode(...keyBytes(key)))) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      const j = sub.toJSON() as { endpoint: string; keys?: { p256dh?: string; auth?: string } };
      if (!j.keys?.p256dh || !j.keys.auth) throw new Error('Browser tidak memberikan kunci notifikasi. Coba lagi.');
      const { error } = await supabase.rpc('save_push_subscription', {
        p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent.slice(0, 300),
      });
      if (error) throw error;
      set({ state: 'on' });
      return null;
    } catch (e) {
      return e instanceof Error && !('code' in e) ? e.message : friendlyError(e);
    } finally {
      set({ busy: false });
    }
  },

  disable: async () => {
    set({ busy: true });
    try {
      await forgetPushDevice();
      set({ state: 'off' });
      return null;
    } catch (e) {
      return friendlyError(e);
    } finally {
      set({ busy: false });
    }
  },

  test: async () => {
    if (!supabase) return 'Aplikasi belum terhubung.';
    set({ busy: true });
    try {
      const { data, error } = await supabase.functions.invoke<{ sent?: number }>('send-push', { body: { test: true } });
      if (error) return 'Notifikasi percobaan gagal dikirim. Coba lagi.';
      if (!data?.sent) {
        // Langganan di server hilang (mis. dihapus karena kedaluwarsa): daftarkan ulang.
        await get().refresh();
        return 'Perangkat ini belum terdaftar. Tekan "Aktifkan notifikasi" lagi.';
      }
      return null;
    } finally {
      set({ busy: false });
    }
  },
}));

/** Lepas perangkat ini dari akun (dipanggil saat menonaktifkan & sebelum keluar akun). */
export async function forgetPushDevice() {
  if (!supabase || !supported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.rpc('delete_push_subscription', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Versi aman untuk alur keluar: tidak pernah melempar galat & tidak menunggu lebih dari 3 detik. */
export function forgetPushDeviceQuietly() {
  return Promise.race([forgetPushDevice().catch(() => undefined), new Promise<void>((r) => setTimeout(r, 3000))]);
}
