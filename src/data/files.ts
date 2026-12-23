import { readBackup } from '../core/backup.ts';
import { today } from '../core/dates.ts';
import { KINDS, LIST, type AnyRecord } from '../core/rows.ts';
import { getBook, save, type Change } from './store.ts';

/** Puts a backup back. Records changed since then stay as they are now; the rest return. Gives how many came back. */
export async function restore(text: string): Promise<number> {
  const old = readBackup(text), now = getBook(), changes: Change[] = [];
  for (const kind of KINDS) {
    const have = new Map((now[LIST[kind]] as AnyRecord[]).map((r) => [r.id, r]));
    for (const r of (old[LIST[kind]] ?? []) as AnyRecord[]) {
      const mine = have.get(r.id);
      if (!mine || (mine.deleted && !r.deleted) || r.updatedAt > mine.updatedAt) changes.push({ kind, rec: r } as Change);
    }
  }
  if (changes.length) await save(changes).done;
  return changes.length;
}

/** Hands a file over: the share sheet on a phone, where a home-screen app cannot download, and a download elsewhere. */
export async function give(name: string, text: string, type: string): Promise<void> {
  const file = new File([text], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if ((e as Error).name !== 'AbortError') throw e; }
    return;
  }
  const a = document.createElement('a'), url = URL.createObjectURL(file);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const fileName = (ext: string): string => `yukue-${today()}.${ext}`;
