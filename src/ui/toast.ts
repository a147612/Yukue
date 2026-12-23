import { useSyncExternalStore } from 'react';

export interface Toast { id: number; text: string; undo?: () => void }
let now: Toast | null = null, timer = 0;
const subs = new Set<() => void>();
const set = (t: Toast | null) => { now = t; subs.forEach((f) => f()); };

/** One line at the bottom. With undo it stays longer. */
export function say(text: string, undo?: () => void): void {
  clearTimeout(timer);
  set({ id: (now?.id ?? 0) + 1, text, undo });
  timer = window.setTimeout(() => set(null), undo ? 6000 : 2600);
}
export const hush = (): void => { clearTimeout(timer); set(null); };
export const useToast = (): Toast | null => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now);
