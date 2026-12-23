import { useSyncExternalStore } from 'react';
import { settled } from './store.ts';

// A new version downloads in the background and is swapped in by itself, at a
// moment when nobody would notice: right after opening, once the app is out of
// sight, or when it has been left alone for a while. Never over a half-typed form.

const IDLE = 20_000, LOOK_AGAIN = 30 * 60_000, NOTE = 'yukue.updated';

let ready = false, swapped = false, asked = false, touched = 0, reg: ServiceWorkerRegistration | null = null;
const subs = new Set<() => void>();
export const useUpdateReady = (): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => ready);

const free = () => !document.querySelector('dialog[open], [data-draft]') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
/** Nothing touched since opening, or not for a while. A moment is enough once the app is out of sight, for the last tap to be saved. */
const still = () => !touched || Date.now() - touched > (document.visibilityState === 'hidden' ? 1500 : IDLE);
const tryNow = () => { if ((ready || swapped) && free() && still()) applyUpdate(); };

export function applyUpdate(): void {
  if (swapped) {
    void settled().then(() => { sessionStorage.setItem(NOTE, '1'); location.reload(); });
  } else if (reg?.waiting) {
    asked = true;
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
}

/** True when a new version turned up. */
export async function checkUpdate(): Promise<boolean> {
  await reg?.update();
  return ready || !!reg?.installing || !!reg?.waiting;
}

/** Whether the app has just been swapped for a newer one. Says so once. */
export function justUpdated(): boolean {
  const yes = !!sessionStorage.getItem(NOTE);
  sessionStorage.removeItem(NOTE);
  return yes;
}

export async function startUpdates(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  let had = !!sw.controller;
  const found = () => { ready = true; subs.forEach((f) => f()); tryNow(); };
  const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && sw.controller) found(); });
  // Another tab may have made the swap: this one then still runs the old version.
  sw.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    swapped = true;
    if (asked) applyUpdate(); else tryNow();
  });
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = Date.now(); }, { capture: true, passive: true });
  reg = await sw.register('./sw.js');
  if (reg.waiting && sw.controller) found();
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg!.installing));

  const seek = () => { if (document.visibilityState === 'visible') void reg!.update().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { tryNow(); seek(); });
  setInterval(tryNow, 2000);
  setInterval(seek, LOOK_AGAIN);
}
