import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { gsap, reducedMotion } from '@/motion';
import { cx } from '@/components/ui/primitives';

/** Jarak panel ke tombolnya, dan jarak minimal ke tepi layar. */
const GAP = 8;
const EDGE = 12;

/**
 * Popover kecil (lonceng, tema, akun): masuk dengan back.out, tutup saat klik di luar/Escape.
 * Panel selalu berada di dalam layar: digeser bila melewati tepi, dan dibuka ke atas bila ruang di bawah tidak cukup.
 */
export function Popover({ trigger, children, className, align = 'right' }: { trigger: (p: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; className?: string; align?: 'right' | 'left' }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ shift: 0, up: false });

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      if (!box.current || !panel.current) return false;
      const b = box.current.getBoundingClientRect();
      // offsetWidth/offsetHeight tidak terpengaruh skala animasi masuk.
      const { offsetWidth: w, offsetHeight: h } = panel.current;
      const left = align === 'right' ? b.right - w : b.left;
      const shift = Math.max(EDGE, Math.min(left, document.documentElement.clientWidth - EDGE - w)) - left;
      const up = b.bottom + GAP + h > window.innerHeight - EDGE && b.top - GAP - h >= EDGE;
      setPlace({ shift, up });
      return up;
    };
    const up = measure();
    if (panel.current && !reducedMotion()) gsap.fromTo(panel.current, { opacity: 0, y: up ? 10 : -10, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.45, ease: 'back.out(1.6)' });
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open ? (
        <div
          ref={panel}
          style={{
            [place.up ? 'bottom' : 'top']: `calc(100% + ${GAP}px)`,
            [align]: align === 'right' ? -place.shift : place.shift,
            transformOrigin: `${place.up ? 'bottom' : 'top'} ${align}`,
          }}
          className={cx('absolute z-50 rounded-2xl border border-line bg-card p-1.5 text-ink shadow-lg', className)}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}
