import { follow } from '../core/bills.ts';
import type { Book } from '../core/types.ts';
import { changesFrom, emptyBook, toRow, withChanges, type Change, type ServerRow } from '../core/rows.ts';
import { tidy } from '../core/tidy.ts';

/** One person's records, as the server sees them. */
export interface Store {
  /** Every row, deleted ones too, without the kinds in `except`. */
  rows(): Promise<ServerRow[]>;
  put(rows: ServerRow[]): Promise<void>;
  remove(kind: string, ids: string[]): Promise<void>;
  now(): number;
}

/** 記下來的改動: what each record was before, so that it can be put back. */
export interface Logged { what: string; at: number; before: ServerRow[]; added: { kind: string; id: string }[] }
const LOG = 'change_log', NOTICE = 'unread_notice', KEEP = 50;

/** The book of one request, read once. */
export class Desk {
  book: Book = emptyBook();
  private raw = new Map<string, ServerRow>();
  private stampAt = 0;
  private constructor(private store: Store) {}

  static async open(store: Store): Promise<Desk> {
    const d = new Desk(store);
    for (const r of await store.rows()) d.raw.set(`${r.kind} ${r.id}`, r);
    d.book = withChanges(d.book, changesFrom([...d.raw.values()]));
    // Read the way the app would. The app itself writes this down.
    d.book = withChanges(d.book, tidy(d.book));
    return d;
  }

  /** The book as it is now, with what others wrote in the meantime. */
  again = (): Promise<Desk> => Desk.open(this.store);

  /** Later than anything in the book, so that this edit wins on every device. */
  stamp(): number {
    this.stampAt ||= Math.max(this.store.now(), ...[...this.raw.values()].map((r) => Number(r.updated_at) + 1));
    return this.stampAt++;
  }

  /** Writes changes, and keeps what was there before under `what`. */
  async save(what: string, changes: Change[]): Promise<void> {
    if (!changes.length) return;
    const at = this.stamp();
    const rows = follow(this.book, changes).map((c) => { const { user_id: _, ...row } = toRow('', c.kind, { ...c.rec, updatedAt: at }); return row; });
    const before: ServerRow[] = [], added: Logged['added'] = [];
    for (const r of rows) {
      const old = this.raw.get(`${r.kind} ${r.id}`);
      if (old) before.push({ kind: old.kind, id: old.id, data: old.data, updated_at: old.updated_at, deleted: old.deleted });
      else added.push({ kind: r.kind, id: r.id });
    }
    const log: ServerRow = { kind: LOG, id: String(at), data: { what, at, before, added } satisfies Logged, updated_at: at, deleted: false };
    await this.write([...rows, log]);
    this.book = withChanges(this.book, changesFrom(rows));
    await this.trim(LOG);
  }

  /** Puts back what the last change replaced. A record changed by hand since then stays as it is. */
  async undo(): Promise<string> {
    const last = this.list(LOG).at(-1);
    if (!last) return '沒有可以復原的改動。';
    const { what, at, before, added } = last.data as unknown as Logged;
    const now = this.stamp(), back: ServerRow[] = [];
    let kept = 0;
    const same = (kind: string, id: string) => Number(this.raw.get(`${kind} ${id}`)?.updated_at) === at || (kept++, false);
    for (const r of before) if (same(r.kind, r.id)) back.push({ ...r, updated_at: now });
    for (const { kind, id } of added) if (same(kind, id)) back.push({ ...this.raw.get(`${kind} ${id}`)!, updated_at: now, deleted: true });
    await this.write(back);
    await this.store.remove(LOG, [last.id]);
    this.raw.delete(`${LOG} ${last.id}`);
    this.book = withChanges(this.book, changesFrom(back));
    if (!back.length) return `「${what}」後來在 App 裡改過了，所以沒有動它。再復原一次會退回更早的改動。`;
    return `復原了「${what}」，${back.length} 項${kept ? `；另外 ${kept} 項後來又改過，留著現在的樣子` : ''}。`;
  }

  /** A message that could not be read is kept, so that the reader can be taught. */
  async keepNotice(from: string, text: string, why: string): Promise<void> {
    const at = this.stamp();
    await this.write([{ kind: NOTICE, id: String(at), data: { from, text, why, at }, updated_at: at, deleted: false }]);
    await this.trim(NOTICE);
  }
  notices = (): { from: string; text: string; why: string; at: number }[] => this.list(NOTICE).map((r) => r.data as never);

  private list = (kind: string) => [...this.raw.values()].filter((r) => r.kind === kind && !r.deleted).sort((a, b) => +a.id - +b.id);
  private async write(rows: ServerRow[]) {
    if (!rows.length) return;
    await this.store.put(rows);
    for (const r of rows) this.raw.set(`${r.kind} ${r.id}`, r);
  }
  private async trim(kind: string) {
    const old = this.list(kind).slice(0, -KEEP).map((r) => r.id);
    if (!old.length) return;
    await this.store.remove(kind, old);
    for (const id of old) this.raw.delete(`${kind} ${id}`);
  }
}

/** Rows in memory, for the tests. */
export class MemoryStore implements Store {
  map = new Map<string, ServerRow>();
  constructor(public clock = Date.parse('2026-12-23T04:30:00Z')) {}
  rows = async () => [...this.map.values()].map((r) => structuredClone(r));
  put = async (rows: ServerRow[]) => { for (const r of rows) { const old = this.map.get(`${r.kind} ${r.id}`); if (!old || r.updated_at >= old.updated_at) this.map.set(`${r.kind} ${r.id}`, structuredClone(r)); } };
  remove = async (kind: string, ids: string[]) => { for (const id of ids) this.map.delete(`${kind} ${id}`); };
  now = () => this.clock;
}
