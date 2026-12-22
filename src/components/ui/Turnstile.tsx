import { useEffect, useRef } from 'react';
import { useUi } from '@/stores/ui.store';

const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim();
/** false bila kunci situs belum diisi: aplikasi berjalan tanpa pemeriksaan anti-bot. */
export const isTurnstileEnabled = Boolean(SITE_KEY);

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Cloudflare mewajibkan berkas ini dimuat langsung dari alamatnya (tidak boleh disalin ke aplikasi). */
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script');
    const fail = () => {
      s.remove();
      loading = null; // percobaan berikutnya memuat ulang
      reject(new Error('Turnstile gagal dimuat'));
    };
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return loading;
}

export type TurnstileState = { status: 'checking' | 'failed'; token: null } | { status: 'ready'; token: string };
export const TURNSTILE_START: TurnstileState = { status: 'checking', token: null };

/**
 * Pemeriksaan anti-bot Cloudflare Turnstile. Tokennya diperiksa Supabase Auth di server.
 * Token hanya berlaku sekali: naikkan `attempt` setelah tiap pengiriman untuk meminta yang baru.
 */
export function Turnstile({ attempt, onChange }: { attempt: number; onChange: (s: TurnstileState) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const theme = useUi((s) => s.theme);

  useEffect(() => {
    if (!SITE_KEY) return;
    let id: string | null = null;
    let api: TurnstileApi | null = null;
    let gone = false;
    const report = (s: TurnstileState) => !gone && onChange(s);
    report(TURNSTILE_START);
    loadTurnstile()
      .then((t) => {
        if (gone || !box.current) return;
        api = t;
        id = t.render(box.current, {
          sitekey: SITE_KEY,
          theme: theme === 'system' ? 'auto' : theme,
          size: 'flexible',
          language: 'id',
          callback: (token: string) => report({ status: 'ready', token }),
          'expired-callback': () => report(TURNSTILE_START),
          'error-callback': () => report({ status: 'failed', token: null }),
        });
      })
      .catch(() => report({ status: 'failed', token: null }));
    return () => {
      gone = true;
      if (api && id) api.remove(id);
    };
  }, [attempt, theme, onChange]);

  return SITE_KEY ? <div ref={box} className="min-h-[65px]" /> : null;
}
