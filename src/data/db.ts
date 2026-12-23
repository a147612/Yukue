import Dexie, { type EntityTable } from 'dexie';
import { KINDS, type AnyRecord, type Kind } from '../core/rows.ts';
import type { Budget, Category, Entry, Instalment, Payment, Recurring } from '../core/types.ts';

/** dirty 1: changed here and not on the server yet. */
export type Row<T> = T & { dirty: 0 | 1 };

class YukueDB extends Dexie {
  entry!: EntityTable<Row<Entry>, 'id'>;
  category!: EntityTable<Row<Category>, 'id'>;
  payment!: EntityTable<Row<Payment>, 'id'>;
  recurring!: EntityTable<Row<Recurring>, 'id'>;
  instalment!: EntityTable<Row<Instalment>, 'id'>;
  budget!: EntityTable<Row<Budget>, 'id'>;
  meta!: EntityTable<{ key: string; value: unknown }, 'key'>;

  constructor() {
    super('yukue');
    this.version(1).stores({ ...Object.fromEntries(KINDS.map((k) => [k, 'id, dirty'])), meta: 'key' });
  }
}

export const db = new YukueDB();

/** One table by its kind, for code that treats all kinds alike. */
export const table = (k: Kind) => db.table<Row<AnyRecord>, string>(k);

export const getMeta = async <T>(key: string): Promise<T | undefined> => (await db.meta.get(key))?.value as T | undefined;
export const setMeta = async (key: string, value: unknown): Promise<void> => { await db.meta.put({ key, value }); };
