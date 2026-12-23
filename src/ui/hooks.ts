import { useEffect, useState, useSyncExternalStore } from 'react';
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
