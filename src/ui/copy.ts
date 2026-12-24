import { say } from './toast.ts';

/** Copies a text. `what` says where it goes. False when the browser would not. */
export const copy = async (text: string, what: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(text); say(`複製好了，${what}`); return true; } catch { say('複製不了，長按那串文字自己選'); return false; }
};
