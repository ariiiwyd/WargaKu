import type { RefObject } from 'react';
import { gsap, useGSAP, routeState, dur, EASE } from './gsap';

/** Total jeda bertahap dibatasi agar daftar panjang tidak "menetes" berdetik-detik. */
const MAX_STAGGER = 0.3;
const spread = (count: number, each: number) => dur(Math.min(each, MAX_STAGGER / Math.max(count - 1, 1)));

/**
 * Hanya elemen yang tampil di layar pertama yang dianimasikan; sisanya langsung tampil
 * (tidak ada kerja sia-sia untuk elemen tersembunyi atau di bawah lipatan).
 * Saat pindah halaman, gulungan akan kembali ke atas setelah efek ini, jadi posisi diukur dari atas.
 */
function onFirstScreen(els: Element[], switching: boolean) {
  const bottom = window.innerHeight + (switching ? window.scrollY : 0);
  return els.filter((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    const top = r.top + (switching ? window.scrollY : 0);
    return top < bottom && r.bottom > (switching ? -window.scrollY : 0);
  });
}

/** [data-ch] huruf judul · [data-fade] teks kepala · [data-card] kartu · [data-row] baris list */
export function usePageEnter(scope: RefObject<HTMLElement | null>) {
  useGSAP(
    () => {
      const switching = routeState.switching;
      const sel = gsap.utils.selector(scope);
      // Dijeda sampai halaman baru selesai digambar: frame pertama tidak lagi "termakan" render.
      const tl = gsap.timeline({ paused: true });
      const add = (s: string, from: gsap.TweenVars, to: (n: number) => gsap.TweenVars, at: number) => {
        const els = onFirstScreen(sel(s), switching);
        if (els.length) tl.fromTo(els, from, to(els.length), at);
      };
      add('[data-ch]', { yPercent: 115 }, (n) => ({ yPercent: 0, duration: dur(0.85), ease: EASE.title, stagger: spread(n, 0.022), clearProps: 'transform' }), 0);
      add('[data-fade]', { opacity: 0, y: 8 }, (n) => ({ opacity: 1, y: 0, duration: dur(0.5), stagger: spread(n, 0.05), clearProps: 'transform,opacity' }), 0.06);
      add(
        '[data-card]',
        { opacity: 0, y: switching ? 14 : 24, scale: 0.985 },
        (n) => ({ opacity: 1, y: 0, scale: 1, duration: dur(switching ? 0.45 : 0.7), stagger: spread(n, switching ? 0.035 : 0.06), clearProps: 'transform,opacity' }),
        0.08,
      );
      add('[data-row]', { opacity: 0, x: 14 }, (n) => ({ opacity: 1, x: 0, duration: dur(0.5), stagger: spread(n, 0.04), clearProps: 'transform,opacity' }), switching ? 0.15 : 0.25);

      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => tl.play());
      });
      return () => cancelAnimationFrame(frame);
    },
    { scope },
  );
}
