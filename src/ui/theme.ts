import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { calm } from './hooks.ts';

export type Theme = 'auto' | 'light' | 'dark';
export type Look = 'kiri' | 'ai' | 'take' | 'ume' | 'katsuji' | 'lemon';
/** The colours are in styles/looks.css. `ground` is repeated here for the bar above the page. */
export const LOOKS: { id: Look; name: string; ground: [light: string, dark: string] }[] = [
  { id: 'kiri', name: '霧', ground: ['#ECEFF0', '#0F1112'] },
  { id: 'ai', name: '藍', ground: ['#DCE6F6', '#0A1026'] },
  { id: 'take', name: '竹', ground: ['#DCE8DA', '#0A1610'] },
  { id: 'ume', name: '梅', ground: ['#F6E2E9', '#1A0A10'] },
  { id: 'katsuji', name: '活字', ground: ['#FFFFFF', '#000000'] },
  { id: 'lemon', name: '檸檬', ground: ['#F7DF3C', '#12110A'] },
];
const KEY = 'yukue.theme', LOOK = 'yukue.look';
const subs = new Set<() => void>();
const system = matchMedia('(prefers-color-scheme: dark)');

export const getTheme = (): Theme => { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; };

export const getLook = (): Look => LOOKS.find((l) => l.id === localStorage.getItem(LOOK))?.id ?? 'kiri';

function paint() {
  const t = getTheme(), dark = t === 'dark' || (t === 'auto' && system.matches);
  const look = LOOKS.find((l) => l.id === getLook())!;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.look = look.id;
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', look.ground[+dark]);
  subs.forEach((f) => f());
}
system.addEventListener('change', paint);

/** Where the last tap was: a new look opens from there like a circle. */
let at: [x: number, y: number] | null = null;
addEventListener('pointerdown', (e) => { at = [e.clientX, e.clientY]; }, { capture: true, passive: true });

function repaint() {
  if (!document.startViewTransition || calm()) { paint(); return; }
  const [x, y] = at ?? [innerWidth / 2, 0], root = document.documentElement;
  const change = document.startViewTransition(() => { root.classList.add('opening'); flushSync(paint); });
  change.ready.then(() => root.animate(
    { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px at ${x}px ${y}px)`] },
    { duration: 650, easing: 'cubic-bezier(.32, .72, 0, 1)', pseudoElement: '::view-transition-new(root)' },
  )).catch(() => { /* the next change came before this one was drawn */ });
  void change.finished.finally(() => root.classList.remove('opening'));
}

export function setTheme(t: Theme): void {
  localStorage.setItem(KEY, t);
  repaint();
}
export function setLook(l: Look): void {
  localStorage.setItem(LOOK, l);
  // For index.html, which colours the bar above the page before this code has loaded.
  localStorage.setItem('yukue.ground', JSON.stringify(LOOKS.find((x) => x.id === l)!.ground));
  repaint();
}

const listen = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useTheme = (): Theme => useSyncExternalStore(listen, getTheme);
export const useLook = (): Look => useSyncExternalStore(listen, getLook);
