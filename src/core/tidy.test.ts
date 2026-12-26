import { describe, expect, it } from 'vitest';
import { starterCategories } from './categories.ts';
import { entry, item } from './fixtures.ts';
import { emptyBook, withChanges } from './rows.ts';
import { tidy } from './tidy.ts';
import type { Book, Category, Entry, Payment } from './types.ts';

const at = Date.parse('2026-12-23T10:00Z'), later = Date.parse('2027-02-01T00:00Z');
const way = (id: string, type: string, over: object = {}) => ({ id, name: id, type, sortOrder: 0, createdAt: 1, updatedAt: 1, ...over }) as Payment;
const book = (over: Partial<Book>): Book => ({ ...emptyBook(), categories: starterCategories(1), ...over });
const done = (b: Book) => withChanges(b, tidy(b));
const old = (e: Entry, more: object) => ({ ...e, ...more }) as Entry;

describe('records of an earlier version', () => {
  it('moves what went through a wallet to the card it charged', () => {
    const b = done(book({
      payments: [way('cash', 'cash'), way('card', 'card'), way('moon', 'card', { sortOrder: 5 }), way('line', 'wallet', { cardId: 'moon' }), way('apple', 'wallet', { cardId: 'gone' })],
      entries: [entry('2026-12-01', 1, { paymentId: 'line', updatedAt: 70 }), entry('2026-12-01', 2, { paymentId: 'apple' }), entry('2026-12-01', 3, { paymentId: 'cash', updatedAt: 70 })],
      recurring: [item({ amount: 1, paymentId: 'line', rule: { every: 'week', weekdays: [1] } })],
    }));
    expect(b.payments.filter((p) => !p.deleted).map((p) => p.id)).toEqual(['cash', 'card', 'moon']);
    // One step newer than it was, so that an edit made elsewhere since then wins.
    expect(b.entries.map((e) => [e.paymentId, e.updatedAt])).toEqual([['moon', 71], ['card', 1], ['cash', 70]]);
    expect(b.recurring[0].paymentId).toBe('moon');
    expect(tidy(b)).toEqual([]);
  });

  it('keeps only my own part of what was paid for others', () => {
    const b = done(book({ entries: [old(entry('2026-12-01', 1950), { lent: [{ person: '甲', amount: 650 }, { person: '乙', amount: 650, returnedOn: '2026-12-02' }] })] }));
    expect(b.entries[0].amount).toBe(650);
    expect(b.entries[0]).not.toHaveProperty('lent');
    expect(tidy(b)).toEqual([]);
  });

  it('splits 滷味鹹酥雞 in two once, and leaves both alone after that', () => {
    const before = starterCategories(1).filter((c) => c.id !== 'food/fried').map((c) => (c.id === 'food/snack' ? { ...c, name: '滷味鹹酥雞' } : c));
    const b = done(book({ categories: before, entries: [entry('2026-12-01', 90, { categoryId: 'food/snack' })] }));
    const food = b.categories.filter((c) => c.parentId === 'food').sort((x, y) => x.sortOrder - y.sortOrder).map((c) => c.name);
    expect(food.slice(7, 12)).toEqual(['超商超市', '滷味', '鹹酥雞', '夜市小吃', '速食炸雞']);
    expect(b.entries[0].categoryId).toBe('food/snack');
    expect(tidy(b)).toEqual([]);
    expect(tidy(book({}))).toEqual([]);
    // A name given by hand, or one that was deleted, stays that way.
    expect(tidy(book({ categories: before.map((c) => (c.id === 'food/snack' ? { ...c, name: '小吃' } : c)) }))).toEqual([]);
    expect(tidy({ ...b, categories: b.categories.map((c) => (c.id === 'food/fried' ? { ...c, deleted: true } : c)) })).toEqual([]);
  });

  it('adds 拉麵 once, after 飯麵便當, and not again once it was deleted', () => {
    const before = starterCategories(1).filter((c) => c.id !== 'food/ramen');
    const b = done(book({ categories: before }));
    const food = b.categories.filter((c) => c.parentId === 'food').sort((x, y) => x.sortOrder - y.sortOrder).map((c) => c.name);
    expect(food.slice(0, 3)).toEqual(['飯麵便當', '拉麵', '手搖飲']);
    expect(tidy(b)).toEqual([]);
    expect(tidy({ ...b, categories: b.categories.map((c) => (c.id === 'food/ramen' ? { ...c, deleted: true } : c)) })).toEqual([]);
  });

  it('puts what came later in the same order as a new book, from any earlier version', () => {
    const inOrder = (cats: Category[]) => [...cats].sort((x, y) => x.sortOrder - y.sortOrder).map((c) => c.id);
    const all = starterCategories(1), late = ['food/fried', 'food/ramen', 'food/bbq', 'food/night', 'fun/activity'];
    const first = done(book({ categories: all.filter((c) => !late.includes(c.id)) }));
    // One that got 鹹酥雞 and 拉麵 before the other three.
    const second = done({ ...first, categories: first.categories.filter((c) => !late.slice(2).includes(c.id)) });
    for (const b of [first, second]) {
      expect(inOrder(b.categories)).toEqual(inOrder(all));
      expect(new Set(b.categories.map((c) => c.sortOrder)).size).toBe(all.length);
      expect(tidy(b)).toEqual([]);
    }
    expect(second.categories.find((c) => c.id === 'food/night')).toEqual(first.categories.find((c) => c.id === 'food/night'));
    expect(tidy({ ...second, categories: second.categories.map((c) => (c.id === 'food/night' ? { ...c, deleted: true } : c)) })).toEqual([]);
  });

  it('takes water, power and gas for daily spending, unless that was set since', () => {
    const cats = starterCategories(1).map(({ bucket, ...c }) => ({ ...c, ...(bucket && c.id !== 'home/utility' && { bucket }) }));
    const power = item({ id: 'power', name: '電費', categoryId: 'home/utility', amount: 900, rule: { every: 'month', interval: 2, day: 5 }, createdAt: at, updatedAt: at });
    const b = done(book({ categories: cats, recurring: [power] }));
    expect(b.categories.find((c) => c.id === 'home/utility')).toMatchObject({ bucket: 'daily' });
    expect(b.recurring[0].deleted).toBe(true);
    expect(tidy(book({ recurring: [{ ...power, updatedAt: later }] }))).toEqual([]);
  });

  it('gives bills found in the records their real first and last day', () => {
    const paid = (note: string, months: number[]) => months.map((m) => entry(`2026-${String(m).padStart(2, '0')}-05`, 500, { note, categoryId: 'subs/tool', source: 'import' }));
    const found = (id: string, name: string, start: string) => item({ id, name, start, categoryId: 'subs/tool', amount: 500, rule: { every: 'month', interval: 1, day: 5 }, createdAt: at, updatedAt: at });
    const wrong = entry('2026-12-05', 500, { id: 'rec-b', note: '舊的', source: 'recurring', recurringId: 'b', occurrence: '2026-12-05', updatedAt: 1 });
    const b = book({
      entries: [...paid('還在', [7, 8, 9, 10, 11, 12]), ...paid('舊的', [1, 2, 3, 4]), wrong, { ...wrong, id: 'kept', updatedAt: at }],
      recurring: [found('a', '還在', '2027-01-01'), found('b', '舊的', '2026-05-01'), { ...found('c', '還在', '2027-01-01'), updatedAt: later }],
    });
    const after = done(b);
    expect(after.recurring.map((r) => [r.start, r.end])).toEqual([['2026-07-05', undefined], ['2026-01-05', '2026-04-05'], ['2027-01-01', undefined]]);
    expect(after.entries.filter((e) => e.deleted).map((e) => e.id)).toEqual(['rec-b']);
    expect(tidy(after)).toEqual([]);
  });

  it('calls a delivery by its name when nobody looked at it yet', () => {
    const told = (id: string, more: Partial<Entry>) => entry('2026-12-20', 250, { id, check: true, categoryId: 'move/taxi', notice: { from: '', text: '', shop: 'UBER FORMOSA CO.,LTD.' }, ...more });
    const b = done(book({ entries: [told('raw', { note: 'Uber Formosa CO.,Ltd.' }), told('bare', { categoryId: 'other' }), told('ride', { note: 'Uber' }), told('meal', { note: '小火鍋', categoryId: 'food/hotpot' }), told('seen', { note: 'Uber Formosa CO.,Ltd.', check: undefined })] }));
    expect(b.entries.map((e) => [e.id, e.note, e.categoryId])).toEqual([['raw', 'Uber Eats', 'food/meal'], ['bare', 'Uber Eats', 'food/meal'], ['ride', 'Uber', 'move/taxi'], ['meal', '小火鍋', 'food/hotpot'], ['seen', 'Uber Formosa CO.,Ltd.', 'move/taxi']]);
  });
  it('has nothing to do in a new book', () => expect(tidy(book({ payments: [way('cash', 'cash'), way('card', 'card')] }))).toEqual([]));
});
