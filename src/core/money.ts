import type { Entry } from './types.ts';

/** Adds in 分, so 0.1 + 0.2 is 0.3. */
export function sum(xs: Iterable<number>): number {
  let cents = 0;
  for (const x of xs) cents += Math.round(x * 100);
  return cents / 100;
}

/** What the entry cost me: the amount less what others owe or have paid back. */
export function ownShare(e: Entry): number {
  return e.lent?.length ? sum([e.amount, ...e.lent.map((l) => -l.amount)]) : e.amount;
}

export interface Owed {
  person: string;
  total: number;
  items: { entryId: string; note: string; date: string; amount: number }[];
}

/** 誰還沒還, the largest sum first. */
export function owedBy(entries: Entry[]): Owed[] {
  const by = new Map<string, Owed>();
  for (const e of entries) {
    if (e.deleted) continue;
    for (const l of e.lent ?? []) {
      if (l.returnedOn) continue;
      const o = by.get(l.person) ?? { person: l.person, total: 0, items: [] };
      o.items.push({ entryId: e.id, note: e.note, date: e.date, amount: l.amount });
      o.total = sum([o.total, l.amount]);
      by.set(l.person, o);
    }
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}
