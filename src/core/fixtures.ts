import type { Bucket, Book, Category, Entry, Recurring } from './types.ts';

/** Made-up records for the tests. None of these amounts belong to anyone. */
let n = 0;
const base = () => ({ id: `t${++n}`, createdAt: 0, updatedAt: 0 });

export const cat = (id: string, bucket: Bucket = 'daily', kind: Category['kind'] = 'expense'): Category =>
  ({ ...base(), id, name: id, kind, bucket, sortOrder: n });
export const entry = (date: string, amount: number, over: Partial<Entry> = {}): Entry =>
  ({ ...base(), kind: 'expense', date, amount, categoryId: 'food', paymentId: null, note: '', source: 'manual', ...over });
export const item = (over: Partial<Recurring> & Pick<Recurring, 'rule' | 'amount'>): Recurring =>
  ({ ...base(), name: '', kind: 'expense', categoryId: 'home', paymentId: null, bucket: 'fixed', mode: 'auto', start: '2026-01-01', ...over });

/** The month in the design mockups: 75,000 in, 28,000 left for daily spending. */
export function sampleBook(): Book {
  return {
    categories: [cat('food'), cat('fun'), cat('home', 'fixed'), cat('trip', 'travel'), cat('pay', 'daily', 'income')],
    payments: [],
    recurring: [
      item({ id: 'pay', name: '薪資', kind: 'income', amount: 75000, categoryId: 'pay', rule: { every: 'month', interval: 1, day: 5 } }),
      item({ id: 'rent', name: '房租', amount: 22000, rule: { every: 'month', interval: 1, day: 5 } }),
      item({ id: 'class', name: '課程', amount: 5600, rule: { every: 'month', interval: 1, day: 10 } }),
      item({ id: 'insure', name: '保險', amount: 36000, rule: { every: 'year', month: 12, day: 1 } }),
      item({ id: 'bus', name: '回程公車', amount: 20, categoryId: 'food', bucket: 'daily', mode: 'ask', rule: { every: 'week', weekdays: [1, 2, 3, 4, 5] }, start: '2026-12-21' }),
    ],
    instalments: [{ ...base(), name: '手機', total: 16800, count: 12, firstMonth: '2026-07', categoryId: 'home', paymentId: 'card' }],
    budgets: [{ ...base(), month: '2026-10', travelFund: 15000, limits: { food: 14000, fun: 4500 } }],
    entries: [entry('2026-12-02', 19355), entry('2026-12-23', 285)],
  };
}
