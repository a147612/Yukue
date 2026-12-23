import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv.ts';
import { findRecurring, monthlyTotal } from './findRecurring.ts';
import { cat, entry } from './fixtures.ts';
import { importOld } from './importOld.ts';

const HEAD = 'Transaction Time,Amount,Type,Category,Account,Notes';
const FILE = `\uFEFF${HEAD}\r\n2026-01-05 12:30:00,110,Expense,餐飲,,雞肉飯\r\n2026-01-05 12:30:00,110,Expense,餐飲,,雞肉飯\r\n2026-01-05 09:00:00,75000,Income,薪資,,\r\n2026-01-06 20:00:00,99.5,Expense,訂閱服務,,"影音, 家庭"\r\n`;

describe('csv', () => {
  it('reads quotes, commas and line breaks inside a field', () => {
    expect(parseCsv('a,b\n"x ""y"", z","1\n2"\n')).toEqual([['a', 'b'], ['x "y", z', '1\n2']]);
    expect(parseCsv('a,\n,b')).toEqual([['a', ''], ['', 'b']]);
  });
});

describe('import from 罐頭記帳', () => {
  it('keeps every record, also two that are alike', () => {
    const r = importOld(FILE, [], 1);
    expect(r.problems).toEqual([]);
    expect(r.entries).toHaveLength(4);
    expect(new Set(r.entries.map((e) => e.id)).size).toBe(4);
    expect(r.entries[3]).toMatchObject({ date: '2026-01-06', time: '20:00', amount: 99.5, note: '影音, 家庭', paymentId: null });
    expect(r.entries.map((e) => e.categoryId)).toEqual(['food/meal', 'food/meal', 'salary', 'subs']);
    expect(r.categories.map((c) => [c.name, c.kind, c.parentId])).toEqual([['餐飲', 'expense', undefined], ['飯麵便當', 'expense', 'food'], ['薪資', 'income', undefined], ['訂閱', 'expense', undefined]]);
  });

  it('gives the same ids the second time and reuses categories', () => {
    const a = importOld(FILE, [], 1), b = importOld(FILE, a.categories, 2);
    expect(b.entries.map((e) => e.id)).toEqual(a.entries.map((e) => e.id));
    expect(b.categories).toEqual([]);
  });

  it('sorts by the old category, the note, and names chosen at import', () => {
    const line = (category: string, note: string, type = 'Expense') => `2026-01-05 12:30:00,100,${type},${category},,${note}`;
    const r = importOld([HEAD, line('餐飲', '小巷子'), line('餐飲', '沒見過的店'), line('交通', ''), line('生活繳費', '電費'), line('生活繳費', '彩券'), line('旅遊', '味噌拉麵'), line('旅遊', '小巷子'), line('旅遊', '東橫INN'), line('寵物', '飼料'), line('其它', '小巷子', 'Income')].join('\n'),
      [], 1, { 小巷子: 'food/dine' });
    expect(r.entries.slice(0, 8).map((e) => e.categoryId)).toEqual(['food/dine', 'food', 'move/commute', 'home/utility', 'fun/lottery', 'trip/eat', 'trip', 'trip/stay']);
    expect(r.entries[9].categoryId).toBe('in');
    expect(r.categories.find((c) => c.id === r.entries[8].categoryId)).toMatchObject({ name: '寵物', kind: 'expense' });
  });

  it('says which lines it could not read', () => {
    const r = importOld(`${HEAD}\n昨天,1,Expense,餐飲,,\n2026-01-05 12:30:00,很多,Expense,餐飲,,\n2026-01-05 12:30:00,1,Transfer,餐飲,,\n2026-01-05 12:30:00,1,Expense,餐飲,,ok`, [], 1);
    expect(r.entries).toHaveLength(1);
    expect(r.problems.map((p) => p.line)).toEqual([2, 3, 4]);
    expect(importOld('a,b\n1,2', [], 1).problems[0].line).toBe(1);
  });
});

describe('finding fixed costs', () => {
  const monthly = (months: number[], day: string, amount: (m: number) => number, note: string, categoryId = 'bill') =>
    months.map((m) => entry(`2026-${String(m).padStart(2, '0')}-${day}`, amount(m), { note, categoryId }));
  const cats = [cat('bill', 'fixed'), cat('home', 'fixed'), cat('food'), cat('wear')];
  const book = [
    ...monthly([1], '05', () => 22000, '房租', 'home'),
    ...monthly([2, 3, 4, 5, 6], '05', () => 22000, '', 'home'),
    ...monthly([2, 4, 6], '18', (m) => 1500 + m * 50, '電費'),
    ...monthly([1, 2, 3], '12', () => 300, '健身房'),
    ...monthly([1, 2, 3, 4, 5, 6], '03', () => 100, '雞肉飯', 'food'),
    ...monthly([1, 2, 3, 4, 5, 6], '17', () => 110, '雞肉飯', 'food'),
    ...monthly([1, 2, 3, 4, 5, 6], '21', (m) => 150 + m * 9, '麵', 'food'),
    ...monthly([1, 4, 6], '20', () => 900, '衣服', 'wear'),
  ];
  it('finds monthly and every-other-month bills, and leaves out the rest', () => {
    const found = findRecurring(book, cats).filter((f) => !f.stopped);
    expect(found.map((f) => [f.name, f.amount, f.steady, f.rule.interval, f.rule.day])).toEqual([['房租', 22000, true, 1, 5], ['電費', 1700, false, 2, 18]]);
    expect(monthlyTotal(found)).toBe(22850);
  });
  it('says when each one began, and when one stopped', () => {
    expect(findRecurring(book, cats).map((f) => [f.name, f.start, f.lastSeen, f.stopped])).toEqual([
      ['房租', '2026-01-05', '2026-06-05', false], ['電費', '2026-02-18', '2026-06-18', false], ['健身房', '2026-01-12', '2026-03-12', true]]);
  });
  it('keeps two unnamed subscriptions a day apart as two', () => {
    const subs = [...monthly([1, 2, 3, 4], '05', (m) => (m === 1 ? 88 : 110), ''), ...monthly([1, 2, 3, 4], '06', () => 110, '')];
    expect(findRecurring(subs, cats).map((f) => [f.amount, f.times])).toEqual([[110, 4], [110, 4]]);
  });
  it('is not thrown off by one large top-up or one missed month', () => {
    const plan = [...monthly([1, 2, 3, 5, 6], '02', () => 250, '雲端'), entry('2026-06-09', 4000, { note: '雲端', categoryId: 'bill' })];
    expect(findRecurring(plan, cats)).toMatchObject([{ name: '雲端', amount: 250, times: 5 }]);
  });
  it('finds pay that differs each month, and not a one-off', () => {
    const pay = [...monthly([1, 2, 3, 4, 5, 6], '05', (m) => 60000 + m * 900, '', 'salary'), ...monthly([1], '03', () => 6000, '補助', 'in'), ...monthly([2, 3, 4, 5, 6], '02', () => 2000, '補助', 'in'), ...monthly([3], '20', () => 500, '中獎', 'in')]
      .map((e) => ({ ...e, kind: 'income' as const }));
    const found = findRecurring([...book, ...pay], cats).filter((f) => f.kind === 'income');
    expect(found.map((f) => [f.categoryId, f.name, f.amount, f.steady, f.rule.day])).toEqual([['salary', '', 63150, false, 5], ['in', '補助', 2000, true, 2]]);
    expect(monthlyTotal(found)).toBe(0);
  });
  it('is quiet with nothing to go by', () => expect(findRecurring([], [])).toEqual([]));
});
