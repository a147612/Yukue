import type { Base, Book, Budget, Category, Entry, Instalment, Payment, Recurring } from './types.ts';

// How records travel: the app, the server and the backup all keep them as
// rows of one table, so a new kind of record needs no change there.

export interface Kinds {
  entry: Entry;
  category: Category;
  payment: Payment;
  recurring: Recurring;
  instalment: Instalment;
  budget: Budget;
}
export type Kind = keyof Kinds;
export type AnyRecord = Kinds[Kind];
export type Change = { [K in Kind]: { kind: K; rec: Kinds[K] } }[Kind];

/** Where each kind sits in the book. */
export const LIST = {
  entry: 'entries', category: 'categories', payment: 'payments', recurring: 'recurring', instalment: 'instalments', budget: 'budgets',
} as const satisfies Record<Kind, keyof Book>;
export const KINDS = Object.keys(LIST) as Kind[];

/** One line of the `records` table. */
export interface ServerRow { user_id?: string; kind: string; id: string; data: Record<string, unknown>; updated_at: number; deleted: boolean; server_updated_at?: string }

export function toRow(userId: string, kind: Kind, rec: AnyRecord & { dirty?: 0 | 1 }): ServerRow {
  const { id, updatedAt, deleted, dirty: _, ...data } = rec;
  return { user_id: userId, kind, id, data, updated_at: updatedAt, deleted: !!deleted };
}

function fromRow(row: ServerRow): AnyRecord {
  const base: Base = { ...(row.data as Pick<Base, 'createdAt'>), id: row.id, updatedAt: Number(row.updated_at) };
  return (row.deleted ? { ...base, deleted: true } : base) as AnyRecord;
}

/** Rows as changes. A kind that only a later version of the app knows is left alone. */
export const changesFrom = (rows: ServerRow[]): Change[] =>
  rows.filter((r) => (KINDS as string[]).includes(r.kind)).map((r) => ({ kind: r.kind, rec: fromRow(r) }) as Change);

/** A book with these changes in it. Of two versions of one record the given one is kept. */
export function withChanges(book: Book, changes: Change[]): Book {
  const next = { ...book };
  for (const kind of KINDS) {
    const mine = changes.filter((c) => c.kind === kind);
    if (!mine.length) continue;
    const by = new Map<string, AnyRecord>((book[LIST[kind]] as AnyRecord[]).map((r) => [r.id, r]));
    for (const c of mine) by.set(c.rec.id, c.rec);
    (next as Record<string, unknown>)[LIST[kind]] = [...by.values()];
  }
  return next;
}
export const emptyBook = (): Book => ({ entries: [], categories: [], payments: [], recurring: [], instalments: [], budgets: [] });
