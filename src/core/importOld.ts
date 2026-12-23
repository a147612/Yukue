import { guess, starterCategories } from './categories.ts';
import { parseCsv } from './csv.ts';
import { fold } from './text.ts';
import type { Category, Entry } from './types.ts';

/**
 * Categories of 罐頭記帳, and where each goes here. The first big category
 * takes what cannot be sorted; a note may point to one of the others. `blank`
 * is for records with no note: a ride with no name is nearly always the commute.
 */
const EXPENSE: Record<string, { big: string[]; blank?: string }> = {
  餐飲: { big: ['food'] }, 煙酒: { big: ['food', 'other'] }, 交通: { big: ['move'], blank: 'move/commute' },
  住房: { big: ['home'], blank: 'home/rent' }, 生活繳費: { big: ['bill', 'home', 'subs', 'fun'] }, 訂閱服務: { big: ['subs'] },
  居家用品: { big: ['goods'], blank: 'goods/house' }, 日用品: { big: ['goods', 'gear', 'health'] }, 數位: { big: ['gear', 'subs', 'bill'] },
  服飾: { big: ['wear'], blank: 'wear/clothes' }, 美容: { big: ['wear'], blank: 'wear/hair' }, 醫療: { big: ['health'], blank: 'health/visit' },
  教育: { big: ['learn'], blank: 'learn/lesson' }, 娛樂: { big: ['fun', 'gift'] }, 社交: { big: ['gift'] }, 旅遊: { big: ['trip'] }, 其它: { big: ['other'] }, 其他: { big: ['other'] },
};
const INCOME: Record<string, string> = { 薪資: 'salary', 獎金: 'bonus', 其它: 'in', 其他: 'in' };
const COLUMNS = ['Transaction Time', 'Amount', 'Type', 'Category', 'Notes'] as const;

export interface OldImport {
  entries: Entry[];
  /** Categories these entries need and the book does not have yet. */
  categories: Category[];
  /** Lines that could not be read, counted from 1 with the heading as line 1. */
  problems: { line: number; reason: string }[];
}

/** FNV-1a, 32 bits. Only has to tell a few thousand records apart, together with their time. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36).padStart(7, '0');
}

/**
 * Reads an export of 罐頭記帳 (SmileBudget). The id of each entry comes from
 * its content, so importing the same file twice changes nothing. Two records
 * that are alike in every way are told apart by their order.
 *
 * `names` says where names go that no one else could sort, such as a small
 * shop: name to category id. It is chosen at import and never part of the app.
 */
export function importOld(text: string, existing: Category[], at: number, names: Record<string, string> = {}): OldImport {
  const [head = [], ...rows] = parseCsv(text);
  const col = Object.fromEntries(COLUMNS.map((c) => [c, head.indexOf(c)])) as Record<(typeof COLUMNS)[number], number>;
  const missing = COLUMNS.filter((c) => col[c] < 0);
  if (missing.length) return { entries: [], categories: [], problems: [{ line: 1, reason: `找不到欄位 ${missing.join('、')}` }] };

  const have = new Set(existing.filter((c) => !c.deleted).map((c) => c.id));
  const starter = new Map(starterCategories(at).map((c) => [c.id, c]));
  const own = new Map(Object.entries(names).map(([n, id]) => [fold(n), id]));
  const categories: Category[] = [], entries: Entry[] = [], problems: OldImport['problems'] = [];
  const seen = new Map<string, number>();
  let order = Math.max(starter.size, ...existing.map((c) => c.sortOrder + 1));

  const need = (id: string, make?: () => Category): string => {
    if (have.has(id)) return id;
    const c = starter.get(id) ?? make!();
    if (c.parentId) need(c.parentId);
    have.add(id);
    categories.push(c);
    return id;
  };
  const sort = (kind: Entry['kind'], name: string, note: string): string => {
    if (kind === 'expense') {
      const to = EXPENSE[name], chosen = own.get(fold(note));
      // The same dish at home and on a trip: what was recorded as travel stays there.
      const fits = chosen && (starter.has(chosen) || have.has(chosen)) && (name === '旅遊') === chosen.startsWith('trip');
      const known = fits ? chosen : null;
      if (known || to) return need(known ?? (note ? guess(note, to.big) : to.blank) ?? to.big[0]);
    } else if (INCOME[name]) return need(INCOME[name]);
    const id = `cat-${hash(`${kind} ${name}`)}`;
    return need(id, () => ({ id, createdAt: at, updatedAt: at, name, kind, sortOrder: order++ }));
  };

  rows.forEach((r, i) => {
    const time = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d):\d\d$/.exec(r[col['Transaction Time']] ?? '');
    const raw = r[col.Amount] ?? '', type = r[col.Type], name = (r[col.Category] ?? '').trim() || '其他';
    const kind = type === 'Expense' ? 'expense' : type === 'Income' ? 'income' : null;
    const reason = !time ? '時間看不懂' : !/^\d+(\.\d+)?$/.test(raw) ? '金額看不懂' : !kind ? '不是支出也不是收入' : null;
    if (reason || !time || !kind) { problems.push({ line: i + 2, reason: reason! }); return; }

    const note = (r[col.Notes] ?? '').trim();
    const same = [time[0], raw, type, name, note].join('\u0000');
    const nth = seen.get(same) ?? 0;
    seen.set(same, nth + 1);
    entries.push({
      id: `old-${time[1].replaceAll('-', '')}${time[2].replace(':', '')}-${hash(same)}${nth ? `-${nth}` : ''}`,
      createdAt: at, updatedAt: at, kind, date: time[1], time: time[2],
      amount: Math.round(+raw * 100) / 100, categoryId: sort(kind, name, note), paymentId: null, note, source: 'import',
    });
  });
  return { entries, categories, problems };
}
