import { useSyncExternalStore } from 'react';

// A new version downloads in the background and waits. It is swapped in when
// the app comes back to the front with nothing open, or from 設定.

let ready = false, swapping = false, reg: ServiceWorkerRegistration | null = null;
const subs = new Set<() => void>();
const found = () => { ready = true; subs.forEach((f) => f()); };
export const useUpdateReady = (): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => ready);

const quiet = () => !document.querySelector('dialog[open]') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');

export function applyUpdate(): void {
  if (!reg?.waiting || swapping) return;
  swapping = true;
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
}

/** True when a new version turned up. */
export async function checkUpdate(): Promise<boolean> {
  await reg?.update();
  return ready || !!reg?.installing || !!reg?.waiting;
}

export async function startUpdates(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  reg = await navigator.serviceWorker.register('./sw.js');
  const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) found(); });
  if (reg.waiting && navigator.serviceWorker.controller) { found(); applyUpdate(); }
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg!.installing));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (ready && quiet()) applyUpdate();
    else void reg!.update().catch(() => {});
  });
}
