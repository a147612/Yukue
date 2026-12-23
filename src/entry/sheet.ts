import { useSyncExternalStore } from 'react';
import type { Day, Entry } from '../core/types.ts';
import type { Due } from '../core/recurring.ts';

/** What the entry sheet is open for: a new entry, one to change, or a planned one to look at before it is recorded. */
export type Opened = { is: 'new'; date?: Day } | { is: 'edit'; entry: Entry } | { is: 'due'; due: Due };

let now: Opened | null = null;
const subs = new Set<() => void>();
const set = (o: Opened | null) => { now = o; subs.forEach((f) => f()); };

export const openEntry = (o: Opened): void => set(o);
export const closeEntry = (): void => set(null);
export const useOpened = (): Opened | null => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now);
