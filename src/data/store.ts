import { useSyncExternalStore } from 'react';
import { follow } from '../core/bills.ts';
import { starterCategories } from '../core/categories.ts';
import type { Book, Payment } from '../core/types.ts';
import { emptyBook, KINDS, LIST, withChanges, type AnyRecord, type Change } from '../core/rows.ts';
import { db, getMeta, setMeta, table, type Row } from './db.ts';

// The whole book is kept in memory: a few thousand small records a year. Every
// change goes to memory at once, so the screen never waits, and then to
// IndexedDB. Deleted records stay as marks, for sync and for 復原.

let book: Book = emptyBook();
let ready = false;
const subs = new Set<() => void>();
const localSubs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

export const getBook = (): Book => book;
export const isReady = (): boolean => ready;
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useBook = (): Book => useSyncExternalStore(subscribe, getBook);
export const useReady = (): boolean => useSyncExternalStore(subscribe, isReady);

/** What was just entered is on screen but could not be written down here, as when the device is full. */
const failedSubs = new Set<() => void>();
export function onSaveFailed(f: () => void): () => void {
  failedSubs.add(f);
  return () => { failedSubs.delete(f); };
}
/** Called after a change made on this device, never for one that sync brought. */
export function onLocalChange(f: () => void): () => void {
  localSubs.add(f);
  return () => { localSubs.delete(f); };
}

/** The clock for edits. It never goes back or stands still, so a later edit always wins. */
let last = 0;
export const stamp = (): number => (last = Math.max(Date.now(), last + 1));
export const newId = (): string => crypto.randomUUID();

export type { Change };

function apply(changes: Change[]) {
  book = withChanges(book, changes);
  tell();
}

const other = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('yukue');
if (other) other.onmessage = () => void reload();

/** Resolves once everything is written down. Never fails. */
let writing: Promise<unknown> = Promise.resolve();
export const settled = (): Promise<unknown> => writing;

function write(changes: Change[], dirty: 0 | 1): Promise<void> {
  const done = put(changes, dirty);
  writing = Promise.allSettled([writing, done]);
  return done;
}

async function put(changes: Change[], dirty: 0 | 1) {
  await db.transaction('rw', [...new Set(changes.map((c) => c.kind))].map((k) => db.table(k)), async () => {
    for (const kind of KINDS) {
      let rows = changes.filter((c) => c.kind === kind).map((c) => ({ ...c.rec, dirty }) as Row<AnyRecord>);
      if (!rows.length) continue;
      if (!dirty) {
        // Another tab may have saved a newer edit in the meantime.
        const here = await table(kind).bulkGet(rows.map((r) => r.id));
        rows = rows.filter((r, i) => r.updatedAt >= (here[i]?.updatedAt ?? -1));
      }
      await table(kind).bulkPut(rows);
    }
  });
  other?.postMessage(1);
}

/** A record as if it had not been written. A planned entry also lets go of its day, so that it is asked for again. */
function never({ kind, rec }: Change): AnyRecord {
  if (kind !== 'entry') return { ...rec, deleted: true };
  const { recurringId: _, occurrence: __, ...rest } = rec;
  return { ...rest, deleted: true };
}

/**
 * Saves changes made here, with what changes along with them. Returns what was
 * saved, and what puts everything back as it was: a new edit of its own, so it
 * reaches the other devices too.
 */
export function save(given: Change[]): Saved {
  return keep(follow(book, given));
}
export interface Saved { undo: () => void; done: Promise<void>; saved: Change[] }
function keep(changes: Change[]): Saved {
  const at = stamp();
  const before = changes.map((c) => ({ kind: c.kind, rec: (book[LIST[c.kind]] as AnyRecord[]).find((r) => r.id === c.rec.id) ?? never(c) }) as Change);
  const now = changes.map(({ kind, rec }) => ({ kind, rec: { ...rec, updatedAt: at } }) as Change);
  apply(now);
  const done = write(now, 1).then(() => localSubs.forEach((f) => f()));
  done.catch(() => failedSubs.forEach((f) => f()));
  return { done, saved: now, undo: () => void keep(before) };
}

/**
 * Saves what the app writes down by itself, such as a bill recorded on its day.
 * A phone and a computer may both do so before they hear from each other, so
 * the record is stamped as old as can be: an edit made on either one wins.
 */
export function saveAsPlanned(changes: Change[]): Promise<void> {
  const old = changes.map(({ kind, rec }) => ({ kind, rec: { ...rec, updatedAt: 1 } }) as Change);
  apply(old);
  return write(old, 1).then(() => localSubs.forEach((f) => f()));
}

/** Brings older records to how things are kept now, one step newer than they were, so that a real edit always wins. */
export function saveTidied(changes: Change[]): Promise<void> {
  apply(changes);
  return write(changes, 1).then(() => localSubs.forEach((f) => f()));
}

/**
 * Takes in records from the server, except where there is a newer edit here.
 * Of two that are equally old the server's is kept, so that all devices agree.
 */
export async function receive(changes: Change[]): Promise<void> {
  const here = new Map(KINDS.flatMap((k) => (book[LIST[k]] as AnyRecord[]).map((r) => [`${k} ${r.id}`, r] as const)));
  const news = changes.filter((c) => {
    const mine = here.get(`${c.kind} ${c.rec.id}`);
    return !mine || c.rec.updatedAt > mine.updatedAt || (c.rec.updatedAt === mine.updatedAt && JSON.stringify(c.rec) !== JSON.stringify(mine));
  });
  if (!news.length) return;
  apply(news);
  await write(news, 0);
}

async function reload() {
  const next = {} as Record<string, unknown>;
  for (const kind of KINDS) next[LIST[kind]] = (await table(kind).toArray()).map(({ dirty: _, ...r }) => { last = Math.max(last, r.updatedAt); return r; });
  book = next as unknown as Book;
  tell();
}

/** The ways to pay a new book starts with. Fixed ids, as for the categories. */
export const starterPayments = (): Payment[] => {
  const at = { createdAt: 1, updatedAt: 1 };
  return [
    { ...at, id: 'cash', name: '現金', type: 'cash', sortOrder: 0 },
    { ...at, id: 'card', name: '信用卡', type: 'card', sortOrder: 1 },
  ];
};

/** Opens the book. A new one gets its categories and ways to pay, stamped so old that any real edit wins. */
export async function openBook(): Promise<void> {
  if (!(await getMeta('seeded'))) {
    const seed: Change[] = [...starterCategories(1).map((rec) => ({ kind: 'category', rec }) as Change), ...starterPayments().map((rec) => ({ kind: 'payment', rec }) as Change)];
    await write(seed, 1);
    await setMeta('seeded', 1);
  }
  await reload();
  ready = true;
  tell();
  // Without this the browser may clear the book when space runs low.
  void navigator.storage?.persist?.();
}
