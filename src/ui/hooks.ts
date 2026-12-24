import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { today } from '../core/dates.ts';
import type { Day } from '../core/types.ts';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (f) => { const m = matchMedia(query); m.addEventListener('change', f); return () => m.removeEventListener('change', f); },
    () => matchMedia(query).matches,
  );
}

/** Room for the entry form beside the page. */
export const useDesk = (): boolean => useMedia('(min-width: 1000px)');
export const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Today, also after the app sat open past midnight. */
export function useToday(): Day {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const look = () => setDay(today());
    const t = setInterval(look, 30_000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, []);
  return day;
}

/** A number on its way to its value: from 0 at first, then from wherever it was. */
export function useGlide(to: number, ms = 1100): number {
  const [at, setAt] = useState(calm() ? to : 0);
  const from = useRef(at);
  useEffect(() => {
    const start = performance.now(), a = from.current;
    let frame = 0;
    const step = (now: number) => {
      const p = calm() ? 1 : Math.min(1, Math.max(0, now - start) / ms);
      from.current = a + (to - a) * (1 - (1 - p) ** 3);
      setAt(from.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to, ms]);
  return at;
}

export type Near<T> = (id: T) => { onPointerEnter: (e: PointerEvent) => void; onPointerLeave: () => void };
/** Which mark of a chart the mouse is over, to tell its number. A finger has a tap for that. */
export function useNear<T>(): [T | null, Near<T>] {
  const [near, set] = useState<T | null>(null);
  return [near, (id) => ({ onPointerEnter: (e) => { if (e.pointerType === 'mouse') set(id); }, onPointerLeave: () => set((x) => (x === id ? null : x)) })];
}
