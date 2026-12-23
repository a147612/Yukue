import { useSyncExternalStore } from 'react';

const current = () => location.hash.replace(/^#|\?.*$/g, '') || '/';
const subscribe = (f: () => void) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); };

/** '/budget', '/settings/recurring'… */
export const usePath = (): string => useSyncExternalStore(subscribe, current);

export const go = (path: string): void => { location.hash = path; };
/** For a page that should not be in the way of 返回. */
export const swap = (path: string): void => location.replace(`#${path}`);

/** 返回: to the page before, or one level up when the app was opened right here. */
let steps = 0, going = false;
addEventListener('hashchange', () => { steps = going ? Math.max(0, steps - 1) : steps + 1; going = false; });
export function back(): void {
  const path = current();
  if (steps > 0) { going = true; history.back(); } else swap(path.slice(0, path.lastIndexOf('/')) || '/');
}
