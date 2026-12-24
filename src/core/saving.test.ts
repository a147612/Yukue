import { describe, expect, it } from 'vitest';
import { savedOver, shares, spentByMonth } from './analyse.ts';
import { toCsv } from './backup.ts';
import { spare, summarize } from './budget.ts';
import { starterCategories } from './categories.ts';
import { findRecurring } from './findRecurring.ts';
import { cat, entry, item, sampleBook } from './fixtures.ts';
import { due, entryFor, upcoming } from './recurring.ts';
import { savingNames, suggest } from './suggest.ts';
import { tidy } from './tidy.ts';
import type { Book } from './types.ts';

const NOW = '2026-12-24';
const plan = item({ id: 'fund', name: '小樹基金', kind: 'saving', amount: 5000, categoryId: 'invest', mode: 'ask', start: '2026-12-23', createdAt: Date.parse('2026-12-24T06:00Z'), rule: { every: 'month', interval: 1, day: 23 } });
const put = (date: string, amount: number, over = {}) => entry(date, amount, { kind: 'saving', categoryId: 'invest', note: '小樹基金', ...over });
const base = sampleBook();
const with_ = (over: Partial<Book>): Book => { const b = base; return { ...b, ...over, categories: [...b.categories, cat('invest', 'daily', 'saving')], entries: [...b.entries, ...(over.entries ?? [])], recurring: [...b.recurring, ...(over.recurring ?? [])] }; };

describe('存下來', () => {
  it('is no spending and no income, and changes nothing about what can be spent', () => {
    const before = summarize(base, NOW), b = with_({ recurring: [plan], entries: [put('2026-12-02', 900), put('2026-12-24', 300, { back: true })] }), after = summarize(b, NOW);
    expect({ ...after, saving: 0 }).toEqual(before);
    expect(after.saving).toBe(5600);
    expect(spentByMonth(b, '2026-12', 1)).toEqual(spentByMonth(base, '2026-12', 1));
    expect(shares(b, '2026-12', true)).toEqual(shares(base, '2026-12', true));
    expect(suggest(b.entries, '小樹', NOW)).toEqual([]);
  });

  it('asks on its day for the sum really taken, from the first day it was given', () => {
    const b = with_({ recurring: [plan] }), asked = due(b.recurring, b.entries, NOW).ask.filter((d) => d.item === plan);
    expect(asked.map((d) => d.date)).toEqual(['2026-12-23']);
    const e = entryFor(asked[0], 1, 4731);
    expect(e).toMatchObject({ kind: 'saving', amount: 4731, date: '2026-12-23' });
    const next = with_({ recurring: [plan], entries: [e] });
    expect(due(next.recurring, next.entries, NOW).ask.some((d) => d.item === plan)).toBe(false);
    expect(summarize(next, NOW).saving).toBe(4731);
    expect(upcoming([plan], '2027-01-10').map((d) => d.date)).toEqual(['2027-01-23']);
  });

  it('does not take what came back for this month’s payment', () => {
    const b = with_({ recurring: [plan], entries: [put('2026-12-22', 5000, { back: true })] });
    expect(due(b.recurring, b.entries, NOW).ask.map((d) => d.item)).toContain(plan);
    // One typed by hand is that payment.
    const byHand = with_({ recurring: [plan], entries: [put('2026-12-23', 4731)] });
    expect(due(byHand.recurring, byHand.entries, NOW).ask.map((d) => d.item)).not.toContain(plan);
  });

  it('says how much was put aside, and how much that is of what came in since', () => {
    const pay = (date: string) => entry(date, 50000, { kind: 'income', categoryId: 'pay' });
    const b = with_({ entries: [pay('2026-10-05'), pay('2026-11-05'), pay('2026-12-05'), put('2026-11-23', 4000), put('2026-12-23', 5000), put('2026-12-24', 1000, { back: true }), put('2026-12-24', 2000, { note: '', categoryId: 'stash' })] });
    expect(savedOver(b, '2026-12')).toMatchObject({ put: 7000, back: 1000, net: 6000, share: 0.12, since: null });
    expect(savedOver(b, '2026-12').items.map((i) => [i.name, i.count, i.net])).toEqual([['小樹基金', 2, 4000], ['', 1, 2000]]);
    // October came before the first of them.
    expect(savedOver(b, '2026')).toMatchObject({ net: 10000, share: 0.1, since: '2026-11' });
    expect(savedOver(b, '2026-10')).toMatchObject({ net: 0, share: null, items: [] });
    expect(savedOver(with_({ entries: [pay('2026-12-05'), put('2026-12-24', 1000, { back: true })] }), '2026-12')).toMatchObject({ net: -1000, share: null });
  });

  it('holds the income against the total and what is put aside', () => {
    const budget = { ...sampleBook().budgets[0], total: 72000 }, b = with_({ recurring: [plan], budgets: [budget] });
    expect(spare(b, summarize(b, NOW))).toBe(-2000);
    const back = with_({ recurring: [plan], budgets: [budget], entries: [put('2026-12-10', 6000, { back: true, note: '別的' })] });
    expect(spare(back, summarize(back, NOW))).toBe(4000);
    const open = with_({ recurring: [plan] });
    expect(spare(open, summarize(open, NOW))).toBeNull();
  });

  it('offers what was put aside before by name', () => {
    const b = with_({ recurring: [plan, item({ ...plan, id: 'old', name: '停掉的', end: '2026-11-30' })], entries: [put('2026-12-02', 900, { note: '定存', categoryId: 'stash' })] });
    expect(savingNames(b, NOW)).toEqual([{ note: '定存', categoryId: 'stash' }, { note: '小樹基金', categoryId: 'invest' }]);
  });

  it('is found in past records, without what came back', () => {
    const list = ['09', '10', '11'].map((m) => put(`2026-${m}-23`, 5000));
    expect(findRecurring([...list, put('2026-11-25', 5000, { back: true })], [cat('invest', 'daily', 'saving')])).toMatchObject([{ kind: 'saving', name: '小樹基金', amount: 5000, times: 3 }]);
  });

  it('is named in the table', () => {
    const csv = toCsv(with_({ entries: [put('2026-12-23', 5000), put('2026-12-24', 1000, { back: true })] }));
    expect(csv).toContain('2026-12-23,,存下來,5000');
    expect(csv).toContain('2026-12-24,,拿回來,1000');
  });

  it('reaches books of earlier versions once, and stays away when taken out', () => {
    const all = starterCategories(5), before = { ...sampleBook(), entries: [], recurring: [], categories: all.filter((c) => c.kind !== 'saving') };
    const added = tidy(before).map((c) => c.rec);
    expect(added.map((c) => c.id)).toEqual(['invest', 'stash']);
    expect(added.every((c) => c.updatedAt === 5)).toBe(true);
    expect(tidy({ ...before, categories: all.map((c) => (c.id === 'stash' ? { ...c, deleted: true } : c)) })).toEqual([]);
  });
});
