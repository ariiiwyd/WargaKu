import { create } from 'zustand';
import { friendlyError, isSupabaseConfigured, supabase } from '@/lib/supabase';
import { clearIdle, idleExpired, markActive } from '@/lib/session';
import { forgetPushDeviceQuietly } from '@/lib/push';
import { loginEmail } from '@/lib/accounts';
import type { User } from '@supabase/supabase-js';

/** Akun username dengan kata sandi awal dari Ketua RT wajib menggantinya dulu. */
const mustChange = (u: User | null | undefined) => !!u?.user_metadata?.must_change_password;

export type AuthStatus = 'unconfigured' | 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: AuthStatus;
  userId: string | null;
  email: string | null;
  /** true setelah membuka tautan reset/undangan, atau saat kata sandi awal wajib diganti — arahkan ke /atur-sandi */
  recovery: boolean;
  /** true bila masuk dengan kata sandi awal dari Ketua RT (akun username) */
  mustChangePassword: boolean;
  /** Pesan untuk halaman masuk, mis. alasan keluar otomatis */
  notice: string | null;
  init: () => void;
  /** captchaToken: token anti-bot dari Turnstile, diperiksa Supabase Auth di server */
  signIn: (email: string, password: string, captchaToken?: string) => Promise<string | null>;
  /** reason diisi bila keluar bukan atas permintaan pengguna (tampil di halaman masuk) */
  signOut: (reason?: string) => Promise<void>;
  /** Cabut sesi akun ini di semua perangkat lain; perangkat ini tetap masuk. */
  signOutOthers: () => Promise<string | null>;
  clearNotice: () => void;
  sendReset: (email: string, captchaToken?: string) => Promise<string | null>;
  setPassword: (password: string) => Promise<string | null>;
  clearRecovery: () => void;
}

let started = false;

/** Sesi dipegang Supabase Auth; store ini hanya mencerminkannya. */
export const useAuth = create<AuthState>()((set) => ({
  status: isSupabaseConfigured ? 'loading' : 'unconfigured',
  userId: null,
  email: null,
  recovery: typeof window !== 'undefined' && /type=(recovery|invite)/.test(window.location.hash),
  mustChangePassword: false,
  notice: null,

  init: () => {
    if (started || !supabase) return;
    started = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const u = data.session?.user;
      // Dibuka lagi setelah melewati batas tidak aktif → keluar sebelum data dimuat.
      if (u && idleExpired()) {
        await supabase!.auth.signOut({ scope: 'local' });
        clearIdle();
        set({ status: 'signedOut', userId: null, email: null, notice: 'Anda keluar otomatis karena lama tidak menggunakan aplikasi. Silakan masuk kembali.' });
        return;
      }
      set((s) => ({ status: u ? 'signedIn' : 'signedOut', userId: u?.id ?? null, email: u?.email ?? null, mustChangePassword: mustChange(u), recovery: s.recovery || mustChange(u) }));
    });
    supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user;
      set((s) => ({
        status: u ? 'signedIn' : 'signedOut',
        userId: u?.id ?? null,
        email: u?.email ?? null,
        mustChangePassword: mustChange(u),
        recovery: event === 'PASSWORD_RECOVERY' || mustChange(u) ? true : s.recovery,
      }));
    });
  },

  signIn: async (email, password, captchaToken) => {
    if (!supabase) return 'Aplikasi belum terhubung ke Supabase.';
    // Isian tanpa "@" adalah username → alamat internal akun username.
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail(email), password, options: { captchaToken } });
    if (!error) (markActive(), set({ notice: null }));
    return error ? friendlyError(error) : null;
  },

  signOut: async (reason) => {
    // Keluar manual: lepas notifikasi HP dari akun ini (HP bisa dipakai orang lain).
    // Keluar otomatis (ada reason) tetap menerima notifikasi di HP sendiri.
    if (!reason) await forgetPushDeviceQuietly();
    // scope local: hanya perangkat ini; tetap berhasil walau sesi sudah dicabut di server.
    await supabase?.auth.signOut({ scope: 'local' });
    clearIdle();
    set({ status: 'signedOut', userId: null, email: null, recovery: false, mustChangePassword: false, notice: reason ?? null });
  },

  signOutOthers: async () => {
    if (!supabase) return 'Aplikasi belum terhubung ke Supabase.';
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    return error ? friendlyError(error) : null;
  },

  clearNotice: () => set({ notice: null }),

  sendReset: async (email, captchaToken) => {
    if (!supabase) return 'Aplikasi belum terhubung ke Supabase.';
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/atur-sandi`, captchaToken });
    return error ? friendlyError(error) : null;
  },

  setPassword: async (password) => {
    if (!supabase) return 'Aplikasi belum terhubung ke Supabase.';
    // Sekaligus mencabut tanda "wajib ganti kata sandi awal".
    const { error } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    if (!error) set({ recovery: false, mustChangePassword: false });
    return error ? friendlyError(error) : null;
  },

  clearRecovery: () => set({ recovery: false }),
}));
