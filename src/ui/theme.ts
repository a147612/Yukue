import { useSyncExternalStore } from 'react';

export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'yukue.theme';
const subs = new Set<() => void>();
const system = matchMedia('(prefers-color-scheme: dark)');

export const getTheme = (): Theme => { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; };

function paint() {
  const t = getTheme(), dark = t === 'dark' || (t === 'auto' && system.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', dark ? '#0F1112' : '#ECEFF0');
  subs.forEach((f) => f());
}
system.addEventListener('change', paint);

export function setTheme(t: Theme): void {
  localStorage.setItem(KEY, t);
  paint();
}
export const useTheme = (): Theme => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getTheme);
